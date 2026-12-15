import type { Fps, FrameContext } from "./clock.js";
import { integer, objectWithKeys } from "./validation.js";
import { isProjectFilePath, resourceUrl } from "./assets.js";
import { loadImage, paintImage, type PaintImageOptions } from "./media.js";
import type { Rect } from "./layout.js";

export interface VideoIndex {
  readonly schemaVersion: 1;
  readonly inputSha256: string;
  readonly firstFrame: number;
  readonly width: number;
  readonly height: number;
  /** Seconds per presentation timestamp tick. */
  readonly timeBase: Fps;
  readonly frames: readonly { readonly pts: number; readonly path: string }[];
  readonly endPts: number;
  readonly audio?: { readonly path: string; readonly samples: number };
}

export interface VideoPlayback {
  /** Start in the caller's frame clock. Defaults to zero. */
  readonly startFrame?: number;
  readonly rate?: Fps;
  readonly reverse?: boolean;
  readonly after?: "hide" | "hold" | "loop";
}
export type VideoClock = Pick<
  FrameContext,
  "frame" | "fpsNumerator" | "fpsDenominator"
>;

function pathOf(value: unknown, ext: string) {
  if (
    typeof value !== "string" ||
    !isProjectFilePath(value) ||
    !value.startsWith("assets/") ||
    !value.endsWith(ext)
  )
    throw new TypeError("Use a declared assets/ path ending in " + ext);
  return value;
}
function pts(value: unknown) {
  return integer(value, "presentation timestamp", -Number.MAX_SAFE_INTEGER);
}
export function parseVideoIndex(value: unknown): VideoIndex {
  const record = objectWithKeys(
    value,
    "video index",
    [
      "schemaVersion",
      "inputSha256",
      "firstFrame",
      "width",
      "height",
      "timeBase",
      "frames",
      "endPts",
    ],
    ["audio"],
  );
  const { schemaVersion, inputSha256, frames } = record;
  if (
    schemaVersion !== 1 ||
    typeof inputSha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(inputSha256)
  )
    throw new TypeError(
      "Expected a ZiMotion video index v1 and source SHA-256",
    );
  const firstFrame = integer(record.firstFrame, "firstFrame", 0);
  const width = integer(record.width, "width"),
    height = integer(record.height, "height");
  const rate = objectWithKeys(record.timeBase, "timeBase", [
    "numerator",
    "denominator",
  ]);
  const timeBase = Object.freeze({
    numerator: integer(rate.numerator, "timeBase.numerator"),
    denominator: integer(rate.denominator, "timeBase.denominator"),
  });
  if (
    !Array.isArray(frames) ||
    !frames.length ||
    frames.length > 600 ||
    !Number.isSafeInteger(firstFrame + frames.length)
  )
    throw new RangeError("Expected 1–600 source video frames in display order");
  let previous = -Infinity;
  const items = Array.from(frames, (item, i) => {
    const entry = objectWithKeys(item, "frames[" + i + "]", ["pts", "path"]);
    const time = pts(entry.pts);
    if (time <= previous)
      throw new RangeError("Video PTS must increase strictly");
    previous = time;
    return Object.freeze({ pts: time, path: pathOf(entry.path, ".png") });
  });
  const endPts = pts(record.endPts);
  if (endPts <= previous)
    throw new RangeError("Expected an exclusive end after the last PTS");
  let audio: VideoIndex["audio"];
  if (Object.hasOwn(record, "audio")) {
    const { path, samples } = objectWithKeys(record.audio, "audio", [
      "path",
      "samples",
    ]);
    audio = Object.freeze({
      path: pathOf(path, ".wav"),
      samples: integer(samples, "audio.samples"),
    });
  }
  return Object.freeze({
    schemaVersion,
    inputSha256,
    firstFrame,
    width,
    height,
    timeBase,
    frames: Object.freeze(items),
    endPts,
    ...(audio && { audio }),
  });
}

