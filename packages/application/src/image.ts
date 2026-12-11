import { extname, resolve } from "node:path";
import { createBrowserRenderer } from "../../browser/src/renderer.js";
import { createFrameClock } from "../../core/src/clock.js";
import type { ProjectSnapshot } from "./project.js";
import { publishFile } from "./files.js";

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
  await publishFile(path, png);
  return {
    path,
    frame,
    width: project.width,
    height: project.height,
    bytes: png.length,
  };
}
