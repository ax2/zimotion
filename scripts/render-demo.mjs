import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { encodeMp4 } from "../dist/packages/browser/src/encoder.js";
import { browserOptions, loadDemo } from "./fixtures.mjs";

const [name = "mixed", mode] = process.argv.slice(2);
if (mode !== undefined && mode !== "--frames-only") {
  throw new Error("Usage: pnpm demo <typescript|html|mixed> [--frames-only]");
}
const { project, resources } = await loadDemo(name);
const output = resolve("output", name);
const frames = join(output, "frames");
await mkdir(frames, { recursive: true });
const renderer = await createBrowserRenderer(
  project,
  resources,
  browserOptions(),
);
try {
  for (let frame = 0; frame < project.durationFrames; frame++) {
    const image = await renderer.capture(frame);
    await writeFile(
      join(frames, `${String(frame).padStart(6, "0")}.png`),
      image,
    );
  }
  console.log(
    `Wrote ${project.durationFrames} frames to ${frames} (Chromium ${renderer.chromiumVersion})`,
  );
} finally {
  await renderer.close();
}
if (mode !== "--frames-only") {
  const stream = await encodeMp4(
    project,
    frames,
    join(output, `${name}.mp4`),
    process.env.ZIMOTION_FFMPEG,
  );
  console.log(JSON.stringify(stream, null, 2));
}
