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
