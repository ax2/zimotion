import type { FrameContext } from "/@zimotion/v1/clock.js";
// Copied into each project. This module owns layering, typography and the frame clock.
// The scene never advances itself. Reopening any frame renders the same pose.
export type Look = "bloom" | "tide";
export type Palette = "amber" | "jade" | "ultraviolet";
type Shot = Readonly<{
  start: number;
  end: number;
  kind: "opening" | "detail" | "closing";
  title: string;
  caption: string;
}>;
export type ArtDirection = Readonly<{
  motif: Look;
  palette: Palette;
  seed: string;
  effect: "none" | "glow" | "halftone" | "grain";
  poster: boolean;
  shots: readonly Shot[];
}>;
export type Camera = Readonly<{
  scale: number;
  light: number;
  energy: number;
}>;
export type Moment = Readonly<{
  // 0..1 establish, 1..2 main action, 2..3 signature.
  beat: number;
  frame: number;
  seconds: number;
  label: number;
  verticalType: boolean;
  camera: Camera;
}>;
export type Brush = CanvasRenderingContext2D;
export type Studio = Readonly<{
  w: number;
  h: number;
  ground: Brush;
  air: Brush;
  surface: HTMLCanvasElement;
  random: (i: number) => number;
  content: ArtDirection;
}>;
export type Painter = (studio: Studio) => (moment: Moment) => void;

export const pi = Math.PI;
export const tau = pi * 2;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function smooth(a: number, b: number, x: number) {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
}

