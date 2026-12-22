import { PNG } from "pngjs";

export interface ChangeBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
function compare(
  a: Buffer,
  b: Buffer,
  width?: number,
  mask?: Buffer,
  region?: ChangeBounds,
) {
  if (!a.length || a.length !== b.length || a.length % 4)
    throw new RangeError("Expected equally sized RGBA samples");
  let changedPixels = 0,
    maxChannelDelta = 0;
  let totalChange = 0,
    lumaChange = 0;
  let left = Infinity,
    top = Infinity,
    right = -1,
    bottom = -1;
  const stride = (width ?? a.length / 4) * 4;
  const start = region ? region.y * stride + region.x * 4 : 0;
  const end = region ? start + region.height * stride : a.length;
  const span = region ? region.width * 4 : stride;
  for (let row = start; row < end; row += stride) {
    for (let i = row; i < row + span; i += 4) {
      if (a.readUInt32LE(i) === b.readUInt32LE(i)) {
        if (mask) {
          // Invisible RGB must not show through the dark reference image.
          const gray =
            12 +
            Math.round(
              ((b[i]! + 2 * b[i + 1]! + b[i + 2]!) * b[i + 3]!) / (16 * 255),
            );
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
      if (width === undefined) {
        totalChange += delta;
        lumaChange +=
          54 * (b[i]! - a[i]!) +
          183 * (b[i + 1]! - a[i + 1]!) +
          19 * (b[i + 2]! - a[i + 2]!);
      }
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
  }
  const bounds =
    right >= 0
      ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
      : undefined;
  return {
    changedPixels,
    maxChannelDelta,
    totalChange,
    lumaChange,
    ...(bounds && { bounds }),
  };
}
export function temporalDifference(a: Buffer, b: Buffer) {
  const { changedPixels, maxChannelDelta, totalChange, lumaChange } = compare(
    a,
    b,
  );
  const pixels = a.length / 4;
  return {
    changedPixels,
    maxChannelDelta,
    changedRatio: changedPixels / pixels,
    meanChange: totalChange / (255 * pixels),
    lumaDelta: lumaChange / (256 * 255 * pixels),
  };
}
export function difference(a: Buffer, b: Buffer) {
  const { changedPixels, maxChannelDelta } = compare(a, b);
  return { changedPixels, maxChannelDelta };
}
// The caller validates the region once for the entire pair of sequences.
export function frameDifference(a: PNG, b: PNG, region?: ChangeBounds) {
  const { changedPixels, maxChannelDelta, bounds } = compare(
    a.data,
    b.data,
    a.width,
    undefined,
    region,
  );
  return { changedPixels, maxChannelDelta, bounds };
}
export function changeImage(a: PNG, b: PNG) {
  if (a.width !== b.width || a.height !== b.height)
    throw new RangeError("Cannot compare different frame dimensions");
  const image = new PNG({ width: b.width, height: b.height });
  const { changedPixels, maxChannelDelta, bounds } = compare(
    a.data,
    b.data,
    b.width,
    image.data,
  );
  return {
    image,
    metrics: {
      changedPixels,
      maxChannelDelta,
      ...(bounds && { bounds }),
      changedRatio: changedPixels / (b.width * b.height),
    },
  };
}
