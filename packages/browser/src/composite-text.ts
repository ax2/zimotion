import type {
  Clip,
  CompositeFrame,
  CompositeStep,
} from "../../core/src/index.js";
import type { MeasuredText, TextPoint } from "./text-bounds.js";

export function corners(rect: Clip) {
  return [
    [rect.left, rect.top],
    [rect.right, rect.top],
    [rect.right, rect.bottom],
    [rect.left, rect.bottom],
  ] as const;
}
function covered(
  x: number,
  y: number,
  { reveal: r, width: w, height: h }: CompositeFrame,
) {
  if (!r || r.progress === 1) return true;
  const p = r.progress * (1 + r.feather) - r.feather;
  if (r.kind === "wipe") {
    const a = Math.cos(r.angle),
      b = Math.sin(r.angle);
    return (
      (x - w / 2) * a + (y - h / 2) * b <=
      (p - 0.5) * (Math.abs(a) * w + Math.abs(b) * h)
    );
  }
  const cx = w * r.centerX,
    cy = h * r.centerY;
  if (r.kind === "iris")
    return (
      Math.hypot(x - cx, y - cy) <=
      p * Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy))
    );
  const phase = (Math.atan2(y - cy, x - cx) - r.angle) / (2 * Math.PI);
  return phase - Math.floor(phase) <= p;
}
export function outsideClip(rect: Clip, clip: Clip) {
  return (
    rect.left < clip.left - 0.5 ||
    rect.right > clip.right + 0.5 ||
    rect.top < clip.top - 0.5 ||
    rect.bottom > clip.bottom + 0.5
  );
}

/** Measure the original four ink corners through the stack. Replacing a
 * rotated box with its envelope at each level would inflate inverse turns. */
export function compositedText(
  lines: MeasuredText[],
  stack: readonly CompositeStep[] | undefined,
): MeasuredText[] {
  if (!stack?.length) return lines;
  return lines.map((line) => {
    let points: readonly TextPoint[] = line.corners ?? corners(line);
    let oriented = !!line.corners;
    let clipped = outsideClip(line, line.clip),
      revealing = false;
    let bounds: Clip = line,
      clip = line.clip;
    let a = 1,
      b = 0,
      c = 0,
      d = 1;
    for (let k = stack.length - 1; k >= 0; k--) {
      const { effect, clip: crop } = stack[k]!;
      const {
        width,
        height,
        matrix: [xx, yx, xy, yy, tx, ty],
      } = effect;
      oriented ||= xy !== 0 || yx !== 0;
      points = points.map(
        ([x, y]) => [xx * x + xy * y + tx, yx * x + yy * y + ty] as const,
      );
      const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]);
      bounds = {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
      clip = {
        left: crop.left * width,
        right: crop.right * width,
        top: crop.top * height,
        bottom: crop.bottom * height,
      };
      clipped ||= outsideClip(bounds, clip);
      revealing ||= points.some(([x, y]) => !covered(x, y, effect));
      [a, b, c, d] = [
        xx * a + xy * b,
        yx * a + yy * b,
        xx * c + xy * d,
        yx * c + yy * d,
      ];
    }
    // Smallest singular value of the accumulated linear transform.
    const trace = a * a + b * b + c * c + d * d,
      det = Math.abs(a * d - b * c);
    const major = Math.sqrt(
      (trace + Math.sqrt(Math.max(0, trace * trace - 4 * det * det))) / 2,
    );
    return {
      ...line,
      ...bounds,
      ...(oriented && { corners: points }),
      clip,
      fontSize: line.fontSize * (major ? det / major : 0),
      ...(clipped && { clipped: true }),
      ...(revealing && { revealing: true }),
    };
  });
}
