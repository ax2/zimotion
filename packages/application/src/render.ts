import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createBrowserRenderer } from "../../browser/src/renderer.js";
import { encodeMp4 } from "../../browser/src/encoder.js";
import {
  videoEncoding,
  type VideoEncoding,
} from "../../browser/src/video-encoding.js";
import type { ProjectSnapshot } from "./project.js";

export interface FrameCheckpoints {
  load(frame: number): Promise<Buffer | undefined>;
  save(frame: number, image: Buffer): Promise<void>;
}

interface RenderOptions extends VideoEncoding {
  frames: string;
  video?: string;
  ffmpeg?: string;
  browser: { readonly executablePath?: string };
  checkpoints?: (chromium: string) => Promise<FrameCheckpoints>;
  workers?: number;
  signal?: AbortSignal;
  onFrame?: (restored: boolean, frame: number, png: Buffer) => void;
  onRetry?: () => void;
  onEncoding?: () => void;
}

export function checkWorkers(n: number) {
  if (n !== 1 && n !== 2) throw new RangeError("Expected 1 or 2 workers");
  return n;
}

export async function renderSnapshot(
  { project, resources }: ProjectSnapshot,
  options: RenderOptions,
  createWorker = createBrowserRenderer,
) {
  const count = Math.min(
    checkWorkers(options.workers ?? 1),
    project.durationFrames,
  );
  options.signal?.throwIfAborted();
  const { crf } = videoEncoding(options.crf, !!options.video);
  await mkdir(options.frames, { recursive: true });
  let next = 0;
  let restored = 0;
  let chromium = "";
  let checkpoints: Promise<FrameCheckpoints> | undefined;
  let failure: { error: unknown } | undefined;

  async function runWorker() {
    const open = () => createWorker(project, resources, options.browser);
    let worker: Awaited<ReturnType<typeof open>> | undefined;
    try {
      worker = await open();
      chromium ||= worker.chromiumVersion;
      if (chromium !== worker.chromiumVersion)
        throw new Error("Worker Chromium versions differ");
      checkpoints ??= options.checkpoints?.(chromium);
      const store = await checkpoints;
      while (!failure && next < project.durationFrames) {
        options.signal?.throwIfAborted();
        const frame = next++;
        let png = await store?.load(frame);
        const hit = png !== undefined;
        if (!png) {
          try {
            png = await worker.capture(frame);
          } catch (error) {
            if (worker.isConnected() || failure) throw error;
            options.signal?.throwIfAborted();
            const disconnected = worker;
            worker = undefined;
            await disconnected.close();
            options.onRetry?.();
            worker = await open();
            if (chromium !== worker.chromiumVersion)
              throw new Error("Worker Chromium versions differ");
            png = await worker.capture(frame);
          }
          await store?.save(frame, png);
        }
        await writeFile(
          join(options.frames, String(frame).padStart(6, "0") + ".png"),
          png,
        );
        if (hit) restored++;
        options.onFrame?.(hit, frame, png);
      }
    } catch (error) {
      failure ??= { error };
    } finally {
      await worker?.close();
    }
  }

  const results = await Promise.allSettled(
    Array.from({ length: count }, runWorker),
  );
  if (failure) throw failure.error;
  for (const result of results)
    if (result.status === "rejected") throw result.reason;
  options.signal?.throwIfAborted();
  if (options.video) options.onEncoding?.();
  const stream = options.video
    ? await encodeMp4(
        project,
        options.frames,
        options.video,
        options.ffmpeg,
        options.signal,
        resources,
        crf,
      )
    : undefined;
  return { chromium, restored, stream };
}
