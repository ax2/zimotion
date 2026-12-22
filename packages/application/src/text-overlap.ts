import { outsideClip } from "../../browser/src/composite-text.js";
import type { TextBounds } from "../../browser/src/text-bounds.js";
import type { Clip } from "../../core/src/index.js";

export const overlapThresholds = {
  maxLines: 1024,
  minPixels: 1,
  minAxisRatio: 0.1,
  minAreaRatio: 0.05,
  repeatTolerance: 1,
} as const;

export interface TextOverlap {
  readonly code: "text_overlap";
  readonly layer: string;
  readonly example: TextBounds;
  readonly otherLayer: string;
  readonly other: TextBounds;
  readonly intersection: Clip;
  readonly overlapRatio: number;
}

function sameLabel(a: TextBounds, b: TextBounds) {
  if (a.source !== b.source) return false;
  if (a.source === "dom") return a.node === b.node;
  return (
    (a.repeatOf ?? a.node) === (b.repeatOf ?? b.node) &&
    Math.abs(a.left + a.right - b.left - b.right) <=
      2 * overlapThresholds.repeatTolerance &&
    Math.abs(a.top + a.bottom - b.top - b.bottom) <=
      2 * overlapThresholds.repeatTolerance
  );
}

// Retain only the current frame. Compare in final output coordinates, where
// DOM lines, transformed canvas ink and compositor captions share a scale.
export function frameTextOverlap() {
  const lines: { layer: string; box: TextBounds }[] = [];
  let largest = 0;
  let warning: TextOverlap | undefined;
  function add(layer: string, bounds: readonly TextBounds[]) {
    for (const b of bounds) {
      if (b.clipped || b.revealing || outsideClip(b, b.clip)) continue;
      const bw = b.right - b.left,
        bh = b.bottom - b.top;
      if (!(bw > 0 && bh > 0)) continue;
      if (lines.length >= overlapThresholds.maxLines)
        return { truncated: true };
      for (const { layer: previous, box: a } of lines) {
        const left = Math.max(a.left, b.left),
          right = Math.min(a.right, b.right);
        const width = right - left;
        if (width < overlapThresholds.minPixels) continue;
        const top = Math.max(a.top, b.top),
          bottom = Math.min(a.bottom, b.bottom);
        const height = bottom - top;
        const area = width * height;
        if (height < overlapThresholds.minPixels || area <= largest) continue;
        if (layer === previous && sameLabel(a, b)) continue;
        const aw = a.right - a.left,
          ah = a.bottom - a.top;
        if (
          width < Math.min(aw, bw) * overlapThresholds.minAxisRatio ||
          height < Math.min(ah, bh) * overlapThresholds.minAxisRatio
        )
          continue;
        const overlapRatio = area / Math.min(aw * ah, bw * bh);
        if (overlapRatio < overlapThresholds.minAreaRatio) continue;
        largest = area;
        warning = {
          code: "text_overlap",
          layer: previous,
          example: a,
          otherLayer: layer,
          other: b,
          intersection: { left, top, right, bottom },
          overlapRatio,
        };
      }
      lines.push({ layer, box: b });
    }
    return { truncated: false };
  }
  return { add, result: () => warning };
}
