import type { MeasuredPath } from "./paths.js";
import { defineScene } from "./scene.js";
import type { FrameContext } from "./clock.js";
import { layout, validateRect } from "./layout.js";
import type { Rect } from "./layout.js";

export interface CanvasFrame extends FrameContext {
  readonly view: ReturnType<typeof layout>;
  readonly progress: number;
}

export function defineCanvas(
  draw: (
    canvas: CanvasRenderingContext2D,
    frame: CanvasFrame,
  ) => void | Promise<void>,
) {
  let context: CanvasRenderingContext2D | undefined;
  return defineScene(async (frame) => {
    if (!context) {
      const element = document.createElement("canvas");
      element.width = innerWidth;
      element.height = innerHeight;
      element.style.cssText = "position:fixed;inset:0;display:block";
      document.body.append(element);
      const drawing = element.getContext("2d");
      if (!drawing) throw new Error("Canvas 2D is unavailable");
      context = drawing;
    }
    const { width, height } = context.canvas;
    context.reset();
    await draw(context, {
      ...frame,
      view: layout(width, height),
      progress:
        frame.durationFrames === 1
          ? 0
          : frame.frame / (frame.durationFrames - 1),
    });
  });
}

export interface TextStyle {
  readonly min: number;
  readonly max: number;
  readonly family: string;
  readonly weight?: string | number;
  readonly lineHeight?: number;
  readonly maxLines?: number;
  readonly align?: "center" | "left" | "right";
  readonly locale?: string;
  readonly wrap?: "greedy" | "balanced";
}

