import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  exportCaptions,
  importCaptions,
  readProgramSource,
  reviseProgram,
  produceProject,
  checkVisualQuality,
} from "../../dist/packages/application/src/v1.js";
import { browserOptions } from "../../scripts/fixtures.mjs";

// Reuse the CI program only as a short captioned test input. Exercise both
// modes against the actual VTT file and the TypeScript from the guide.
const [source, directory, ...extra] = process.argv.slice(2);
if (!source || !directory || extra.length)
  throw new Error(
    "Pass the 36-frame acceptance project and a new output directory",
  );
const root = resolve(directory),
  browser = browserOptions();
await mkdir(dirname(root), { recursive: true });
await mkdir(root);
const guide = (
  await readFile(
    new URL("../../docs/design/19-CAPTIONS.md", import.meta.url),
    "utf8",
  )
).replaceAll("\r\n", "\n");
const body = guide.match(/\x60{3}vtt\n([\s\S]*?)\x60{3}/u)?.[1];
const program = guide.match(/\x60{3}ts\n([\s\S]*?)\x60{3}/u)?.[1];
assert.ok(body && program);
const input = join(root, "spoken.vtt"),
  normal = join(root, "overlay.zim"),
  data = join(root, "scene.zim");
const options = { id: "narration", language: "zh-Hans" };
await writeFile(input, body, { flag: "wx" });
await importCaptions(source, input, normal, options);
const vtt = await exportCaptions(normal, join(root, "timed.vtt"), options);
const srt = await exportCaptions(normal, join(root, "plain.srt"), options);
assert.equal(vtt.wordTimingsOmitted, 0);
assert.equal(srt.wordTimingsOmitted, 1);
const result = await produceProject(normal, root, {
  browser,
  variants: ["wide", "portrait"],
  render: true,
  workers: 2,
  wait: true,
});
const job = result.outputs[1].job;
assert.equal(job.output.stream.nb_read_frames, 36);
assert.ok(
  (await readFile(result.outputs[1].path)).equals(
    await readFile(join(job.output.frames, "000025.png")),
  ),
);
await importCaptions(source, input, data, { ...options, mode: "scene" });
const { baseSha256 } = await readProgramSource(data);
const custom = join(root, "custom.zim");
await reviseProgram(
  data,
  {
    schemaVersion: 1,
    baseSha256,
    files: [{ path: "scenes/main.ts", text: program }],
  },
  custom,
);
const quality = await checkVisualQuality(
  custom,
  join(root, "review"),
  [14, 15],
  browser,
  { variant: "portrait", verifySeek: true },
);
assert.equal(quality.captions[0].sampledWords, 2);
assert.equal(quality.seek.matched, true);
assert.ok(!quality.warnings.some((item) => item.code.startsWith("text_")));
console.log(
  JSON.stringify({
    normal: result.report,
    video: job.output.video,
    custom: quality.report,
    frames: quality.frames,
    sheet: quality.sheet,
  }),
);
