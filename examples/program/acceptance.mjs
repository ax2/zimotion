import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  initProject,
  mixProject,
  readProgramSource,
  reviseProgram,
  produceProject,
  checkVisualQuality,
} from "../../dist/packages/application/src/v1.js";
import { browserOptions } from "../../scripts/fixtures.mjs";

// Treat the published guide as a real client. Replacing this drawing must not
// require changes to the engine, a list of motifs, or another project schema.
const [directory] = process.argv.slice(2);
if (!directory) throw new Error("Pass a new acceptance directory");
const root = resolve(directory);
const guide = await readFile(
  new URL("../../docs/design/14-PROGRAM-AUTHORING.md", import.meta.url),
  "utf8",
);
const media = await readFile(
  new URL("../../docs/design/15-MEDIA.md", import.meta.url),
  "utf8",
);
function example(language, document = guide) {
  const fence = String.fromCharCode(96).repeat(3);
  const body = document
    .replaceAll("\r\n", "\n")
    .split(fence + language + "\n")[1]
    ?.split(fence)[0];
  assert.ok(body, "Missing " + language + " example");
  return body;
}
const overrides = {
  ...JSON.parse(example("json")),
  ...JSON.parse(example("json", media)),
};
const code = example("ts");
await mkdir(dirname(root), { recursive: true });
await mkdir(root);
const source = join(root, "starter.zim"),
  project = join(root, "custom.zim");
await initProject(source, "program");
const { project: base, baseSha256 } = await readProgramSource(source);
await reviseProgram(
  source,
  {
    schemaVersion: 1,
    baseSha256,
    files: [
      {
        path: "zimotion.json",
        text: JSON.stringify({ ...base, ...overrides }, null, 2) + "\n",
      },
      { path: "scenes/main.ts", text: code },
    ],
  },
  project,
);
assert.equal((await readProgramSource(source)).baseSha256, baseSha256);
const mix = await mixProject(project, join(root, "score.wav"));
assert.equal(mix.clippedSamples, 0);
const browser = browserOptions();
const first = await produceProject(project, root, {
  browser,
  render: true,
  workers: 2,
  wait: true,
});
assert.deepEqual(
  first.outputs.map((output) => output.id),
  ["ticket", "panel", "mobile"],
);
const film = first.outputs.find((item) => item.id === "mobile");
assert.equal(film.job.phase, "succeeded");
assert.equal(film.job.output.stream.nb_read_frames, 180);
assert.equal(film.job.output.stream.audio.samples, 288000);
assert.equal(film.job.output.stream.audio.pcmSha256, mix.pcmSha256);
assert.ok(
  (await readFile(film.path)).equals(
    await readFile(join(film.job.output.frames, "000149.png")),
  ),
);
const changed = await produceProject(project, root, {
  browser,
  inputs: { fraction: 0.29 },
  variants: ["panel", "ticket"],
});
for (const item of changed.outputs) {
  const old = first.outputs.find((o) => o.id === item.id);
  assert.ok(!(await readFile(item.path)).equals(await readFile(old.path)));
}
const quality = await checkVisualQuality(
  project,
  join(root, "quality"),
  [8, 40, 149],
  browser,
  { variant: "mobile", verifySeek: true },
);
assert.equal(quality.seek.matched, true);
console.log(
  JSON.stringify({
    project,
    production: first.report,
    video: film.job.output.video,
    mix,
    audio: film.job.output.stream.audio,
    changed: changed.report,
    quality: quality.report,
    seek: quality.seek,
  }),
);
