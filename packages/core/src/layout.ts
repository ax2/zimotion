import { linearRgb, srgbToLinear } from "./color.js";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function validateRect(r: Rect) {
  if (
    ![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
    r.width <= 0 ||
    r.height <= 0
  )
    throw new RangeError(
      "Expected a finite rectangle with positive width and height",
    );
}

export function layout(width: number, height: number, inset = 0.06) {
  const bounds: Rect = { x: 0, y: 0, width, height };
  validateRect(bounds);
  if (!(inset >= 0 && inset < 0.5))
    throw new RangeError("inset must be between 0 and 0.5 (exclusive)");
  const safe = {
    x: width * inset,
    y: height * inset,
    width: width * (1 - 2 * inset),
    height: height * (1 - 2 * inset),
  };
  return {
    width,
    height,
    aspect: width / height,
    short: Math.min(width, height),
    long: Math.max(width, height),
    cx: width / 2,
    cy: height / 2,
    bounds,
    safe,
  };
}

// Place artwork inside a destination. Clip to the destination when using cover.
export function place(
  sourceWidth: number,
  sourceHeight: number,
  box: Rect,
  mode: "contain" | "cover" = "contain",
  alignX = 0.5,
  alignY = 0.5,
): Rect {
  validateRect(box);
  validateRect({ x: 0, y: 0, width: sourceWidth, height: sourceHeight });
  if (mode !== "cover" && mode !== "contain")
    throw new RangeError("Choose cover or contain");
  if (![alignX, alignY].every((n) => n >= 0 && n <= 1))
    throw new RangeError("Alignment must be in [0, 1]");
  const scale = (mode === "contain" ? Math.min : Math.max)(
    box.width / sourceWidth,
    box.height / sourceHeight,
  );
  const width = sourceWidth * scale,
    height = sourceHeight * scale;
  return {
    x: box.x + (box.width - width) * alignX,
    y: box.y + (box.height - height) * alignY,
    width,
    height,
  };
}

export interface ClearanceOptions {
  /** Transparent distance to keep clear on all sides of each obstacle. */
  readonly gap?: number;
  readonly alignX?: number;
  readonly alignY?: number;
}

/** Largest uncropped image within the box avoiding up to 64 reserved rectangles.
 * For equally large placements, prefer the requested alignment within the box.
 * All positions, obstacles and gap must share a coordinate system. */
export function placeAvoiding(
  sourceWidth: number,
  sourceHeight: number,
  box: Rect,
  obstacles: readonly (Rect | null)[],
  { gap = 0, alignX = 0.5, alignY = 0.5 }: ClearanceOptions = {},
): Rect {
  const preferred = place(
    sourceWidth,
    sourceHeight,
    box,
    "contain",
    alignX,
    alignY,
  );
  if (
    !Array.isArray(obstacles) ||
    obstacles.length > 64 ||
    ![gap, alignX, alignY].every(Number.isFinite) ||
    gap < 0
  )
    throw new RangeError(
      "Expected up to 64 reserved areas and a nonnegative gap",
    );
  const maxX = box.x + box.width,
    maxY = box.y + box.height;
  if (
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY) ||
    maxX <= box.x ||
    maxY <= box.y
  )
    throw new RangeError("The destination exceeds coordinate precision");
  const zones: { x: number; y: number; right: number; bottom: number }[] = [];
  for (const r of obstacles) {
    if (r === null) continue;
    validateRect(r);
    const x = Math.max(box.x, r.x - gap),
      y = Math.max(box.y, r.y - gap);
    const right = Math.min(maxX, r.x + r.width + gap),
      bottom = Math.min(maxY, r.y + r.height + gap);
    if (x < right && y < bottom) zones.push({ x, y, right, bottom });
  }
  if (!zones.length) return preferred;
  zones.sort(
    (a, b) =>
      a.y - b.y || a.x - b.x || a.bottom - b.bottom || a.right - b.right,
  );
  let best: Rect | undefined,
    bestScale = 0,
    bestDistance = Infinity;
  function fit(x0: number, y0: number, x1: number, y1: number) {
    const scale = Math.min((x1 - x0) / sourceWidth, (y1 - y0) / sourceHeight);
    if (scale <= 0 || scale < bestScale) return;
    const width = sourceWidth * scale,
      height = sourceHeight * scale;
    const px = box.x + (box.width - width) * alignX,
      py = box.y + (box.height - height) * alignY;
    const x = Math.max(x0, Math.min(px, x1 - width)),
      y = Math.max(y0, Math.min(py, y1 - height));
    const distance = Math.hypot(x - px, y - py);
    if (scale > bestScale || distance < bestDistance) {
      bestScale = scale;
      bestDistance = distance;
      best = { x, y, width, height };
    }
  }
  // Every maximal empty rectangle is bounded laterally by a box edge or
  // the exposed edge of an obstacle. Scan the remaining vertical gaps.
  const lefts = new Set([box.x, ...zones.map((r) => r.right)]);
  const rights = new Set([maxX, ...zones.map((r) => r.x)]);
  for (const l of lefts)
    for (const r of rights) {
      if (l >= r || r - l < bestScale * sourceWidth) continue;
      let start = box.y;
      for (const zone of zones) {
        if (zone.x >= r || zone.right <= l) continue;
        if (zone.y > start) fit(l, start, r, zone.y);
        start = Math.max(start, zone.bottom);
        if (start === maxY) break;
      }
      if (start < maxY) fit(l, start, r, maxY);
    }
  if (!best)
    throw new RangeError(
      "No space for the source. Shrink the reserved areas, gap or text.",
    );
  return best;
}

