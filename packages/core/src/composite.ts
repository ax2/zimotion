import { compileMotion, type MotionClip } from "./motion.js";
import type { Easing } from "./animation.js";
import { integer, objectWithKeys } from "./validation.js";

const blends = [
  "source-over",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
  "lighter",
] as const;
export type BlendMode = (typeof blends)[number];
export type CompositeChannel = number | MotionClip;
export type Reveal =
  | {
      readonly kind: "wipe";
      readonly progress: CompositeChannel;
      readonly angle?: CompositeChannel;
      readonly feather?: CompositeChannel;
    }
  | {
      readonly kind: "iris";
      readonly progress: CompositeChannel;
      readonly centerX?: CompositeChannel;
      readonly centerY?: CompositeChannel;
      readonly feather?: CompositeChannel;
    }
  | {
      readonly kind: "clock";
      readonly progress: CompositeChannel;
      readonly centerX?: CompositeChannel;
      readonly centerY?: CompositeChannel;
      readonly angle?: CompositeChannel;
    };

export interface LayerComposite {
  readonly opacity?: CompositeChannel;
  readonly blend?: BlendMode;
  /** Translation as a fraction of width and height. */
  readonly x?: CompositeChannel;
  readonly y?: CompositeChannel;
  readonly scaleX?: CompositeChannel;
  readonly scaleY?: CompositeChannel;
  /** Clockwise radians about the normalized origin, default center. */
  readonly rotation?: CompositeChannel;
  readonly originX?: CompositeChannel;
  readonly originY?: CompositeChannel;
  readonly reveal?: Reveal;
}
export type AffineMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
];
export interface CompositeFrame {
  readonly width: number;
  readonly height: number;
  readonly matrix: AffineMatrix;
  readonly opacity: number;
  readonly blend: BlendMode;
  readonly reveal?: {
    readonly kind: Reveal["kind"];
    readonly progress: number;
    readonly centerX: number;
    readonly centerY: number;
    readonly angle: number;
    readonly feather: number;
  };
}
export interface CompiledComposite {
  readonly definition: LayerComposite;
  /** Frame zero is the start of this placement, independent of the source trim. */
  sample(frame: number, width: number, height: number): CompositeFrame;
}
const angleLimit = 1000000;

function copyControls(value: unknown, path: string) {
  let remaining = 32768;
  function clone(v: unknown, depth: number): unknown {
    if (--remaining < 0 || depth > 64)
      throw new RangeError(path + " exceeds the composite complexity limit");
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      if (v.length > remaining)
        throw new RangeError(path + " has too many entries");
      return Object.freeze(Array.from(v, (item) => clone(item, depth + 1)));
    }
    return Object.freeze(
      Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, clone(x, depth + 1)]),
      ),
    );
  }
  return clone(value, 0);
}
function channel(
  input: Record<string, unknown>,
  path: string,
  key: string,
  fallback: number,
  min = 0,
  max = 1,
): (frame: number) => number {
  if (!Object.hasOwn(input, key)) return () => fallback;
  const value = input[key],
    at = path + "." + key;
  function check(n: number) {
    if (!Number.isFinite(n) || n < min || n > max)
      throw new RangeError(
        at + " must have all values in [" + min + ", " + max + "]",
      );
  }
  if (typeof value === "number") {
    check(value);
    return () => value;
  }
  // Let the existing compiler own the entire motion grammar, including repeats
  // and end holds. Its four monotonic easings stay within the authored endpoints.
  let compiled: ReturnType<typeof compileMotion>;
  try {
    compiled = compileMotion({
      schemaVersion: 1,
      tracks: [{ id: "layer", clip: value }],
    });
  } catch (error) {
    throw new TypeError(at + ": " + String(error), { cause: error });
  }
  function checkValues(clip: MotionClip) {
    switch (clip.kind) {
      case "hold":
        check(clip.value);
        break;
      case "keyframes":
        for (const pt of clip.points) check(pt.value);
        break;
      case "sequence":
        for (const c of clip.clips) checkValues(c);
        break;
      case "repeat":
      case "reverse":
        checkValues(clip.clip);
        break;
    }
  }
  checkValues(value as MotionClip);
  return (frame) =>
    Math.max(min, Math.min(max, compiled.sample("layer", frame)));
}

