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
