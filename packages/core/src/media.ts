import { isProjectFilePath, resourceUrl } from "./assets.js";
import { place, type Rect } from "./layout.js";

function source(path: string) {
  if (!isProjectFilePath(path))
    throw new TypeError("Use a declared project-relative asset path");
  return resourceUrl(path);
}

export async function loadImage(path: string) {
  const url = source(path);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    throw new Error("Cannot decode the declared image " + path, {
      cause: error,
    });
  }
  return image;
}

export async function loadFont(
  path: string,
  family: string,
  descriptors?: FontFaceDescriptors,
) {
  if (!family.trim()) throw new TypeError("Choose a font family");
  const font = new FontFace(
    family,
    "url(" + JSON.stringify(source(path)) + ")",
    descriptors,
  );
  try {
    await font.load();
    document.fonts.add(font);
  } catch (error) {
    throw new Error("Cannot load the declared font " + path, { cause: error });
  }
  return font;
}

export interface PaintImageOptions {
  readonly mode?: "contain" | "cover";
  readonly alignX?: number;
  readonly alignY?: number;
}

export function paintImage(
  canvas: CanvasRenderingContext2D,
  image: HTMLImageElement,
  box: Rect,
  { mode = "cover", alignX = 0.5, alignY = 0.5 }: PaintImageOptions = {},
) {
  const target = place(
    image.naturalWidth,
    image.naturalHeight,
    box,
    mode,
    alignX,
    alignY,
  );
  const window = new Path2D();
  window.rect(box.x, box.y, box.width, box.height);
  canvas.save();
  try {
    canvas.clip(window);
    canvas.drawImage(image, target.x, target.y, target.width, target.height);
  } finally {
    canvas.restore();
  }
  return target;
}