// Indexed samples remain stable when the camera moves or a shot is edited.
function noise(seed: string) {
  let salt = 2166136261;
  for (const c of seed) salt = Math.imul(salt ^ c.codePointAt(0)!, 16777619);
  return (i: number) => {
    let n = salt ^ i;
    n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
}
export function disc(
  c: Brush,
  x: number,
  y: number,
  r: number,
  fill: string | CanvasGradient,
) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = fill;
  c.fill();
}
export function halo(c: Brush, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function layer(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.style.cssText =
    "position:fixed;inset:0;display:block;width:100%;height:100%";
  document.body.append(canvas);
  return canvas;
}

function printTexture(s: Studio) {
  const {
    w,
    h,
    random,
    content: { motif, effect },
  } = s;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const c = tile.getContext("2d")!;
  const pixels = c.createImageData(256, 256);
  const opacity = effect === "grain" ? 32 : motif === "tide" ? 18 : 6;
  for (let i = 0; i < pixels.data.length; i += 4) {
    const level = random(1000000 + i);
    pixels.data[i] =
      pixels.data[i + 1] =
      pixels.data[i + 2] =
        level > 0.5 ? 255 : 0;
    pixels.data[i + 3] = Math.abs(level - 0.5) * opacity;
  }
  c.putImageData(pixels, 0, 0);
  const overlay = layer(w, h).getContext("2d")!;
  overlay.fillStyle = overlay.createPattern(tile, "repeat")!;
  overlay.fillRect(0, 0, w, h);
  if (effect === "halftone") {
    const d = Math.min(w, h) / 116;
    for (let j = 0; j < h / d; j++)
      for (let x = (j % 2) * d * 0.5; x < w; x += d)
        disc(overlay, x, j * d, d * 0.16, "#0c112b52");
  }
  if (effect === "glow") {
    overlay.globalCompositeOperation = "screen";
    const horizontal = w > h * 1.2;
    halo(
      overlay,
      w * (motif === "tide" ? 0.28 : horizontal ? 0.73 : 0.5),
      h * (horizontal ? 0.42 : 0.38),
      Math.min(w, h) * 0.64,
      "#ff945040",
    );
  }
}

function stackIdeographs(
  w: number,
  h: number,
  content: ArtDirection,
  shot: Shot,
) {
  return (
    content.motif === "tide" &&
    w / h <= 1.2 &&
    shot.kind === "closing" &&
    /^[\p{Script=Han}]{2,5}$/u.test(shot.title) &&
    /^[\p{Script=Han}]{0,10}$/u.test(shot.caption)
  );
}

// Typeset on top of the artwork so the same title stays sharp on a phone and in print.
function lettering(studio: Studio) {
  const { w, h, content } = studio;
  const type = document.createElement("header");
  type.lang = "zh-CN";
  const title = document.createElement("h1");
  const subtitle = document.createElement("p");
  type.append(title, subtitle);
  document.body.append(type);
  const upright = w / h <= 1.2;
  const tall = h > w * 1.2;
  const tide = content.motif === "tide";
  const short = Math.min(w, h);
  const introSize = Math.min(w * 0.061, h * 0.098);
  let last: Shot | undefined;
  let baseline = 0;
  function set(shot: Shot) {
    title.textContent = shot.title;
    subtitle.textContent = shot.caption;
    const hero = shot.kind === "closing";
    const vertical = stackIdeographs(w, h, content, shot);
    // Allow CJK copy to break between words first. Long tokens may still wrap.
    if (
      !vertical &&
      /[\p{Script=Han}]/u.test(shot.title) &&
      !shot.title.includes("\n")
    ) {
      const words = new Intl.Segmenter("zh-Hans", {
        granularity: "word",
      }).segment(shot.title);
      title.textContent = Array.from(words, ({ segment }) =>
        /^\p{Script=Han}{2,5}$/u.test(segment)
          ? [...segment].join("\u2060")
          : segment,
      ).join("");
    }
    const mid = upright && !vertical;
    const zone = vertical
      ? [0.815, tall ? 0.26 : 0.277, 0.28, tall ? 0.39 : 0.445]
      : mid
        ? [0.5, tide ? (tall ? 0.154 : 0.146) : tall ? 0.796 : 0.82, 0.86, 0.23]
        : tide
          ? [0.746, 0.307, 0.413, 0.419]
          : [0.269, 0.5, 0.425, 0.64];
    const width = w * zone[2]!,
      height = h * zone[3]!;
    const size = hero
      ? vertical
        ? w * 0.107
        : mid
          ? w * 0.136
          : Math.min(w * 0.089, h * 0.195)
      : upright
        ? w * 0.085
        : introSize;
    type.style.cssText =
      "position:fixed;display:flex;align-items:center;justify-content:center;text-align:center;flex-direction:column;box-sizing:border-box;pointer-events:none;" +
      "color:" +
      (tide ? "#162e35" : "#fff4dc") +
      ";" +
      (vertical
        ? "writing-mode:vertical-rl;height:" + height + "px;"
        : "width:" + width + "px;") +
      (tide ? "" : "text-shadow:0 .06em .35em #06041390;");
    title.style.cssText =
      'margin:0;flex:none;max-width:100%;max-height:100%;text-wrap:balance;overflow-wrap:anywhere;white-space:pre-line;line-break:strict;line-height:1.22;letter-spacing:.055em;font-family:"Noto Serif SC","Noto Serif CJK SC","Songti SC",SimSun,serif;font-weight:' +
      (tide ? 750 : 540);
    subtitle.style.cssText =
      'margin:0;flex:none;max-width:100%;max-height:100%;white-space:pre-line;overflow-wrap:anywhere;text-wrap:balance;line-break:strict;line-height:1.4;letter-spacing:.22em;font-family:"Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;font-weight:500;color:' +
      (tide ? "#703627" : "#ffdca5");
    subtitle.hidden = !shot.caption;
    let fit = false;
    for (
      let pixels = Math.floor(size);
      pixels >= Math.ceil(short * 0.036);
      pixels -= 2
    ) {
      title.style.fontSize = pixels + "px";
      subtitle.style.fontSize =
        Math.max(short * 0.028, pixels * (vertical ? 0.275 : 0.247)) + "px";
      subtitle.style.marginBlockStart = pixels * 0.24 + "px";
      if (
        [type, title, subtitle].every(
          (el) => el.scrollWidth <= width + 1 && el.scrollHeight <= height + 1,
        )
      ) {
        fit = true;
        break;
      }
    }
    if (!fit)
      throw new Error(
        "Cover text exceeds the layout. Shorten the title or subtitle.",
      );
    type.style.left = Math.round(zone[0]! * w - type.offsetWidth / 2) + "px";
    baseline = Math.round(zone[1]! * h - type.offsetHeight / 2);
    last = shot;
  }
  return (shot: Shot, alpha: number) => {
    if (!shot.title || alpha <= 0) {
      type.hidden = true;
      type.style.display = "none";
      last = undefined;
      return;
    }
    type.hidden = false;
    if (shot !== last) set(shot);
    type.style.top = Math.round(baseline + (1 - alpha) * short * 0.027) + "px";
    type.style.opacity = String(alpha);
  };
}

export function artProgram(
  content: ArtDirection,
  paint: Painter,
  camera: Camera,
  accent?: (studio: Studio, moment: Moment) => void,
) {
  let draw: ReturnType<Painter> | undefined;
  let copy: ReturnType<typeof lettering>;
  let ground: Brush, air: Brush, studio: Studio;
  return {
    version: 1 as const,
    async render({ frame, inputs, output }: FrameContext) {
      if (!draw) {
        if (inputs) {
          const strength = (key: keyof Camera) => {
            const value = inputs[key];
            if (typeof value !== "number" || value < 0.1 || value > 3)
              throw new RangeError("Expected " + key + " between 0.1 and 3");
            return value * camera[key];
          };
          camera = {
            scale: strength("scale"),
            light: strength("light"),
            energy: strength("energy"),
          };
          const title = String(inputs.title ?? "").trim();
          if (!title) throw new Error("Enter a title for the closing frame");
          content = {
            ...content,
            seed: String(inputs.seed),
            poster: output?.kind === "image",
            shots: content.shots.map((shot) =>
              shot.kind === "closing"
                ? {
                    ...shot,
                    title,
                    caption: String(inputs.subtitle ?? "").trim(),
                  }
                : shot,
            ),
          };
        }
        document.body.style.cssText =
          "margin:0;height:100vh;overflow:hidden;background:#080417";
        const w = innerWidth,
          h = innerHeight;
        ground = layer(w, h).getContext("2d")!;
        const surface = layer(w, h);
        air = layer(w, h).getContext("2d")!;
        studio = {
          w,
          h,
          ground,
          surface,
          air,
          content,
          random: noise(content.seed),
        };
        draw = paint(studio);
        printTexture(studio);
        copy = lettering(studio);
        await document.fonts.ready;
      }
      const shot = content.shots.find((s) => s.start <= frame && frame < s.end);
      if (!shot) throw new Error("No artwork shot at frame " + frame);
      const local = frame - shot.start;
      const closing = shot.kind === "closing";
      const last = content.shots.at(-1)!;
      const first = content.shots[0]!;
      const beat = content.poster
        ? 2.75
        : closing
          ? 2 + local / (last.end - last.start)
          : frame < first.end
            ? (frame / first.end) * (first.end === last.start ? 2 : 1)
            : 1 + (frame - first.end) / (last.start - first.end);
      const seconds = content.poster ? 11 : frame / 30;
      const alpha = content.poster
        ? 1
        : smooth(0, closing ? 20 : 12, local) *
          (closing ? 1 : smooth(0, 12, shot.end - frame - 1));
      for (const c of [ground, air]) {
        c.save();
        c.clearRect(0, 0, innerWidth, innerHeight);
      }
      const moment = {
        frame,
        beat,
        seconds,
        camera,
        label: shot.title ? alpha : 0,
        verticalType: stackIdeographs(innerWidth, innerHeight, content, shot),
      };
      draw(moment);
      ground.restore();
      air.restore();
      if (accent) {
        ground.save();
        air.save();
        accent(studio, moment);
        ground.restore();
        air.restore();
      }
      copy(shot, alpha);
    },
  };
}