const noStart = /^[，。：？！、；”’）】》〉」』…！,.!?:;)]/u;
const noEnd = /[（“‘【《〈「『(]$/u;

function tokens(text: string, words: Intl.Segmenter) {
  const result: string[] = [];
  for (const { segment } of words.segment(text)) {
    const prev = result.at(-1);
    if (prev && (noStart.test(segment) || noEnd.test(prev)))
      result[result.length - 1] += segment;
    else result.push(segment);
  }
  return result;
}

// Among equally short wraps, minimize the sum of squared unused widths.
// Restrict the search to short headings/captions; long paragraphs keep their
// linear greedy pass. Work only on the final chosen font size.
function balance(
  c: CanvasRenderingContext2D,
  words: readonly string[],
  width: number,
  count: number,
  clusters: Intl.Segmenter,
) {
  if (count < 2 || words.length > 96) return;
  const inkWidth = (value: string) => {
    const m = c.measureText(value);
    return Math.max(
      m.width,
      m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
    );
  };
  const parts: string[] = [];
  for (const word of words) {
    if (!word.trim() && parts.length) parts[parts.length - 1] += word;
    else if (!word.trim()) continue;
    else if (inkWidth(word) > width) {
      if (word.length > 256) return;
      parts.push(...tokens(word, clusters));
    } else parts.push(word);
    if (parts.length > 96) return;
  }
  type Break = { lines: number; cost: number; previous: number; value: string };
  const best: (Break | undefined)[] = [
    { lines: 0, cost: 0, previous: -1, value: "" },
  ];
  for (let start = 0; start < parts.length; start++) {
    const prefix = best[start];
    if (!prefix || prefix.lines >= count) continue;
    let phrase = "";
    for (let end = start; end < parts.length; end++) {
      phrase += parts[end]!;
      const value = phrase.trimEnd();
      const space = width - inkWidth(value);
      if (space < 0) break;
      if (
        (start && noStart.test(value)) ||
        (end + 1 < parts.length && noEnd.test(value))
      )
        continue;
      const cost = prefix.cost + space * space;
      const old = best[end + 1],
        lines = prefix.lines + 1;
      if (!old || lines < old.lines || (lines === old.lines && cost < old.cost))
        best[end + 1] = { lines, cost, previous: start, value };
    }
  }
  if (best[parts.length]?.lines !== count) return;
  const result: string[] = [];
  for (let cursor = parts.length; cursor > 0; ) {
    const item = best[cursor]!;
    result.push(item.value);
    cursor = item.previous;
  }
  return result.reverse();
}

// Measure without drawing or changing the caller's text state.
export function measureTextBlock(
  c: CanvasRenderingContext2D,
  text: string,
  box: Rect,
  style: TextStyle,
) {
  validateRect(box);
  const {
    family,
    min,
    max,
    align = "center",
    weight = 500,
    lineHeight = 1.2,
    maxLines = 16,
    locale = "zh-Hans",
  } = style;
  if (
    (style.wrap !== undefined &&
      style.wrap !== "greedy" &&
      style.wrap !== "balanced") ||
    !family.trim() ||
    !Number.isSafeInteger(min) ||
    !Number.isSafeInteger(max) ||
    min < 1 ||
    max < min ||
    !Number.isFinite(lineHeight) ||
    lineHeight <= 0 ||
    !Number.isSafeInteger(maxLines) ||
    maxLines < 1 ||
    !["center", "left", "right"].includes(align)
  )
    throw new RangeError("Invalid fitText typography options");
  const words = new Intl.Segmenter(locale, { granularity: "word" });
  const clusters = new Intl.Segmenter(locale, { granularity: "grapheme" });
  const paragraphs = text.split(/\r\n?|\n/u).map((line) => tokens(line, words));
  const font = (size: number) => weight + " " + size + "px " + family;
  c.save();
  try {
    c.textAlign = align;
    c.textBaseline = "alphabetic";
    function measure(size: number, balanced = false) {
      c.font = font(size);
      const lines: string[] = [];
      const step = size * lineHeight;
      let up = 0,
        down = 0;
      const fits = (copy: string) => {
        const m = c.measureText(copy);
        return (
          Math.max(
            m.width,
            m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
          ) <= box.width
        );
      };
      for (const paragraph of paragraphs) {
        const start = lines.length;
        let line = "";
        for (const word of paragraph) {
          if (line && !fits(line + word)) {
            lines.push(line.trimEnd());
            line = "";
            if (lines.length >= maxLines) return;
          }
          if (!line && !word.trim()) continue;
          if (fits(word)) {
            line += word;
            continue;
          }
          for (const { segment } of clusters.segment(word)) {
            if (!fits(segment)) return;
            if (line && !fits(line + segment)) {
              lines.push(line);
              if (lines.length >= maxLines) return;
              line = "";
            }
            line += segment;
          }
        }
        lines.push(line.trimEnd());
        if (balanced) {
          const replacements = balance(
            c,
            paragraph,
            box.width,
            lines.length - start,
            clusters,
          );
          if (replacements)
            lines.splice(start, lines.length - start, ...replacements);
        }
        if (lines.length > maxLines || (lines.length - 1) * step > box.height)
          return;
      }
      const ink = lines.map((line) => c.measureText(line));
      for (const m of ink) {
        up = Math.max(up, m.actualBoundingBoxAscent);
        down = Math.max(down, m.actualBoundingBoxDescent);
      }
      const height = (lines.length - 1) * step + up + down;
      if (height > box.height || (lines.length > 1 && up + down > step)) return;
      const origin =
        box.x +
        box.width * (align === "center" ? 0.5 : align === "left" ? 0 : 1);
      const top = box.y + (box.height - height) / 2 + up;
      return {
        size,
        lines: lines.map((value, i) => ({
          value,
          x: Math.max(
            box.x + ink[i]!.actualBoundingBoxLeft,
            Math.min(
              origin,
              box.x + box.width - ink[i]!.actualBoundingBoxRight,
            ),
          ),
          y: top + i * step,
        })),
      };
    }
    let low = min,
      high = max,
      best: ReturnType<typeof measure>;
    while (low <= high) {
      const size = low + Math.floor((high - low) / 2);
      const trial = measure(size);
      if (trial) {
        best = trial;
        low = size + 1;
      } else high = size - 1;
    }
    if (!best)
      throw new RangeError(
        "Text does not fit the specified bounds. Shorten it or enlarge the layout.",
      );
    const result =
      style.wrap === "balanced" ? (measure(best.size, true) ?? best) : best;
    c.font = font(result.size);
    const ink = mergeInk(
      result.lines.map((line) =>
        inkBounds(line.x, line.y, 0, c.measureText(line.value)),
      ),
    );
    return { ...result, ink };
  } finally {
    c.restore();
  }
}

// Preserve the established draw-and-measure interface.
export function fitText(
  c: CanvasRenderingContext2D,
  text: string,
  box: Rect,
  style: TextStyle,
) {
  const best = measureTextBlock(c, text, box, style);
  c.save();
  try {
    c.font = (style.weight ?? 500) + " " + best.size + "px " + style.family;
    c.textAlign = style.align ?? "center";
    c.textBaseline = "alphabetic";
    for (const line of best.lines)
      if (line.value) c.fillText(line.value, line.x, line.y);
    return best;
  } finally {
    c.restore();
  }
}

export interface CaptionStyle {
  /** Maximum area. The block is anchored to the bottom of this rectangle. */
  readonly box?: Rect;
  readonly family?: string;
  readonly weight?: number | string;
  readonly min?: number;
  readonly max?: number;
  readonly maxLines?: number;
  readonly locale?: string;
  readonly color?: string;
  readonly background?: string;
}

export function paintCaptions(
  c: CanvasRenderingContext2D,
  cues: readonly { readonly text: string }[],
  style: CaptionStyle = {},
) {
  if (!cues.length) return [];
  const { width, height, short } = layout(c.canvas.width, c.canvas.height);
  const box = style.box ?? {
    x: width * 0.065,
    y: height * 0.5,
    width: width * 0.87,
    height: height * (height > width ? 0.36 : 0.42),
  };
  validateRect(box);
  const max = style.max ?? Math.max(14, Math.round(short * 0.049));
  const min =
    style.min ?? Math.min(max, Math.max(8, Math.round(short * 0.031)));
  const family =
    style.family ??
    '"Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  const weight = style.weight ?? 600;
  const padX = 0.55 * max,
    padY = 0.32 * max;
  const text = cues.map((cue) => cue.text).join("\n");
  if (!text.trim()) throw new RangeError("Expected nonempty caption text");
  c.save();
  try {
    const result = measureTextBlock(
      c,
      text,
      {
        x: box.x + padX,
        y: box.y + padY,
        width: box.width - 2 * padX,
        height: box.height - 2 * padY,
      },
      {
        min,
        max,
        family,
        weight,
        align: "center",
        lineHeight: 1.32,
        wrap: "balanced",
        maxLines: style.maxLines ?? 4,
        locale: style.locale ?? "zh-Hans",
      },
    );
    c.font = weight + " " + result.size + "px " + family;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    const ink = result.lines
      .filter((line) => line.value)
      .map(({ value, x, y }) => {
        const m = c.measureText(value);
        return {
          left: x - m.actualBoundingBoxLeft,
          right: x + m.actualBoundingBoxRight,
          top: y - m.actualBoundingBoxAscent,
          bottom: y + m.actualBoundingBoxDescent,
        };
      });
    const top = Math.min(...ink.map((item) => item.top));
    const bottom = Math.max(...ink.map((item) => item.bottom));
    const left = Math.min(...ink.map((item) => item.left));
    const right = Math.max(...ink.map((item) => item.right));
    const offset = box.y + box.height - padY - bottom;
    const plate = new Path2D();
    plate.roundRect(
      left - padX,
      top + offset - padY,
      right - left + padX * 2,
      bottom - top + padY * 2,
      result.size * 0.21,
    );
    c.fillStyle = style.background ?? "rgba(9, 12, 18, 0.86)";
    c.fill(plate);
    c.fillStyle = style.color ?? "#ffffff";
    for (const { value, x, y } of result.lines)
      if (value) c.fillText(value, x, y + offset);
    return ink.map((rect) => ({
      ...rect,
      top: rect.top + offset,
      bottom: rect.bottom + offset,
      fontSize: result.size,
    }));
  } finally {
    c.restore();
  }
}

export interface PathTextStyle
  extends Pick<TextStyle, "min" | "max" | "family" | "weight" | "locale"> {
  /** Arc fractions. Descending limits reverse both reading direction and the local normal. */
  readonly from?: number;
  readonly to?: number;
  readonly align?: "start" | "center" | "end";
  readonly orientation?: "tangent" | "upright";
  /** Extra distance in pixels between adjacent groups. */
  readonly tracking?: number;
  /** Baseline offset along the reading direction's left normal, in canvas coordinates. */
  readonly offset?: number;
}
export interface PathGlyph {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly advance: number;
  /** Position in the original path's coordinate system. */
  readonly fraction: number;
  readonly ink: Rect;
}
export interface PathTextLayout {
  readonly fits: boolean;
  readonly size: number;
  readonly font: string;
  readonly width: number;
  readonly available: number;
  readonly glyphs: readonly PathGlyph[];
  /** Axis-aligned envelope of the transformed ink, before the caller's canvas transform. */
  readonly ink: Rect | null;
}

function pathFont(c: CanvasRenderingContext2D, font: string) {
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.letterSpacing = "0px";
  c.wordSpacing = "0px";
  c.font = font;
}

function mergeInk(areas: readonly Rect[]): Rect | null {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const ink of areas) {
    if (!ink.width || !ink.height) continue;
    x0 = Math.min(x0, ink.x);
    y0 = Math.min(y0, ink.y);
    x1 = Math.max(x1, ink.x + ink.width);
    y1 = Math.max(y1, ink.y + ink.height);
  }
  return Number.isFinite(x0)
    ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
    : null;
}