/** Tightly packed RGBA8, in row-major order. */
export interface PixelBuffer {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export function validatePixelBuffer({ width, height, data }: PixelBuffer) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !(data instanceof Uint8ClampedArray) ||
    data.length !== width * height * 4
  )
    throw new RangeError("Expected tightly packed RGBA8 pixels");
}

export interface TextPlacementOptions {
  /** 1–32 ink bounds in canvas pixels, in preference order. Null skips a candidate. */
  readonly boxes: readonly (Rect | null)[];
  /** 1–8 opaque sRGB hex colors, in preference order. */
  readonly colors: readonly string[];
  /** Required ratio against every underlying pixel, 1–21, default 4.5. */
  readonly minContrast?: number;
  /** Up to 64 areas to leave clear, e.g. subjects, legends and other type. */
  readonly obstacles?: readonly (Rect | null)[];
  /** Extra space around each obstacle, in canvas pixels. */
  readonly gap?: number;
}

export interface TextPlacement {
  readonly index: number;
  readonly box: Rect;
  readonly color: string;
  /** Lowest ratio across all inspected pixels and backgrounds. */
  readonly contrast: number;
  /** Largest within-frame RMS color difference, 0–1. Lower is quieter. */
  readonly variation: number;
}

const linearByte = Float64Array.from({ length: 256 }, (_, i) =>
  srgbToLinear(i / 255),
);

function luminance(r: number, g: number, b: number) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function squaredChange(data: Uint8ClampedArray, i: number, j: number) {
  const change = Math.max(
    Math.abs(data[i]! - data[j]!),
    Math.abs(data[i + 1]! - data[j + 1]!),
    Math.abs(data[i + 2]! - data[j + 2]!),
  );
  return change * change;
}

// Compare fine texture and broader contours. Both endpoints must be inside
// the region. Integer sums keep the result independent of traversal order.
function backdropVariation(
  { width, data }: PixelBuffer,
  area: Rect,
  inks: readonly number[],
  contrasts: number[],
) {
  const stride = width * 4;
  const step = Math.round(Math.min(area.width, area.height) / 8);
  let sum = 0,
    pairs = 0;
  for (let y = 0; y < area.height; y++) {
    let i = (area.y + y) * stride + area.x * 4;
    for (let x = 0; x < area.width; x++, i += 4) {
      if (data[i + 3] !== 255) return null;
      const light =
        luminance(
          linearByte[data[i]!]!,
          linearByte[data[i + 1]!]!,
          linearByte[data[i + 2]!]!,
        ) + 0.05;
      for (let k = 0; k < inks.length; k++) {
        const ink = inks[k]!;
        contrasts[k] = Math.min(
          contrasts[k]!,
          light > ink ? light / ink : ink / light,
        );
      }
      if (x) {
        sum += squaredChange(data, i, i - 4);
        pairs++;
      }
      if (y) {
        sum += squaredChange(data, i, i - stride);
        pairs++;
      }
      if (step > 1) {
        if (x >= step) {
          sum += squaredChange(data, i, i - step * 4);
          pairs++;
        }
        if (y >= step) {
          sum += squaredChange(data, i, i - step * stride);
          pairs++;
        }
      }
    }
  }
  return pairs ? Math.sqrt(sum / pairs) / 255 : 0;
}

