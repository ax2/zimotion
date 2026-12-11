import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createBrowserRenderer } from "../../browser/src/renderer.js";
import { encodeMp4 } from "../../browser/src/encoder.js";
import type { ProjectSnapshot } from "./project.js";

interface FrameCheckpoints {
  load(frame: number): Promise<Buffer | undefined>;
  save(frame: number, image: Buffer): Promise<void>;
}
interface RenderOptions {
  frames: string;
  video?: string;
  ffmpeg?: string;
  browser: { readonly executablePath?: string };
  checkpoints?: (chromium: string) => Promise<FrameCheckpoints>;
}

export async function renderSnapshot(
  { project, resources }: ProjectSnapshot,
  options: RenderOptions,
) {
  await mkdir(options.frames, { recursive: true });
  const renderer = await createBrowserRenderer(
    project,
    resources,
    options.browser,
  );
  const chromium = renderer.chromiumVersion;
  let restored = 0;
  try {
    const store = await options.checkpoints?.(chromium);
    for (let frame = 0; frame < project.durationFrames; frame++) {
      let png = await store?.load(frame);
      if (png) restored++;
      else {
        png = await renderer.capture(frame);
        await store?.save(frame, png);
      }
      await writeFile(
        join(options.frames, String(frame).padStart(6, "0") + ".png"),
        png,
      );
    }
  } finally {
    await renderer.close();
  }
  const stream = options.video
    ? await encodeMp4(project, options.frames, options.video, options.ffmpeg)
    : undefined;
  return { chromium, restored, stream };
}
