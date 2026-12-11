import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import {
  resolve,
  dirname,
  basename,
  relative,
  isAbsolute,
  sep,
  join,
} from "node:path";
import { renderSnapshot } from "../dist/packages/application/src/render.js";
import {
  createCheckpointId,
  openFrameCheckpoints,
} from "./frame-checkpoints.mjs";
import { browserOptions, loadDemo } from "./fixtures.mjs";

const args = process.argv.slice(2);
const directoryMode = args[0] === "--project";
if (
  directoryMode &&
  (args.length < 3 || args.slice(1, 3).some((value) => value.startsWith("--")))
)
  throw new Error(
    "Usage: pnpm render:project <project-directory> <output-directory> [--frames-only] [--resume]",
  );
const name = directoryMode ? "render" : (args[0] ?? "mixed");
const flags = args.slice(directoryMode ? 3 : 1);
if (flags.some((flag) => flag !== "--frames-only" && flag !== "--resume")) {
  throw new Error(
    "Usage: pnpm demo <typescript|html|mixed> [--frames-only] [--resume]",
  );
}
const { project, resources } = directoryMode
  ? (await import("../dist/packages/application/src/project.js")).openProject(
      args[1],
    )
  : await loadDemo(name);
const output = directoryMode ? resolve(args[2]) : resolve("output", name);
if (directoryMode) {
  // Resolve the existing prefix before creating any output directories.
  let prefix = output;
  let suffix = "";
  while (true) {
    try {
      prefix = await realpath(prefix);
      break;
    } catch (error) {
      if (error.code !== "ENOENT" || dirname(prefix) === prefix) throw error;
      suffix = join(basename(prefix), suffix);
      prefix = dirname(prefix);
    }
  }
  const local = relative(await realpath(args[1]), join(prefix, suffix));
  if (!isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep))
    throw new Error("Choose an output directory outside the source project");
}
const resume = flags.includes("--resume");
await mkdir(output, { recursive: true });
const run = directoryMode
  ? await mkdtemp(join(output, "render-"))
  : resume
    ? await mkdtemp(join(output, "resumed-"))
    : output;
const frames = join(run, "frames");
const options = browserOptions();
const video = flags.includes("--frames-only")
  ? undefined
  : join(run, name + ".mp4");
const checkpoints = async (chromiumVersion) => {
  const id = await createCheckpointId(project, resources, {
    chromiumVersion,
    executablePath: options.executablePath,
    epoch: process.env.ZIMOTION_CACHE_EPOCH,
  });
  return openFrameCheckpoints(join(output, "checkpoints"), id);
};
const result = await renderSnapshot(
  { project, resources },
  {
    frames,
    video,
    browser: options,
    ffmpeg: process.env.ZIMOTION_FFMPEG,
    checkpoints: resume ? checkpoints : undefined,
  },
);
console.log(
  `Wrote ${project.durationFrames} frames to ${frames} (Chromium ${result.chromium})`,
);
if (resume)
  console.log(
    `Captured ${project.durationFrames - result.restored}; restored ${result.restored}`,
  );
if (result.stream) {
  if (resume || directoryMode) console.log("Video: " + video);
  console.log(JSON.stringify(result.stream, null, 2));
}
