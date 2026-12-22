import type { ChangeBounds } from "./pixel-difference.js";
import { PNG } from "pngjs";

// Average source pixels inside a thumbnail pixel. All ZiMotion preview frames
// are already composited over an opaque canvas.
export function paintThumbnail(
  sheet: PNG,
  source: PNG,
  left: number,
  top: number,
  width: number,
  height: number,
) {
  if (
    left < 0 ||
    top < 0 ||
    width <= 0 ||
    height <= 0 ||
    left + width > sheet.width ||
    top + height > sheet.height
  )
    throw new RangeError("Thumbnail does not fit the preview sheet");
  const dx = source.width / width,
    dy = source.height / height;
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * dy),
      y1 = Math.max(y0 + 1, Math.floor((y + 1) * dy));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * dx),
        x1 = Math.max(x0 + 1, Math.floor((x + 1) * dx));
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let row = y0; row < y1; row++) {
        for (let col = x0; col < x1; col++) {
          const i = (row * source.width + col) * 4;
          r += source.data[i]!;
          g += source.data[i + 1]!;
          b += source.data[i + 2]!;
          a += source.data[i + 3]!;
        }
      }
      const pixel = ((y + top) * sheet.width + x + left) * 4;
      const count = (y1 - y0) * (x1 - x0);
      sheet.data[pixel] = Math.round(r / count);
      sheet.data[pixel + 1] = Math.round(g / count);
      sheet.data[pixel + 2] = Math.round(b / count);
      sheet.data[pixel + 3] = Math.round(a / count);
    }
  }
}

export function coverStrip(wide: Buffer, square: Buffer) {
  const sheet = new PNG({ width: 1080, height: 320 });
  sheet.data.fill(0);
  paintThumbnail(sheet, PNG.sync.read(wide), 0, 0, 752, 320);
  paintThumbnail(sheet, PNG.sync.read(square), 760, 0, 320, 320);
  return PNG.sync.write(sheet);
}

// Small original 5×7 digits keep frame labels stable without system fonts.
const glyph: Record<string, readonly number[]> = {
  "#": [10, 10, 31, 10, 31, 10, 10],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  Δ: [4, 4, 10, 10, 17, 17, 31],
  " ": [0, 0, 0, 0, 0, 0, 0],
  0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 1, 14],
};
function label(
  sheet: PNG,
  x: number,
  y: number,
  frame: number,
  warning: boolean,
  scale: number,
  ordinal = false,
  prefix?: string,
) {
  const color = ordinal ? 0x92e5ceff : warning ? 0xffab62ff : 0xdcdedfff;
  for (const character of ordinal
    ? String(frame).padStart(2, "0")
    : (prefix ? prefix + " " : "") + "#" + String(frame).padStart(4, "0")) {
    const rows = glyph[character]!;
    for (const [j, bits] of rows.entries())
      for (let i = 0; i < 5; i++)
        if ((bits & (1 << (4 - i))) !== 0)
          for (let a = 0; a < scale; a++)
            for (let b = 0; b < scale; b++)
              sheet.data.writeUInt32BE(
                color,
                ((y + j * scale + a) * sheet.width + x + i * scale + b) * 4,
              );
    x += (character === "#" ? 7 : 6) * scale;
  }
}

export function contactSheet(
  width: number,
  height: number,
  frames: readonly number[],
  maxSide = frames.length === 1 ? 720 : 390,
) {
  // Bound the raster even for 48 samples or a very tall project. Keep full
  // PNGs beside the report for details that cannot be judged in a thumbnail.
  const aspect = width / height;
  const longer = Math.min(
    maxSide,
    Math.floor(Math.sqrt(3_400_000 / frames.length) * 1.25),
  );
  const w = Math.max(1, Math.round(longer * Math.min(1, aspect)));
  const h = Math.max(1, Math.round(longer / Math.max(1, aspect)));
  const gap = 10,
    footer = 30;
  const size = frames.some((n) => n >= 1000000) ? 1 : 2;
  const cell = Math.max(118, w);
  const columns = Math.min(
    8,
    frames.length,
    Math.ceil(Math.sqrt((frames.length * 1.5 * (h + footer)) / cell)),
  );
  const sheet = new PNG({
    width: gap + columns * (cell + gap),
    height: gap + Math.ceil(frames.length / columns) * (h + footer + gap),
  });
  sheet.data.fill(Buffer.from([19, 21, 26, 255]));
  return {
    add(frame: number, source: PNG, warning: boolean) {
      const index = frames.indexOf(frame);
      if (index < 0) throw new Error("Unknown sheet frame");
      const x = gap + (index % columns) * (cell + gap),
        y = gap + Math.floor(index / columns) * (h + footer + gap);
      paintThumbnail(sheet, source, x + Math.floor((cell - w) / 2), y, w, h);
      label(sheet, x, y + h + 8, frame, warning, size);
    },
    mark(frame: number) {
      const index = frames.indexOf(frame);
      if (index < 0) throw new Error("Unknown sheet frame");
      label(
        sheet,
        gap + (index % columns) * (cell + gap),
        gap + Math.floor(index / columns) * (h + footer + gap) + h + 8,
        frame,
        true,
        size,
      );
    },
    png: () => PNG.sync.write(sheet),
  };
}

/** Rows share a height, preserving mixed image proportions without cropping.
 * A comparison keeps the alternatives for one output together, in order. */
