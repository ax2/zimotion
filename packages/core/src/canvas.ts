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

// Draw with the caller's current fillStyle and alpha. Keep fit measurements
// independent of any platform font-size defaults or the previous frame.
export function fitText(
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
    function measure(size: number) {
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
              line = "";
            }
            line += segment;
          }
        }
        lines.push(line.trimEnd());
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
    c.font = font(best.size);
    for (const line of best.lines)
      if (line.value) c.fillText(line.value, line.x, line.y);
    return best;
  } finally {
    c.restore();
  }
}
