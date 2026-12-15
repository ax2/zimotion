import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PNG } from "pngjs";
import {
  exploreProject,
  initProject,
  parseProgramChoices,
  produceProject,
  readProgramChoices,
  readProgramSource,
  snapshotProject,
} from "../dist/packages/application/src/v1.js";
import { proofSheet } from "../dist/packages/application/src/thumbnail.js";

const option = (label, inputs = {}) => ({ label, inputs });
const request = (...examples) => ({
  schemaVersion: 1,
  choices: [option("A"), ...examples],
});
const choices = request(option("B", { energy: 0, title: "" }));
const code = (name) => (error) => error.code === name;

test("choices v1 accepts partial data, rejects duplicate labels, unsafe keys, invalid payloads and unsupported versions", async (t) => {
  const input = request(
    option("  水面  ", { visible: false, color: "#ff3280" }),
  );
  const parsed = parseProgramChoices(input);
  input.choices[1].inputs.visible = true;
  assert.deepEqual(
    parsed.choices[1],
    option("水面", { visible: false, color: "#ff3280" }),
  );
  const root = await mkdtemp(join(tmpdir(), "zimotion-choices-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, "实验.json");
  await writeFile(file, JSON.stringify(parsed));
  assert.deepEqual(await readProgramChoices(file), parsed);
  const twelve = Array.from({ length: 11 }, (_, i) => option(String(i)));
  assert.equal(parseProgramChoices(request(...twelve)).choices.length, 12);
  for (const value of [
    null,
    [],
    {},
    { ...choices, schemaVersion: 2 },
    { ...choices, project: "x" },
    request(),
    request(...twelve, option("extra")),
    request(option("é"), option("e\u0301")),
    request(option(" A ")),
    request(option("a\nb")),
    request(option("a\u202eb")),
    request(option("\u200b")),
    request(option("🚀".repeat(65))),
    request({ label: "missing inputs" }),
    request({ ...option("B"), other: true }),
    request(option("B", null)),
    request(option("B", { n: Infinity })),
    request(option("B", { n: [] })),
    request(option("B", { constructor: true })),
    request(option("B", JSON.parse('{"__proto__":true}'))),
  ])
    assert.throws(() => parseProgramChoices(value), code("CHOICES_INVALID"));
});

test("the whole comparison is validated before launching or publishing, including the source and frame boundaries", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-choices-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "input.zim"),
    output = join(root, "out");
  await initProject(project, "page");
  const { baseSha256 } = await readProgramSource(project);
  const explore = (opts = {}, input = choices) =>
    exploreProject(project, input, output, opts);
  for (const bad of [{ energy: "0" }, { undeclared: true }])
    await assert.rejects(
      explore({}, request(option("B"), option("C", bad))),
      code("PROGRAM_INPUT"),
    );
  await assert.rejects(
    explore({ variants: ["wide", "unknown"] }),
    code("PROGRAM_INPUT"),
  );
  await assert.rejects(explore({ variants: ["wide", "wide"] }), /distinct/);
  for (const frames of [[], [-1], [2.5], [180], Array(25).fill(0)])
    await assert.rejects(explore({ frames }), RangeError);
  await assert.rejects(
    explore({ frames: [0, 1, 2, 3] }),
    code("EXPLORE_LIMIT"),
  );
  await assert.rejects(
    exploreProject(project, choices, join(project, "results")),
    /outside/i,
  );
  const manifest = join(project, "zimotion.json");
  const source = JSON.parse(await readFile(manifest, "utf8"));
  source.inputs.title += " changed";
  await writeFile(manifest, JSON.stringify(source));
  await assert.rejects(explore({ baseSha256 }), code("SOURCE_STALE"));
  await assert.rejects(
    produceProject(project, output, { baseSha256 }),
    code("SOURCE_STALE"),
  );
  await assert.rejects(
    snapshotProject(project, join(root, "copy.png"), 2, {}, { baseSha256 }),
    code("SOURCE_STALE"),
  );
  delete source.inputs;
  await writeFile(manifest, JSON.stringify(source));
  await assert.rejects(explore(), code("PROGRAM_INPUT"));
  delete source.outputs;
  await writeFile(manifest, JSON.stringify(source));
  await assert.rejects(explore(), code("OUTPUTS_REQUIRED"));
  assert.deepEqual(await readdir(root), ["input.zim"]);
});

test("numbered proof sheets contain the edges of every image, for mixed sizes and grouped portrait or panorama comparisons", () => {
  const tall = { width: 2, height: 64 },
    wide = { width: 64, height: 2 };
  assert.throws(() => proofSheet([]), RangeError);
  assert.throws(() => proofSheet(Array(25).fill(tall)), RangeError);
  assert.throws(() => proofSheet([tall, wide], 3), RangeError);
  for (const [sizes, group] of [
    [[wide]],
    [[tall, wide, { width: 7, height: 7 }]],
    [Array(24).fill(tall), 2],
    [Array(24).fill(wide), 12],
    [Array.from({ length: 24 }, (_, i) => (i % 2 ? tall : wide))],
  ]) {
    const sheet = proofSheet(sizes, group);
    assert.throws(() => sheet.add(-1, new PNG(tall)), RangeError);
    for (const [index, size] of sizes.entries()) {
      const image = new PNG(size);
      const n = image.width * image.height;
      for (let i = 0; i < n; i++) {
        image.data.writeUInt32BE(
          (i === 0 ? 0x700000ff : i === n - 1 ? 0x300000ff : 0x100000ff) +
            index * 65536,
          4 * i,
        );
      }
      sheet.add(index, image);
    }
    const result = PNG.sync.read(sheet.bytes());
    assert.ok(result.width * result.height < 3_400_000);
    const colors = new Set();
    for (let i = 0; i < result.data.length; i += 4)
      colors.add(result.data.readUInt32BE(i));
    assert.ok(colors.has(0x92e5ceff));
    for (let i = 0; i < sizes.length; i++) {
      assert.ok(colors.has(0x700000ff + i * 65536), "top left " + i);
      assert.ok(colors.has(0x300000ff + i * 65536), "bottom right " + i);
    }
  }
});
