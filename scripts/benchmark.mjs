import { cpus, platform, release, totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions, loadDemo } from "./fixtures.mjs";

const { project, resources } = await loadDemo("mixed");
const size = process.argv[2] ?? "640x360";
const match = /^(\d+)x(\d+)$/u.exec(size);
if (!match) throw new Error("Usage: pnpm bench:m0 [WIDTHxHEIGHT]");
project.width = Number(match[1]);
project.height = Number(match[2]);

const launchStarted = performance.now();
const renderer = await createBrowserRenderer(
  project,
  resources,
  browserOptions(),
);
const launchMs = performance.now() - launchStarted;
try {
  const times = [];
  let pngBytes = 0;
  for (let frame = 0; frame < project.durationFrames; frame++) {
    const started = performance.now();
    pngBytes += (await renderer.capture(frame)).length;
    times.push(performance.now() - started);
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
        chromium: renderer.chromiumVersion,
        resolution: [project.width, project.height],
        projectFps: project.fps,
        workers: 1,
        scene: "mixed / Canvas 2D and DOM+Canvas",
        cache: "none",
        frames: times.length,
        launchMs,
        elapsedCaptureMs: sum,
        meanFrameMs: sum / times.length,
        p50FrameMs: percentile(0.5),
        p95FrameMs: percentile(0.95),
        p99FrameMs: percentile(0.99),
        capturedFramesPerSecond: (1000 * times.length) / sum,
        pngBytes,
      },
      null,
      2,
    ),
  );
} finally {
  await renderer.close();
}