export function proofSheet(
  items: readonly { width: number; height: number }[],
  groupSize?: number,
) {
  if (!items.length || items.length > 24)
    throw new RangeError("Use 1–24 proof images");
  if (
    groupSize !== undefined &&
    (!Number.isInteger(groupSize) ||
      groupSize < 1 ||
      items.length % groupSize !== 0)
  )
    throw new RangeError("Invalid proof group size");
  const aspects = items.map(({ width, height }) =>
    Math.max(0.5, Math.min(2.35, width / height)),
  );
  const total = aspects.reduce((a, b) => a + b);
  const target = Math.sqrt(total * 1.55);
  const rows: { start: number; aspects: number[]; sum: number }[] = [];
  const group = groupSize ?? items.length;
  for (let start = 0; start < items.length; start += group) {
    const chunk = aspects.slice(start, start + group);
    const sum = chunk.reduce((a, b) => a + b);
    const count = Math.min(
      group,
      Math.max(Math.ceil(group / 6), Math.round(sum / target)),
    );
    for (let j = 0; j < count; j++) {
      const a = Math.round((j * group) / count),
        b = Math.round(((j + 1) * group) / count);
      const part = chunk.slice(a, b);
      rows.push({
        start: start + a,
        aspects: part,
        sum: part.reduce((p, q) => p + q),
      });
    }
  }
  const gap = 10,
    footer = 26;
  const ratio = rows.reduce((n, row) => n + 1 / row.sum, 0);
  const width = Math.floor(
    Math.min(
      1360,
      items.length === 1 ? 720 : 1120 + items.length * 8,
      Math.sqrt(2700000 / ratio),
    ),
  );
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  let y = gap;
  for (const row of rows) {
    const height = Math.max(
      1,
      Math.floor((width - gap * (row.aspects.length + 1)) / row.sum),
    );
    let x = gap;
    for (const [k, aspect] of row.aspects.entries()) {
      const w = Math.max(1, Math.round(height * aspect));
      boxes[row.start + k] = { x, y, width: w, height };
      x += w + gap;
    }
    y += height + footer + gap;
  }
  const sheet = new PNG({ width, height: y });
  sheet.data.fill(Buffer.from([19, 21, 26, 255]));
  return {
    add(index: number, image: PNG) {
      const box = boxes[index];
      if (!box) throw new RangeError("Unknown proof index");
      const scale = Math.min(
        box.width / image.width,
        box.height / image.height,
      );
      const w = Math.max(1, Math.round(image.width * scale)),
        h = Math.max(1, Math.round(image.height * scale));
      paintThumbnail(
        sheet,
        image,
        box.x + Math.floor((box.width - w) / 2),
        box.y + Math.floor((box.height - h) / 2),
        w,
        h,
      );
      label(sheet, box.x, box.y + box.height + 7, index + 1, false, 2, true);
    },
    bytes: () => PNG.sync.write(sheet),
  };
}

/** Horizontal triptychs keep the reference, revision and difference aligned. */
export function comparisonSheet(
  width: number,
  height: number,
  frames: readonly number[],
) {
  if (!frames.length || frames.length > 8)
    throw new RangeError("A comparison sheet accepts 1–8 rows");
  const scale = Math.min(
    420 / width,
    Math.min(360, Math.floor(1740 / frames.length)) / height,
  );
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  const gap = 8,
    footer = 29,
    cell = Math.max(w, 140);
  const size = frames.some((n) => n >= 1000000) ? 1 : 2;
  const sheet = new PNG({
    width: 3 * (cell + gap) + gap,
    height: frames.length * (h + gap + footer) + gap,
  });
  sheet.data.fill(Buffer.from([19, 21, 26, 255]));
  return {
    add(
      frame: number,
      a: PNG,
      b: PNG,
      delta: PNG,
      unexpected: boolean,
      bounds?: ChangeBounds,
    ) {
      const row = frames.indexOf(frame);
      if (row < 0) throw new Error("Unknown comparison frame");
      const y = gap + row * (h + gap + footer);
      for (const [i, source] of [a, b, delta].entries()) {
        const left = gap + i * (cell + gap),
          x = left + Math.floor((cell - w) / 2);
        paintThumbnail(sheet, source, x, y, w, h);
        label(
          sheet,
          left,
          y + h + 6,
          frame,
          unexpected,
          size,
          false,
          ["A", "B", "Δ"][i],
        );
        if (i !== 2 || !bounds) continue;
        // Preserve the location of single-pixel changes at thumbnail scale.
        const x0 = Math.max(0, Math.floor((bounds.x * w) / width) - 3),
          x1 = Math.min(
            w - 1,
            Math.ceil(((bounds.x + bounds.width) * w) / width) + 2,
          );
        const y0 = Math.max(0, Math.floor((bounds.y * h) / height) - 3),
          y1 = Math.min(
            h - 1,
            Math.ceil(((bounds.y + bounds.height) * h) / height) + 2,
          );
        const pixel = (u: number, v: number) =>
          sheet.data.writeUInt32BE(
            0x6af1dbff,
            ((v + y) * sheet.width + u + x) * 4,
          );
        for (let u = x0; u <= x1; u++) {
          pixel(u, y0);
          pixel(u, y1);
        }
        for (let v = y0; v <= y1; v++) {
          pixel(x0, v);
          pixel(x1, v);
        }
      }
    },
    png: () => PNG.sync.write(sheet),
  };
}
