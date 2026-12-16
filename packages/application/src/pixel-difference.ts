import { PNG } from "pngjs";

export interface ChangeBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
function compare(a: Buffer, b: Buffer, width?: number, mask?: Buffer) {
  if (!a.length || a.length !== b.length || a.length % 4)
    throw new RangeError("Expected equally sized RGBA samples");
  let changedPixels = 0,
    maxChannelDelta = 0;
  let left = Infinity,
    top = Infinity,
    right = -1,
    bottom = -1;
  for (let i = 0; i < a.length; i += 4) {
    if (a.readUInt32LE(i) === b.readUInt32LE(i)) {
      if (mask) {
        const gray = 12 + Math.round((b[i]! + 2 * b[i + 1]! + b[i + 2]!) / 16);
        mask[i] = mask[i + 1] = mask[i + 2] = gray;
        mask[i + 3] = 255;
      }
      continue;
    }
    changedPixels++;
    let delta = 0;
    for (let c = 0; c < 4; c++)
      delta = Math.max(delta, Math.abs(a[i + c]! - b[i + c]!));
    maxChannelDelta = Math.max(maxChannelDelta, delta);
    if (width) {
      const n = i / 4,
        x = n % width,
        y = Math.floor(n / width);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
    if (mask) {
      const t = Math.sqrt(delta / 255);
      mask[i] = 255;
      mask[i + 1] = Math.round(48 + 185 * t);
      mask[i + 2] = Math.round(117 - 56 * t);
      mask[i + 3] = 255;
    }
  }
  const bounds =
    right >= 0
      ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
      : undefined;
  return { changedPixels, maxChannelDelta, ...(bounds && { bounds }) };
}
export function difference(a: Buffer, b: Buffer) {
  const { changedPixels, maxChannelDelta } = compare(a, b);
  return { changedPixels, maxChannelDelta };
}
export function changeImage(a: PNG, b: PNG) {
  if (a.width !== b.width || a.height !== b.height)
    throw new RangeError("Cannot compare different frame dimensions");
  const image = new PNG({ width: b.width, height: b.height });
  const metrics = compare(a.data, b.data, b.width, image.data);
  return {
    image,
    metrics: {
      ...metrics,
      changedRatio: metrics.changedPixels / (b.width * b.height),
    },
  };
}
