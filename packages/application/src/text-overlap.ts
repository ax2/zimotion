import { corners, outsideClip } from "../../browser/src/composite-text.js";
import {
  reportBounds,
  type MeasuredText,
  type TextBounds,
  type TextPoint,
} from "../../browser/src/text-bounds.js";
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

function sameLabel(a: MeasuredText, b: MeasuredText) {
  if (a.source !== b.source) return false;
  if (a.source === "dom") return (a.flow ?? a.node) === (b.flow ?? b.node);
  return (
    (a.repeatOf ?? a.node) === (b.repeatOf ?? b.node) &&
    Math.abs(a.left + a.right - b.left - b.right) <=
      2 * overlapThresholds.repeatTolerance &&
    Math.abs(a.top + a.bottom - b.top - b.bottom) <=
      2 * overlapThresholds.repeatTolerance
  );
}

function side(a: TextPoint, b: TextPoint, p: TextPoint) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function signedArea(points: readonly TextPoint[]) {
  let twice = 0;
  for (let i = 2; i < points.length; i++)
    twice += side(points[0]!, points[i - 1]!, points[i]!);
  return twice / 2;
}

// Sutherland–Hodgman clipping. Both operands are affine images of rectangles.
// Mirroring either label can flip its winding.
function tiltedIntersection(a: MeasuredText, b: MeasuredText) {
  let polygon: readonly TextPoint[] = a.corners ?? corners(a);
  const clip = b.corners ?? corners(b);
  const clipArea = signedArea(clip);
  const smaller = Math.min(Math.abs(signedArea(polygon)), Math.abs(clipArea));
  if (!smaller) return;
  const winding = Math.sign(clipArea);
  for (let i = 0; i < clip.length; i++) {
    const start = clip[i]!,
      end = clip[(i + 1) % clip.length]!;
    const output: TextPoint[] = [];
    let p = polygon[polygon.length - 1]!;
    let from = winding * side(start, end, p);
    for (const q of polygon) {
      const to = winding * side(start, end, q);
      if ((from < 0 && to > 0) || (from > 0 && to < 0)) {
        const t = from / (from - to);
        output.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
      if (to >= 0) output.push(q);
      p = q;
      from = to;
    }
    if (output.length < 3) return;
    polygon = output;
  }
  const area = Math.abs(signedArea(polygon));
  if (!area) return;
  const xs = polygon.map(([x]) => x),
    ys = polygon.map(([, y]) => y);
  return {
    area,
    overlapRatio: Math.min(1, area / smaller),
    intersection: {
      left: Math.min(...xs),
      top: Math.min(...ys),
      right: Math.max(...xs),
      bottom: Math.max(...ys),
    },
  };
}

// Retain only the current frame. Compare in final output coordinates, where
// DOM lines, transformed canvas ink and compositor captions share a scale.
export function frameTextOverlap() {
  const lines: { layer: string; box: MeasuredText }[] = [];
  let largest = 0;
  let warning: TextOverlap | undefined;
  function add(layer: string, bounds: readonly MeasuredText[]) {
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
        const upperBound = width * height;
        if (height < overlapThresholds.minPixels || upperBound <= largest)
          continue;
        if (layer === previous && sameLabel(a, b)) continue;
        const aw = a.right - a.left,
          ah = a.bottom - a.top;
        const minWidth = Math.max(
          overlapThresholds.minPixels,
          Math.min(aw, bw) * overlapThresholds.minAxisRatio,
        );
        const minHeight = Math.max(
          overlapThresholds.minPixels,
          Math.min(ah, bh) * overlapThresholds.minAxisRatio,
        );
        if (width < minWidth || height < minHeight) continue;
        const hit =
          a.corners || b.corners
            ? tiltedIntersection(a, b)
            : {
                area: upperBound,
                overlapRatio: upperBound / Math.min(aw * ah, bw * bh),
                intersection: { left, top, right, bottom },
              };
        if (
          !hit ||
          hit.area <= largest ||
          hit.overlapRatio < overlapThresholds.minAreaRatio
        )
          continue;
        const { intersection, overlapRatio } = hit;
        if (
          intersection.right - intersection.left < minWidth ||
          intersection.bottom - intersection.top < minHeight
        )
          continue;
        largest = hit.area;
        warning = {
          code: "text_overlap",
          layer: previous,
          example: reportBounds(a),
          otherLayer: layer,
          other: reportBounds(b),
          intersection,
          overlapRatio,
        };
      }
      lines.push({ layer, box: b });
    }
    return { truncated: false };
  }
  return { add, result: () => warning };
}
