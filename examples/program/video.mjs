import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";
import {
  inspectVideo,
  importVideo,
  initProject,
  readProgramSource,
  reviseProgram,
  produceProject,
  checkVisualQuality,
} from "../../dist/packages/application/src/v1.js";
import { browserOptions } from "../../scripts/fixtures.mjs";

const [input, directory, ...extra] = process.argv.slice(2);
if (!input || !directory || extra.length)
  throw new Error(
    "Pass a completed surfaces acceptance run and a new output directory",
  );
const source = resolve(input),
  root = resolve(directory);
const docs = (
  await readFile(
    new URL("../../docs/design/20-VIDEO.md", import.meta.url),
    "utf8",
  )
).replaceAll("\r\n", "\n");
function snippet(language) {
  const body = docs
    .split("\x60\x60\x60" + language + "\n")[1]
    ?.split("\x60\x60\x60")[0];
  assert.ok(body);
  return body;
}
async function within(name, start) {
  const names = (await readdir(name, { withFileTypes: true })).filter(
    (entry) => entry.isDirectory() && entry.name.startsWith(start),
  );
  assert.equal(names.length, 1);
  return join(name, names[0].name);
}
const renders = [];
for (const name of await readdir(source)) {
  if (!name.startsWith("production-")) continue;
  const project = join(source, name);
  if ((await readdir(project)).includes("portrait"))
    renders.push(await within(join(project, "portrait"), "job-"));
}
assert.equal(renders.length, 1, "Use an acceptance run with one rendered film");
const movie = join(await within(renders[0], "attempt-"), "result/render.mp4");
const ffmpeg = process.env.ZIMOTION_FFMPEG;
const browser = browserOptions();
await mkdir(root);
const inspect = await inspectVideo(movie, join(root, "overview.png"), {
  ffmpeg,
});
assert.equal(inspect.sourceFrames, 36);
assert.equal(inspect.samples.length, 9);
const details = await inspectVideo(movie, join(root, "detail.png"), {
  ffmpeg,
  inputSha256: inspect.inputSha256,
  frames: [4, 15, 27],
});
assert.deepEqual(
  details.samples.map((sample) => sample.frame),
  [4, 15, 27],
);
const base = join(root, "base.zim"),
  cut = join(root, "cut.zim"),
  program = join(root, "program.zim"),
  page = join(root, "html.zim");
await initProject(base, "program");
const { baseSha256 } = await readProgramSource(base);
const selected = await importVideo(base, movie, cut, {
  id: "shot",
  source: "ZiMotion program acceptance run",
  license: "MIT",
  baseSha256,
  start: 4,
  end: 28,
  width: 720,
  audio: true,
  inputSha256: inspect.inputSha256,
  ffmpeg,
});
assert.equal(selected.frames, 24);
assert.equal(selected.projectFrames, 24);
assert.equal(selected.audio.samples, 38400);
assert.equal(selected.audio.frames, 24);
const json = async (path) => JSON.parse(await readFile(path));
const index = await json(join(cut, selected.asset.path));
const { baseSha256: reviewed } = await readProgramSource(cut);
const project = await json(join(cut, "zimotion.json"));
project.durationFrames = 24;
project.shots[0].endFrame = 24;
project.scenes[0].durationFrames = 24;
project.audio = [JSON.parse(snippet("json"))];
project.outputs = [
  { id: "wide", kind: "image", width: 940, height: 400, frame: 11 },
  {
    id: "portrait",
    kind: "video",
    width: index.width,
    height: index.height,
    frame: 11,
  },
];
const config = () => ({
  path: "zimotion.json",
  text: JSON.stringify(project, null, 2) + "\n",
});
await reviseProgram(
  cut,
  {
    schemaVersion: 1,
    baseSha256: reviewed,
    files: [config(), { path: "scenes/main.ts", text: snippet("ts") }],
  },
  program,
);
const proof = await produceProject(program, root, {
  browser,
  render: true,
  wait: true,
  workers: 2,
});
const job = proof.outputs[1].job;
assert.equal(job.output.stream.nb_read_frames, 24);
assert.equal(job.output.stream.audio.samples, 38400);
const still = (path) =>
  readFile(path).then((bytes) => PNG.sync.read(bytes).data);
for (const [i, entry] of index.frames.entries()) {
  const a = await still(join(cut, entry.path));
  const b = await still(
    join(job.output.frames, String(i).padStart(6, "0") + ".png"),
  );
  assert.ok(a.equals(b), "Different decoded pixels for frame " + i);
}
assert.ok(
  (await readFile(proof.outputs[1].path)).equals(
    await readFile(join(job.output.frames, "000011.png")),
  ),
);
project.scenes[0].kind = "html";
project.scenes[0].entry = "scenes/main.html";
await reviseProgram(
  cut,
  {
    schemaVersion: 1,
    baseSha256: reviewed,
    files: [config(), { path: "scenes/main.html", text: snippet("html") }],
  },
  page,
);
const quality = await checkVisualQuality(
  page,
  join(root, "qa"),
  [0, 2, 3, 4, 5, 6, 17, 23],
  browser,
  { variant: "portrait", verifySeek: true },
);
assert.ok(quality.seek.matched);
const report = {
  inputSha256: inspect.inputSha256,
  thumbnail: inspect.sheet,
  sourceFrames: selected.sourceFrames,
  projectFrames: selected.projectFrames,
  uniqueImages: selected.uniqueImages,
  audio: selected.audio,
  exactFrames: index.frames.length,
  program,
  html: page,
  proof: proof.report,
  video: job.output.video,
  poster: proof.outputs[0].path,
  seek: quality.seek,
  quality: quality.report,
};
await writeFile(
  join(root, "verified.json"),
  JSON.stringify(report, null, 2) + "\n",
  { flag: "wx" },
);
console.log(JSON.stringify(report));
