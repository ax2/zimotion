import {
  constants,
  copyFile,
  mkdir,
  mkdtemp,
  writeFile,
  link,
  rm,
} from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { createBrowserRenderer } from "../../browser/src/renderer.js";
import { createFrameClock } from "../../core/src/clock.js";
import type { ProjectSnapshot } from "./project.js";

export function validateImage(png: Buffer, width: number, height: number) {
  if (
    png.length < 24 ||
    png.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    png.readUInt32BE(16) !== width ||
    png.readUInt32BE(20) !== height
  )
    throw new Error("Captured PNG dimensions do not match the project");
}

export async function renderImage(
  snapshot: ProjectSnapshot,
  destination: string,
  frame = 0,
  options: { readonly executablePath?: string } = {},
) {
  const { project, resources } = snapshot;
  const path = resolve(destination);
  if (extname(path).toLowerCase() !== ".png")
    throw new Error("Choose a .png image filename");
  createFrameClock(project.fps, project.durationFrames).seek(frame);
  const renderer = await createBrowserRenderer(project, resources, options);
  let png: Buffer;
  try {
    png = await renderer.capture(frame);
  } finally {
    await renderer.close();
  }
  validateImage(png, project.width, project.height);
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".zimotion-image-"));
  try {
    const file = join(staging, "image.png");
    await writeFile(file, png);
    // Publish complete bytes in one operation and preserve any existing file.
    try {
      await link(file, path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        !code ||
        !["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV"].includes(code)
      )
        throw error;
      await copyFile(file, path, constants.COPYFILE_EXCL);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return {
    path,
    frame,
    width: project.width,
    height: project.height,
    bytes: png.length,
  };
}