function countInRange(list: readonly unknown[], min: number, max: number) {
  return Array.isArray(list) && list.length >= min && list.length <= max;
}

// Validate the entire job, including its budget, before reading any pixels.
function placementAreas(
  { boxes, obstacles = [], gap = 0 }: TextPlacementOptions,
  { width, height }: PixelBuffer,
  frameCount: number,
) {
  if (
    !countInRange(boxes, 1, 32) ||
    !countInRange(obstacles, 0, 64) ||
    !Number.isFinite(gap) ||
    gap < 0
  )
    throw new RangeError(
      "Expected 1–32 boxes, up to 64 obstacles and a nonnegative gap",
    );
  for (const obstacle of obstacles)
    if (obstacle !== null) validateRect(obstacle);
  let remaining = 2 ** 25;
  const candidates: { index: number; box: Rect; area: Rect }[] = [];
  for (const [index, box] of boxes.entries()) {
    if (box === null) continue;
    validateRect(box);
    const right = box.x + box.width,
      bottom = box.y + box.height;
    if (right <= box.x || bottom <= box.y)
      throw new RangeError("The text box exceeds coordinate precision");
    if (
      box.x < 0 ||
      box.y < 0 ||
      right > width ||
      bottom > height ||
      obstacles.some(
        (r) =>
          r &&
          r.x - gap < right &&
          r.y - gap < bottom &&
          r.x + r.width + gap > box.x &&
          r.y + r.height + gap > box.y,
      )
    )
      continue;
    const x = Math.floor(box.x),
      y = Math.floor(box.y);
    const area = {
      x,
      y,
      width: Math.ceil(right) - x,
      height: Math.ceil(bottom) - y,
    };
    remaining -= area.width * area.height * frameCount;
    if (remaining < 0)
      throw new RangeError("Text placement exceeds the pixel budget");
    candidates.push({ index, box, area });
  }
  return candidates;
}

/** Choose the quietest clear box and its first qualifying color, or null.
 * Supply 1–8 equal-sized sRGB backgrounds before type, e.g. getImageData().
 * Use the same reference set throughout a shot. Every touched pixel must
 * be opaque. The total budget across boxes and backgrounds is 2^25 pixels.
 * Use the returned index to draw into the original layout, not the ink box. */
export function chooseTextPlacement(
  background: PixelBuffer | readonly PixelBuffer[],
  options: TextPlacementOptions,
): TextPlacement | null {
  const frames = "data" in background ? [background] : background;
  if (!countInRange(frames, 1, 8))
    throw new RangeError("Expected 1–8 background images");
  const first = frames[0]!;
  for (const frame of frames) {
    validatePixelBuffer(frame);
    if (
      frame.width !== first.width ||
      frame.height !== first.height ||
      ("colorSpace" in frame && frame.colorSpace !== "srgb")
    )
      throw new RangeError("Expected same-sized sRGB backgrounds");
  }
  const { colors, minContrast = 4.5 } = options;
  if (
    !countInRange(colors, 1, 8) ||
    !Number.isFinite(minContrast) ||
    minContrast < 1 ||
    minContrast > 21
  )
    throw new RangeError(
      "Expected 1–8 colors and a minimum contrast from 1 to 21",
    );
  const inks = Array.from(
    colors,
    (color) => luminance(...linearRgb(color)) + 0.05,
  );
  let best: TextPlacement | null = null;
  const candidates = placementAreas(options, first, frames.length);
  candidate: for (const { index, box, area } of candidates) {
    const contrasts = inks.map(() => Infinity);
    let variation = 0;
    for (const frame of frames) {
      const change = backdropVariation(frame, area, inks, contrasts);
      if (change === null || (best && change >= best.variation))
        continue candidate;
      variation = Math.max(variation, change);
    }
    const k = contrasts.findIndex((ratio) => ratio >= minContrast);
    if (k === -1) continue;
    best = {
      index,
      box: { ...box },
      color: colors[k]!,
      contrast: contrasts[k]!,
      variation,
    };
    if (!variation) break;
  }
  return best;
}
