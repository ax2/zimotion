import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  initProject,
  exploreProject,
  readProgramInputs,
  produceProject,
} from "../../dist/packages/application/src/v1.js";
import { browserOptions } from "../../scripts/fixtures.mjs";

const [directory, ...extra] = process.argv.slice(2);
if (!directory || extra.length)
  throw new Error("Pass a new comparison acceptance directory");
const root = resolve(directory);
await mkdir(dirname(root), { recursive: true });
await mkdir(root);
const guide = await readFile(
  new URL("../../docs/design/18-COMPARE-INPUTS.md", import.meta.url),
  "utf8",
);
const body = guide
  .replaceAll("\r\n", "\n")
  .match(/\x60{3}json\n([\s\S]*?)\x60{3}/u)?.[1];
assert.ok(body, "Missing comparison guide JSON");
await writeFile(join(root, "choices.json"), body, { flag: "wx" });
const project = join(root, "idea.zim");
await initProject(project, "program");
const browser = browserOptions(),
  variants = ["wide", "square"];
const selection = await exploreProject(project, JSON.parse(body), root, {
  browser,
  variants,
});
assert.equal(selection.samples.length, 6);
for (const sample of selection.samples) {
  assert.equal(sample.changedPixels === 0, sample.choice === 1);
}
const chosen = selection.choices[1];
const result = await produceProject(project, root, {
  browser,
  variants,
  baseSha256: selection.baseSha256,
  inputs: await readProgramInputs(chosen.data),
});
for (const { id, path } of result.outputs) {
  const sample = selection.samples.find(
    (s) => s.id === id && s.choice === chosen.index,
  );
  assert.ok(
    (await readFile(path)).equals(await readFile(sample.path)),
    id + " must match the selected proof",
  );
}
console.log(
  JSON.stringify({
    baseSha256: selection.baseSha256,
    samples: selection.samples.length,
    selection: selection.report,
    production: result.report,
    page: selection.page,
  }),
);
