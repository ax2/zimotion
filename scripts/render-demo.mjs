import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { encodeMp4 } from "../dist/packages/browser/src/encoder.js";
import {
  createCheckpointId,
  openFrameCheckpoints,
} from "./frame-checkpoints.mjs";
import { browserOptions, loadDemo } from "./fixtures.mjs";

const [name = "mixed", ...flags] = process.argv.slice(2);
if (flags.some((flag) => flag !== "--frames-only" && flag !== "--resume")) {
  throw new Error(
    "Usage: pnpm demo <typescript|html|mixed> [--frames-only] [--resume]",
  );
}
const { project, resources } = await loadDemo(name);
const output = resolve("output", name);
const resume = flags.includes("--resume");
await mkdir(output, { recursive: true });
const run = resume ? await mkdtemp(join(output, "resumed-")) : output;
const frames = join(run, "frames");
await mkdir(frames, { recursive: true });
const options = browserOptions();
const renderer = await createBrowserRenderer(project, resources, options);
try {
  let checkpoints;
  if (resume) {
    const id = await createCheckpointId(project, resources, {
      chromiumVersion: renderer.chromiumVersion,
      executablePath: options.executablePath,
      epoch: process.env.ZIMOTION_CACHE_EPOCH,
    });
    checkpoints = await openFrameCheckpoints(join(output, "checkpoints"), id);
  }
  let restored = 0;
  for (let frame = 0; frame < project.durationFrames; frame++) {
    let image = await checkpoints?.load(frame);
    if (image) {
      restored++;
    } else {
      image = await renderer.capture(frame);
      await checkpoints?.save(frame, image);
    }
    await writeFile(
      join(frames, `${String(frame).padStart(6, "0")}.png`),
      image,
    );
  }
  console.log(
    `Wrote ${project.durationFrames} frames to ${frames} (Chromium ${renderer.chromiumVersion})`,
  );
  if (resume)
    console.log(
      `Captured ${project.durationFrames - restored}; restored ${restored}`,
    );
} finally {
  await renderer.close();
}
if (!flags.includes("--frames-only")) {
  const stream = await encodeMp4(
    project,
    frames,
    join(run, `${name}.mp4`),
    process.env.ZIMOTION_FFMPEG,
  );
  if (resume) console.log(`Video: ${join(run, `${name}.mp4`)}`);
  console.log(JSON.stringify(stream, null, 2));
}
