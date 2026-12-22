import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PNG } from "pngjs";

// Read only numbered, local, non-interlaced preview or render frames.
export async function readReviewFrame(
  folder: string,
  frame: number,
  width: number,
  height: number,
  invalid: (message: string) => never,
) {
  const filename = String(frame).padStart(6, "0") + ".png";
  const path = join(folder, filename);
  if (!(await lstat(folder)).isDirectory())
    invalid("Expected a regular frames directory");
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.size > 32 * 1024 * 1024 ||
    info.size < 33 ||
    width * height > 12_000_000
  )
    invalid("Expected a plain PNG up to 32 MiB and 12 megapixels");
  const bytes = await readFile(path);
  if (
    bytes.length !== info.size ||
    bytes.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
    bytes.readUInt32BE(16) !== width ||
    bytes.readUInt32BE(20) !== height ||
    bytes[24] !== 8 ||
    bytes[28] !== 0
  )
    invalid("Frame file or dimensions changed");
  const image = PNG.sync.read(bytes);
  if (image.width !== width || image.height !== height)
    invalid("Frame dimensions changed");
  return { image, bytes };
}

export function flattenOnBlack(image: PNG) {
  // paintThumbnail consumes opaque RGB. Flatten on black before resampling so
  // invisible RGB in transparent source pixels never reaches the reviewer.
  for (let at = 0; at < image.data.length; at += 4) {
    const alpha = image.data[at + 3]!;
    if (alpha === 255) continue;
    for (let k = 0; k < 3; k++)
      image.data[at + k] = Math.round((image.data[at + k]! * alpha) / 255);
    image.data[at + 3] = 255;
  }
  return image;
}