function revealSampler(value: unknown, path: string) {
  const kind =
    value && typeof value === "object" && "kind" in value
      ? value.kind
      : undefined;
  if (kind !== "wipe" && kind !== "iris" && kind !== "clock")
    throw new TypeError(path + " needs wipe, iris or clock");
  const record = objectWithKeys(
    value,
    path,
    ["kind", "progress"],
    [
      ...(kind === "iris" ? [] : ["angle"]),
      ...(kind === "clock" ? [] : ["feather"]),
      ...(kind === "wipe" ? [] : ["centerX", "centerY"]),
    ],
  );
  const progress = channel(record, path, "progress", 0),
    feather = channel(record, path, "feather", 0),
    angle = channel(
      record,
      path,
      "angle",
      kind === "clock" ? -Math.PI / 2 : 0,
      -angleLimit,
      angleLimit,
    ),
    centerX = channel(record, path, "centerX", 0.5),
    centerY = channel(record, path, "centerY", 0.5);
  return (frame: number): NonNullable<CompositeFrame["reveal"]> => ({
    kind,
    progress: progress(frame),
    centerX: centerX(frame),
    centerY: centerY(frame),
    angle: angle(frame),
    feather: feather(frame),
  });
}

export function compileComposite(
  value: unknown,
  path = "composite",
): CompiledComposite {
  const def = objectWithKeys(
    copyControls(value, path),
    path,
    [],
    [
      "opacity",
      "blend",
      "x",
      "y",
      "scaleX",
      "scaleY",
      "rotation",
      "originX",
      "originY",
      "reveal",
    ],
  );
  if (!Object.keys(def).length)
    throw new TypeError(path + " must not be empty");
  if (Object.hasOwn(def, "blend") && !blends.includes(def.blend as BlendMode))
    throw new TypeError(path + ".blend is unsupported");
  const blend = (def.blend ?? "source-over") as BlendMode;
  const reveal = Object.hasOwn(def, "reveal")
    ? revealSampler(def.reveal, path + ".reveal")
    : undefined;
  const x = channel(def, path, "x", 0, -16, 16),
    y = channel(def, path, "y", 0, -16, 16),
    sx = channel(def, path, "scaleX", 1, 0.001, 64),
    sy = channel(def, path, "scaleY", 1, 0.001, 64),
    ox = channel(def, path, "originX", 0.5),
    oy = channel(def, path, "originY", 0.5),
    opacity = channel(def, path, "opacity", 1),
    rotate = channel(def, path, "rotation", 0, -angleLimit, angleLimit);
  function sample(
    frame: number,
    width: number,
    height: number,
  ): CompositeFrame {
    integer(frame, "frame", 0);
    integer(width, "width");
    integer(height, "height");
    const rotation = rotate(frame),
      sin = Math.sin(rotation),
      cos = Math.cos(rotation);
    const px = ox(frame) * width,
      py = oy(frame) * height,
      scaleX = sx(frame),
      scaleY = sy(frame);
    const a = cos * scaleX,
      b = sin * scaleX,
      c = -sin * scaleY,
      d = cos * scaleY;
    return {
      width,
      height,
      blend,
      opacity: opacity(frame),
      matrix: [
        a,
        b,
        c,
        d,
        width * x(frame) + px - a * px - c * py,
        height * y(frame) + py - b * px - d * py,
      ],
      ...(reveal && { reveal: reveal(frame) }),
    };
  }
  return Object.freeze({ definition: def as LayerComposite, sample });
}

export type TransitionKind = "fade" | "slide" | "zoom" | Reveal["kind"];
export interface TransitionOptions {
  readonly delayFrames?: number;
  readonly exit?: boolean;
  readonly easing?: Easing;
  /** Clockwise radians. Supported for wipe, clock and slide. */
  readonly angle?: number;
  /** Fraction of maximum reveal distance. Supported for wipe and iris. */
  readonly feather?: number;
}

/** Expand a local entrance or exit to ordinary, editable layer controls. */
export function transition(
  kind: TransitionKind,
  frames: number,
  options: TransitionOptions = {},
): LayerComposite {
  integer(frames, "transition frames", 2);
  const {
    delayFrames = 0,
    exit = false,
    easing = "ease-in-out",
    angle = kind === "clock" ? -Math.PI / 2 : 0,
    feather = 0,
  } = options;
  integer(delayFrames, "transition delay", 0);
  const end = integer(delayFrames + (frames - 1), "transition end", 1);
  if (typeof exit !== "boolean") throw new TypeError("Expected an exit flag");
  if (
    options.angle !== undefined &&
    (!["wipe", "clock", "slide"].includes(kind) ||
      !Number.isFinite(angle) ||
      Math.abs(angle) > angleLimit)
  )
    throw new RangeError("Expected a finite angle for a wipe, clock or slide");
  if (
    options.feather !== undefined &&
    (!["wipe", "iris"].includes(kind) ||
      !Number.isFinite(feather) ||
      feather < 0 ||
      feather > 1)
  )
    throw new RangeError(
      "Feather needs a wipe or iris and a fraction in [0, 1]",
    );
  const ramp = (a: number, b: number): MotionClip => ({
    kind: "keyframes",
    easing,
    points: [
      { frame: delayFrames, value: exit ? b : a },
      { frame: end, value: exit ? a : b },
    ],
  });
  const p = ramp(0, 1);
  let result: LayerComposite;
  switch (kind) {
    case "fade":
      result = { opacity: p };
      break;
    case "zoom":
      result = { opacity: p, scaleX: ramp(0.8, 1), scaleY: ramp(0.8, 1) };
      break;
    case "slide": {
      const x = Math.cos(angle),
        y = Math.sin(angle),
        max = Math.max(Math.abs(x), Math.abs(y));
      result = { x: ramp(x / max, 0), y: ramp(y / max, 0) };
      break;
    }
    case "wipe":
      result = { reveal: { kind, angle, progress: p, feather } };
      break;
    case "iris":
      result = { reveal: { kind, progress: p, feather } };
      break;
    case "clock":
      result = { reveal: { kind, progress: p, angle } };
      break;
    default:
      throw new TypeError("Unsupported transition");
  }
  return compileComposite(result).definition;
}