function inkBounds(x: number, y: number, angle: number, m: TextMetrics): Rect {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const dx of [-m.actualBoundingBoxLeft, m.actualBoundingBoxRight])
    for (const dy of [-m.actualBoundingBoxAscent, m.actualBoundingBoxDescent]) {
      const px = x + cos * dx - sin * dy,
        py = y + sin * dx + cos * dy;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Fit a single line by its advance. Pass an array to shape each group as a unit. */
export function measurePathText(
  c: CanvasRenderingContext2D,
  text: string | readonly string[],
  path: MeasuredPath,
  style: PathTextStyle,
): PathTextLayout {
  const {
    min,
    max,
    family,
    weight = 500,
    locale = "zh-Hans",
    from = 0,
    to = 1,
    align = "center",
    orientation = "tangent",
    tracking = 0,
    offset = 0,
  } = style;
  const span = Math.abs(to - from);
  if (
    ![from, to, tracking, offset].every(Number.isFinite) ||
    span <= 0 ||
    span > 1 + 1e-12 ||
    (!path.closed && (Math.min(from, to) < 0 || Math.max(from, to) > 1)) ||
    !Number.isSafeInteger(min) ||
    !Number.isSafeInteger(max) ||
    min < 1 ||
    min > max ||
    max > 8192 ||
    typeof family !== "string" ||
    !family.trim() ||
    !["start", "center", "end"].includes(align) ||
    !["tangent", "upright"].includes(orientation)
  )
    throw new RangeError("Invalid path text interval or typography");
  if (
    typeof text === "string"
      ? text.length > 8192
      : !Array.isArray(text) || text.length > 512
  )
    throw new RangeError(
      "Expected a single line of up to 512 groups and 8192 characters",
    );
  const groups: string[] =
    typeof text === "string"
      ? Array.from(
          new Intl.Segmenter(locale, { granularity: "grapheme" }).segment(text),
          (s) => s.segment,
        )
      : [...text];
  if (
    !groups.length ||
    groups.length > 512 ||
    groups.some(
      (g) => typeof g !== "string" || !g || /[\r\n\u2028\u2029]/u.test(g),
    ) ||
    groups.reduce((n, g) => n + g.length, 0) > 8192
  )
    throw new RangeError(
      "Expected a single line of up to 512 nonempty groups and 8192 characters",
    );
  const available = path.length * span;
  const sign = to > from ? 1 : -1;
  const makeFont = (size: number) => weight + " " + size + "px " + family;
  if (typeof CSS !== "undefined" && !CSS.supports("font", makeFont(min)))
    throw new RangeError("Invalid path text font");
  c.save();
  try {
    function measure(size: number) {
      const font = makeFont(size);
      pathFont(c, font);
      const metrics = groups.map((g) => c.measureText(g));
      const width =
        metrics.reduce((w, m) => w + m.width, 0) +
        (groups.length - 1) * tracking;
      if (!Number.isFinite(width))
        throw new RangeError("Path text advance is not finite");
      return { font, size, width, metrics };
    }
    let selected = measure(min);
    let lo = min + 1,
      hi = max;
    while (lo <= hi) {
      const n = Math.floor((lo + hi) / 2);
      const trial = measure(n);
      if (trial.width <= available) {
        selected = trial;
        lo = n + 1;
      } else hi = n - 1;
    }
    const { font, size, width, metrics } = selected;
    if (metrics.some((m, i) => i + 1 < groups.length && m.width + tracking < 0))
      throw new RangeError("Negative tracking moves a group backwards");
    const base = { size, font, width, available };
    if (width > available)
      return { ...base, fits: false, glyphs: [], ink: null };
    let cursor =
      (available - width) * (align === "start" ? 0 : align === "end" ? 1 : 0.5);
    const glyphs = groups.map((value, i) => {
      const m = metrics[i]!;
      const fraction = from + (sign * (cursor + m.width / 2)) / path.length;
      const p = path.at(fraction, Math.min(m.width, path.length));
      const x = p.x + sign * offset * p.normal[0],
        y = p.y + sign * offset * p.normal[1];
      const angle =
        orientation === "upright"
          ? 0
          : Math.atan2(sign * p.tangent[1], sign * p.tangent[0]);
      const ink = inkBounds(x, y, angle, m);
      cursor += m.width + tracking;
      return { text: value, x, y, angle, advance: m.width, fraction, ink };
    });
    return {
      ...base,
      fits: true,
      glyphs,
      ink: mergeInk(glyphs.map((g) => g.ink)),
    };
  } finally {
    c.restore();
  }
}

/** Draw with the current fill and transform. Reject overflow before painting. */
export function paintPathText(
  c: CanvasRenderingContext2D,
  text: string | readonly string[],
  path: MeasuredPath,
  style: PathTextStyle,
): PathTextLayout {
  const layout = measurePathText(c, text, path, style);
  if (!layout.fits)
    throw new RangeError(
      "Text does not fit the available path length at the minimum font size",
    );
  c.save();
  try {
    pathFont(c, layout.font);
    for (const glyph of layout.glyphs) {
      c.save();
      try {
        c.translate(glyph.x, glyph.y);
        c.rotate(glyph.angle);
        c.fillText(glyph.text, 0, 0);
      } finally {
        c.restore();
      }
    }
  } finally {
    c.restore();
  }
  return layout;
}
