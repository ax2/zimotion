import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { cpus, platform, release, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { encodeMp4 } from "../dist/packages/browser/src/encoder.js";
import { browserOptions, loadDemo } from "./fixtures.mjs";

const { project, resources } = await loadDemo("mixed");
const [size = "640x360", count = "1", ...flags] = process.argv.slice(2);
const match = /^(\d+)x(\d+)$/u.exec(size);
const workers = Number(count);
if (
  !match ||
  !/^\d+$/u.test(count) ||
  !Number.isSafeInteger(workers) ||
  workers < 1 ||
  workers > project.durationFrames ||
  flags.some((flag) => flag !== "--encode")
) {
  throw new Error(
    `Usage: pnpm bench:m0 [WIDTHxHEIGHT] [WORKERS: 1–${project.durationFrames}] [--encode]`,
  );
}
project.width = Number(match[1]);
project.height = Number(match[2]);

const launchStarted = performance.now();
const options = browserOptions();
const launched = await Promise.allSettled(
  Array.from({ length: workers }, () =>
    createBrowserRenderer(project, resources, options),
  ),
);
const renderers = launched.flatMap((result) =>
  result.status === "fulfilled" ? [result.value] : [],
);
const launchMs = performance.now() - launchStarted;
try {
  const failedLaunch = launched.find((result) => result.status === "rejected");
  if (failedLaunch) throw failedLaunch.reason;

  const times = [];
  const frameDigests = [];
  const images = flags.includes("--encode") ? [] : undefined;
  let pngBytes = 0;
  const captureStarted = performance.now();
  const captures = await Promise.allSettled(
    renderers.map(async (renderer, index) => {
      const start = Math.floor((index * project.durationFrames) / workers);
      const end = Math.floor(((index + 1) * project.durationFrames) / workers);
      for (let frame = start; frame < end; frame++) {
        const started = performance.now();
        const image = await renderer.capture(frame);
        times.push(performance.now() - started);
        frameDigests[frame] = createHash("sha256").update(image).digest();
        pngBytes += image.length;
        if (images) images[frame] = image;
      }
    }),
  );
  const elapsedCaptureMs = performance.now() - captureStarted;
  const failedCapture = captures.find((result) => result.status === "rejected");
  if (failedCapture) throw failedCapture.reason;

  let encoding;
  if (images) {
    const directory = await mkdtemp(join(tmpdir(), "zimotion-bench-"));
    try {
      const writeStarted = performance.now();
      for (const [frame, image] of images.entries()) {
        await writeFile(
          join(directory, `${String(frame).padStart(6, "0")}.png`),
          image,
        );
      }
      const writePngMs = performance.now() - writeStarted;
      const encodeStarted = performance.now();
      await encodeMp4(
        project,
        directory,
        join(directory, "benchmark.mp4"),
        process.env.ZIMOTION_FFMPEG,
      );
      encoding = {
        writePngMs,
        encodeAndVerifyMs: performance.now() - encodeStarted,
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  const sum = times.reduce((total, elapsed) => total + elapsed, 0);
  const sorted = [...times].sort((left, right) => left - right);
  const percentile = (fraction) =>
    sorted[Math.ceil(times.length * fraction) - 1];
  console.log(
    JSON.stringify(
      {
        platform: platform(),
        osRelease: release(),
        cpu: cpus()[0]?.model,
        logicalCpus: cpus().length,
        systemMemoryBytes: totalmem(),
        node: process.version,
        chromium: renderers[0].chromiumVersion,
        resolution: [project.width, project.height],
        projectFps: project.fps,
        workers,
        scene: "mixed / Canvas 2D and DOM+Canvas",
        cache: "none",
        frames: times.length,
        launchMs,
        elapsedCaptureMs,
        meanFrameMs: sum / times.length,
        p50FrameMs: percentile(0.5),
        p95FrameMs: percentile(0.95),
        p99FrameMs: percentile(0.99),
        capturedFramesPerSecond: (1000 * times.length) / elapsedCaptureMs,
        pngBytes,
        pngSequenceSha256: createHash("sha256")
          .update(Buffer.concat(frameDigests))
          .digest("hex"),
        nodePeakRssBytes: process.resourceUsage().maxRSS * 1024,
        encoding,
      },
      null,
      2,
    ),
  );
} finally {
  const closed = await Promise.allSettled(
    renderers.map((renderer) => renderer.close()),
  );
  const failedClose = closed.find((result) => result.status === "rejected");
  if (failedClose) throw failedClose.reason;
}
