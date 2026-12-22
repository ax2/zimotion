import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  parseProject,
  selectProgramOutput,
  createLayerTimeline,
  parseInputs,
  place,
  layout,
} from "../dist/packages/core/src/index.js";
import {
  initProject,
  readProgramSource,
  reviseProgram,
  checkProject,
  openProgram,
  produceProject,
  exportProject,
} from "../dist/packages/application/src/v1.js";
import base from "../packages/application/templates/program.zim/zimotion.json" with { type: "json" };

test("v2 projects declare typed inputs and any portable still or film output; layer times stay local", () => {
  const source = structuredClone(base);
  source.inputs = { speaker: "River", amount: 8, isOpen: true };
  source.outputs = [
    { id: "dispatch", kind: "image", width: 601, height: 913, frame: 99 },
  ];
  source.shots = [
    {
      id: "one",
      scene: "main",
      startFrame: 0,
      endFrame: 30,
      sourceStartFrame: 15,
    },
    {
      id: "two",
      scene: "main",
      startFrame: 30,
      endFrame: 180,
      sourceStartFrame: 0,
    },
  ];
  const project = parseProject(source);
  const resolved = selectProgramOutput(project, {
    variant: "dispatch",
    inputs: { amount: 4, isOpen: false },
  });
  assert.equal(resolved.width, 601);
  assert.equal(resolved.height, 913);
  assert.equal(project.inputs.amount, 8);
  const layer = createLayerTimeline(resolved).seek(99).layers[0];
  assert.equal(layer.context.frame, 69);
  assert.equal(layer.context.output.frame, 99);
  assert.equal(layer.context.output.kind, "image");
  assert.deepEqual(layer.context.inputs, {
    speaker: "River",
    amount: 4,
    isOpen: false,
  });
  assert.ok(
    Object.isFrozen(layer.context.inputs) &&
      Object.isFrozen(layer.context.output),
  );
  assert.deepEqual(
    parseProject(JSON.parse(JSON.stringify(resolved))),
    resolved,
  );
  for (const item of [
    { id: "aux" },
    { id: "../a" },
    { id: "foo.png" },
    { frame: -1 },
    { frame: 180 },
    { kind: "video" },
    { width: 1.1 },
    { height: 0 },
    { kind: "audio" },
    { arbitrary: true },
  ]) {
    assert.throws(() =>
      parseProject({ ...source, outputs: [{ ...source.outputs[0], ...item }] }),
    );
  }
  for (const outputs of [
    [],
    [...source.outputs, ...source.outputs],
    Array(17).fill(source.outputs[0]),
  ])
    assert.throws(() => parseProject({ ...source, outputs }));
  assert.throws(
    () => parseProject({ ...source, selectedOutput: "dispatch" }),
    /matching dimensions/,
  );
  for (const o of [
    { variant: "missing" },
    { inputs: { amount: "bad" } },
    { inputs: { unknown: 2 } },
  ])
    assert.throws(() => selectProgramOutput(project, o));
  for (const bad of [
    null,
    [],
    true,
    { title: "字".repeat(4097) },
    { x: Infinity },
    { x: NaN },
    { x: {} },
    { constructor: "x" },
    JSON.parse('{"__proto__":"x"}'),
    Object.fromEntries(Array.from({ length: 65 }, (_, i) => ["a" + i, i])),
  ])
    assert.throws(() => parseInputs(bad));
});

test("layout computes invariant safe margins and aligned contain/cover boxes", () => {
  const canvas = layout(800, 400, 0.1);
  assert.deepEqual(canvas.safe, { x: 80, y: 40, width: 640, height: 320 });
  assert.deepEqual(place(100, 100, canvas.safe), {
    x: 240,
    y: 40,
    width: 320,
    height: 320,
  });
  assert.deepEqual(place(100, 100, canvas.safe, "cover", 0, 1), {
    x: 80,
    y: -280,
    width: 640,
    height: 640,
  });
  assert.throws(() => layout(30, 10, 0.5));
  assert.throws(() => place(0, 50, canvas.safe));
});

test("template-independent preflight, handoff and invalid production never modify the source", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-preflight-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "program.zim"),
    dest = join(root, "output");
  await initProject(project, "program");
  const check = await checkProject(project, { variant: "square" });
  assert.equal(check.target, "image");
  assert.equal(check.width, 1080);
  assert.equal(check.outputs.length, 4);
  const bytes = await readFile(join(project, "zimotion.json"));
  for (const options of [
    { variants: [] },
    { variants: ["square", "square"] },
    { variants: ["private"] },
    { inputs: { typo: "oops" } },
    { checkProofs: "false" },
    { checkProofs: true, baseSha256: "0".repeat(64) },
    { wait: true },
    { workers: 2, render: true },
  ])
    await assert.rejects(produceProject(project, dest, options));
  await assert.rejects(produceProject(project, join(project, "inside")));
  assert.deepEqual(await readdir(root), ["program.zim"]);
  assert.deepEqual(await readFile(join(project, "zimotion.json")), bytes);
  const copy = await exportProject(project, join(root, "portable"));
  assert.equal(
    openProgram(copy.directory, { variant: "wide" }).project.width,
    1880,
  );
  await writeFile(
    join(copy.directory, "zimotion.json"),
    JSON.stringify({ ...base, outputs: undefined }),
  );
  await assert.rejects(produceProject(copy.directory, dest), {
    code: "OUTPUTS_REQUIRED",
  });
});

test("source revisions are version checked and limited to active author files; compilation never executes them", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "base.zim"),
    target = join(root, "next.zim"),
    entry = "scenes/main.ts";
  await initProject(project, "program");
  await writeFile(join(project, "private.txt"), "not part of project");
  await writeFile(join(project, "LICENSE"), "retain");
  await assert.rejects(readProgramSource(project, "private.txt"), {
    code: "SOURCE_INVALID",
  });
  const base = await readProgramSource(project, entry);
  const revise = (files) =>
    reviseProgram(
      project,
      { schemaVersion: 1, baseSha256: base.baseSha256, files },
      target,
    );
  for (const path of [
    ".git/config",
    "scenes/../../x.ts",
    "scenes/CON.ts",
    "scenes/a.js",
    "scenes/.config.ts",
    "scenes/types.d.ts",
    "package.json",
    "scenes/Main.ts",
  ]) {
    await assert.rejects(revise([{ path, text: "xx" }]), {
      code: "SOURCE_INVALID",
    });
  }
  await assert.rejects(
    revise([{ path: "scenes/unused.ts", text: "export const n=1" }]),
    { code: "SOURCE_UNREFERENCED" },
  );
  await assert.rejects(
    revise([{ path: entry, text: "const foo:number='bad';" }]),
    { code: "TYPESCRIPT_INVALID" },
  );
  assert.deepEqual(await readdir(root), ["base.zim"]);
  const text =
    'import {count} from "./values.js";\nthrow new Error("must not run"+count);\n' +
    base.text;
  const files = [
    { path: entry, text },
    { path: "scenes/values.ts", text: "export const count=12;" },
  ];
  const result = await revise(files);
  assert.deepEqual(
    result.changed,
    files.map((o) => o.path),
  );
  assert.equal(await readFile(join(target, "LICENSE"), "utf8"), "retain");
  assert.equal((await readProgramSource(target, entry)).text, text);
  assert.equal(
    (await readProgramSource(project, entry)).baseSha256,
    base.baseSha256,
  );
  await assert.rejects(revise(files), { code: "OUTPUT_EXISTS" });
  await writeFile(join(project, "LICENSE"), "updated");
  await assert.rejects(revise(files), { code: "SOURCE_STALE" });
});