function videoStep(
  index: VideoIndex,
  fps: Fps,
  rate: Fps = { numerator: 1, denominator: 1 },
) {
  const num = BigInt(integer(fps.numerator, "fps.numerator"));
  const den = BigInt(integer(fps.denominator, "fps.denominator"));
  const speed = BigInt(integer(rate.numerator, "rate.numerator"));
  const divisor = BigInt(integer(rate.denominator, "rate.denominator"));
  const first = BigInt(index.frames[0]!.pts);
  const factor = num * divisor * BigInt(index.timeBase.numerator);
  const period = (BigInt(index.endPts) - first) * factor;
  const step = den * speed * BigInt(index.timeBase.denominator);
  return { first, factor, period, step };
}

/** Number of destination frame starts in one playthrough at the chosen speed. */
export function videoFrameCount(
  index: VideoIndex,
  fps: Fps,
  rate?: Fps,
): number {
  const { period, step } = videoStep(index, fps, rate);
  return integer(Number((period + step - 1n) / step), "video frame count");
}

/** Return an ordinal within an already validated index, never a decoder offset.
 * A backward pass approaches a boundary from below, even at exact cuts. */
export function videoFrameAt(
  index: VideoIndex,
  clock: VideoClock,
  options: VideoPlayback = {},
): number | undefined {
  const start = integer(
    options.startFrame === undefined ? 0 : options.startFrame,
    "startFrame",
    0,
  );
  const n = integer(clock.frame, "frame", 0);
  const { first, factor, period, step } = videoStep(
    index,
    { numerator: clock.fpsNumerator, denominator: clock.fpsDenominator },
    options.rate,
  );
  const { reverse = false, after = "hide" } = options;
  if (typeof reverse !== "boolean" || !["hide", "hold", "loop"].includes(after))
    throw new TypeError("Expected reverse boolean and hide, hold or loop");
  if (n < start) return;
  let target = BigInt(n - start) * step;
  if (target >= period) {
    if (after === "hide") return;
    if (after === "hold") return reverse ? 0 : index.frames.length - 1;
    target %= period;
  }
  if (reverse) target = period - target;
  let low = 0,
    high = index.frames.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const at = (BigInt(index.frames[middle]!.pts) - first) * factor;
    if (reverse ? at < target : at <= target) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

export interface VideoSample {
  readonly image: HTMLImageElement;
  readonly index: number;
  readonly sourceFrame: number;
  readonly pts: number;
}
export interface VideoSource {
  readonly index: VideoIndex;
  frame(ordinal: number): Promise<VideoSample>;
  at(
    clock: VideoClock,
    options?: VideoPlayback,
  ): Promise<VideoSample | undefined>;
}

export async function loadVideo(path: string): Promise<VideoSource> {
  const url = resourceUrl(pathOf(path, ".json"));
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    throw new Error("Expected a declared JSON video index: " + path);
  const index = parseVideoIndex(await response.json());
  async function frame(ordinal: number) {
    const info = index.frames[integer(ordinal, "video frame", 0)];
    if (!info)
      throw new RangeError("Source frame is outside the imported clip");
    const image = await loadImage(info.path);
    if (
      image.naturalWidth !== index.width ||
      image.naturalHeight !== index.height
    )
      throw new Error("Unexpected video dimensions: " + info.path);
    return {
      image,
      index: ordinal,
      sourceFrame: index.firstFrame + ordinal,
      pts: info.pts,
    };
  }
  return Object.freeze({
    index,
    frame,
    async at(clock: VideoClock, options?: VideoPlayback) {
      const ordinal = videoFrameAt(index, clock, options);
      return ordinal === undefined ? undefined : frame(ordinal);
    },
  });
}

export async function paintVideo(
  c: CanvasRenderingContext2D,
  video: VideoSource,
  clock: VideoClock,
  box: Rect,
  options: VideoPlayback & PaintImageOptions = {},
) {
  const sample = await video.at(clock, options);
  if (!sample) return;
  const { image, ...position } = sample;
  return { ...position, rect: paintImage(c, image, box, options) };
}
