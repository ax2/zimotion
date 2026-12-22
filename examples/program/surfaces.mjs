import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  initProject,
  openProject,
  renderImage,
  readProgramSource,
  reviseProgram,
  produceProject,
  checkVisualQuality,
} from "../../dist/packages/application/src/v1.js";
import { browserOptions } from "../../scripts/fixtures.mjs";

const [directory, flag, ...extra] = process.argv.slice(2);
if (!directory || (flag !== undefined && flag !== "--render") || extra.length)
  throw new Error("Pass a new acceptance directory and optional --render");
const render = flag === "--render",
  browser = browserOptions();
const root = resolve(directory);
await mkdir(dirname(root), { recursive: true });
await mkdir(root);
const base = join(root, "base.zim"),
  dst = join(root, "source.zim");
await initProject(base, "program");
const { project, baseSha256 } = await readProgramSource(base);
const guide = await readFile(
  new URL("../../docs/design/16-VISUAL-TOOLS.md", import.meta.url),
  "utf8",
);
// Section order and translated headings should not affect which code runs.
function snippet(id) {
  const parts = guide
    .replaceAll("\r\n", "\n")
    .split("<!-- zimotion-example: " + id + " -->");
  assert.equal(parts.length, 2, "Expected one guide example named " + id);
  const text = parts[1].match(
    /^\n+\x60{3}ts\n([\s\S]*?)\n\x60{3}(?:\n|$)/u,
  )?.[1];
  assert.ok(text, "Missing TypeScript fence for " + id);
  return text + "\n";
}
const body = snippet("scene");
const original = join(root, "guide.zim");
await reviseProgram(
  base,
  {
    schemaVersion: 1,
    baseSha256,
    files: [{ path: "scenes/main.ts", text: body }],
  },
  original,
);
const guideImage = await renderImage(
  openProject(original),
  join(root, "guide.png"),
  24,
  browser,
);
// Compile the helpers together, then inspect the placement decision in the
// actual browser. The program starter uses a landscape canvas.
const helpers = join(root, "helpers.zim");
const testHelpers =
  ["folds", "title", "highlights"].map(snippet).join("\n") +
  `
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { onDispose } from "/@zimotion/v1/scene.js";
import { createStage, fitStageCamera } from "/@zimotion/v1/stage.js";
const studio = createStage({width: innerWidth, height: innerHeight});
onDispose(() => studio.dispose());
export default defineCanvas((ctx, {view: {width, height}}) => {
  const subject = {x: width * .5, y: height * .12, width: width * .45, height: height * .76};
  const objects = [{geometry: fluted, rotation: [.8, -.4, .3] as const}];
  const camera = fitStageCamera(objects, {width, height, eye: [0, 0, 4], box: subject});
  ctx.fillStyle = "#101625";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(studio.render({camera, objects}), 0, 0);
  const band = finishLight(ctx);
  const pick = paintTitle(ctx, "ZiMotion", [subject, band]);
  if (pick?.index !== 0 || pick.color !== "#fff6dc")
    throw new Error("Expected light lettering on the left of the subject");
});
`;
await reviseProgram(
  base,
  {
    schemaVersion: 1,
    baseSha256,
    files: [{ path: "scenes/main.ts", text: testHelpers }],
  },
  helpers,
);
const titleImage = await renderImage(
  openProject(helpers),
  join(root, "helpers.png"),
  24,
  browser,
);
const frames = 36;
const manifest = {
  ...project,
  durationFrames: frames,
  width: 768,
  height: 432,
  fps: { numerator: 30, denominator: 1 },
  inputs: { roughness: 0.22, shadow: true, cards: true, post: true },
  scenes: [{ ...project.scenes[0], durationFrames: frames }],
  shots: [{ ...project.shots[0], endFrame: frames }],
  outputs: [
    { id: "wide", kind: "image", width: 1280, height: 720, frame: 13 },
    { id: "square", kind: "image", width: 800, height: 800, frame: 21 },
    { id: "portrait", kind: "video", width: 432, height: 768, frame: 25 },
  ],
  audio: [
    {
      id: "stroke",
      startFrame: 16,
      endFrame: 32,
      fadeInFrames: 1,
      fadeOutFrames: 11,
      gain: 0.25,
      source: { kind: "tone", frequency: 523, endFrequency: 160 },
    },
  ],
};
const code = await readFile(new URL("./surface.ts", import.meta.url), "utf8");
await reviseProgram(
  base,
  {
    schemaVersion: 1,
    baseSha256,
    files: [
      { path: "zimotion.json", text: JSON.stringify(manifest, null, 2) + "\n" },
      { path: "scenes/main.ts", text: code },
    ],
  },
  dst,
);
assert.equal((await readProgramSource(base)).baseSha256, baseSha256);
const proof = await produceProject(
  dst,
  root,
  render ? { browser, render: true, workers: 2, wait: true } : { browser },
);
const film = proof.outputs.find((item) => item.id === "portrait");
assert.equal(proof.outputs.length, 3);
if (render) {
  assert.equal(film.job.phase, "succeeded");
  assert.equal(film.job.output.stream.nb_read_frames, frames);
  assert.equal(film.job.output.stream.audio.samples, 57600);
  assert.ok(
    (await readFile(film.path)).equals(
      await readFile(join(film.job.output.frames, "000025.png")),
    ),
  );
}
const changed = await produceProject(dst, root, {
  browser,
  inputs: { cards: false },
  variants: ["wide"],
});
assert.ok(
  !(await readFile(changed.outputs[0].path)).equals(
    await readFile(proof.outputs.find((o) => o.id === "wide").path),
  ),
);
const quality = await checkVisualQuality(
  dst,
  join(root, "quality"),
  [3, 8, 12, 16, 18, 24, 32],
  browser,
  { verifySeek: true },
);
assert.equal(quality.seek.matched, true);
console.log(
  JSON.stringify({
    guideImage,
    titleImage,
    project: dst,
    page: proof.page,
    production: proof.report,
    video: film.job?.output.video,
    stream: film.job?.output.stream,
    comparison: changed.report,
    seek: quality.seek,
    quality: quality.report,
    sheet: quality.sheet,
  }),
);