type MaskFrame = NonNullable<CompositeFrame["reveal"]>;

function hardMask(
  { kind, angle, centerX, centerY, progress }: MaskFrame,
  w: number,
  h: number,
) {
  const path = new Path2D();
  if (kind === "wipe") {
    const a = Math.cos(angle),
      b = Math.sin(angle);
    const length = Math.abs(a) * w + Math.abs(b) * h;
    const edge = (progress - 0.5) * length;
    const d = Math.hypot(w, h);
    const x = w / 2 + a * edge,
      y = h / 2 + b * edge;
    path.moveTo(x - b * d, y + a * d);
    path.lineTo(x + b * d, y - a * d);
    path.lineTo(x + b * d - a * d, y - a * d - b * d);
    path.lineTo(x - b * d - a * d, y + a * d - b * d);
  } else {
    const x = centerX * w,
      y = centerY * h;
    const radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    if (kind === "iris") path.arc(x, y, radius * progress, 0, Math.PI * 2);
    else {
      path.moveTo(x, y);
      path.arc(x, y, radius + 1, angle, angle + Math.PI * 2 * progress);
    }
  }
  path.closePath();
  return path;
}
function softMask(
  ctx: CanvasRenderingContext2D,
  { kind, angle, centerX, centerY, progress, feather }: MaskFrame,
  w: number,
  h: number,
) {
  // Move the full softness interval through the viewport from outside to
  // outside, so the first frame is empty and the last is completely clear.
  const start = progress * (1 + feather) - feather;
  const end = progress * (1 + feather);
  let paint: CanvasGradient;
  let alpha = 1;
  if (kind === "wipe") {
    const a = Math.cos(angle),
      b = Math.sin(angle),
      length = Math.abs(a) * w + Math.abs(b) * h;
    const x = w / 2 + a * (start - 0.5) * length,
      y = h / 2 + b * (start - 0.5) * length;
    paint = ctx.createLinearGradient(
      x,
      y,
      x + a * feather * length,
      y + b * feather * length,
    );
  } else {
    const x = centerX * w,
      y = centerY * h;
    const radius = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    paint = ctx.createRadialGradient(
      x,
      y,
      Math.max(0, start) * radius,
      x,
      y,
      end * radius,
    );
    if (start < 0) alpha = end / feather;
  }
  paint.addColorStop(0, "rgba(255,255,255," + alpha + ")");
  paint.addColorStop(1, "rgba(255,255,255,0)");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, w, h);
}

/** Composite a decoded image or transparent group in the destination coordinate system. */
export function paintComposite(
  c: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sample: CompositeFrame,
): void {
  const { width: w, height: h, opacity, blend, matrix, reveal } = sample;
  if (!opacity || reveal?.progress === 0) return;
  const mask = reveal && reveal.progress < 1 ? reveal : undefined;
  c.save();
  let scratch: HTMLCanvasElement | undefined;
  try {
    c.globalAlpha *= opacity;
    c.globalCompositeOperation = blend;
    if (mask && mask.feather > 0) {
      scratch = document.createElement("canvas");
      scratch.width = w;
      scratch.height = h;
      const temp = scratch.getContext("2d");
      if (!temp) throw new Error("Cannot create a transparent mask layer");
      temp.setTransform(...matrix);
      temp.drawImage(source, 0, 0, w, h);
      temp.resetTransform();
      softMask(temp, mask, w, h);
      c.drawImage(scratch, 0, 0);
    } else {
      if (mask) c.clip(hardMask(mask, w, h));
      c.transform(...matrix);
      c.drawImage(source, 0, 0, w, h);
    }
  } finally {
    if (scratch) scratch.width = 0;
    c.restore();
  }
}
