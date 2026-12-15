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
) {
  const color = warning ? 0xffab62ff : 0xdcdedfff;
  for (const character of "#" + String(frame).padStart(4, "0")) {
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
) {
  // Bound the raster even for 48 samples or a very tall project. Keep full
  // PNGs beside the report for details that cannot be judged in a thumbnail.
  const aspect = width / height;
  const longer = Math.min(
    frames.length === 1 ? 720 : 390,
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
    png: () => PNG.sync.write(sheet),
  };
}
