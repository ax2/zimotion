import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createJob, jobStatus } from "../dist/packages/application/src/jobs.js";
import { reviewInputsSha256 } from "../dist/packages/application/src/review-sampling.js";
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
  handoffProject,
  verifyHandoff,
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

test("handoff refuses unrendered proofs, non-matching specifications and queued jobs without touching the delivery", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zm-out-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "p.zim");
  await initProject(project, "page");
  const origin = await readProgramSource(project);
  const spec = origin.project.outputs.find((o) => o.kind === "video");
  const run = await mkdtemp(join(root, "production-"));
  const report = join(run, "production.json"),
    dest = join(root, "delivery");
  const job = jobStatus(
    createJob(project, join(run, spec.id), 1, false, { variant: spec.id }),
  );
  assert.equal(job.phase, "queued");
  const meta = {
    schemaVersion: 1,
    baseSha256: origin.baseSha256,
    inputsSha256: reviewInputsSha256(openProgram(project)),
  };
  const proof = {
    ...spec,
    bytes: 42,
    quality: { imageSha256: "0".repeat(64) },
  };
  for (const [ext, reason] of [
    [{}, /no render job/u],
    [{ job }, /incomplete/u],
    [{ job: { ...job, id: "../outside" } }, /no render job/u],
    [{ width: spec.width + 1 }, /specification/u],
  ]) {
    await writeFile(
      report,
      JSON.stringify({ ...meta, outputs: [{ ...proof, ...ext }] }),
    );
    await assert.rejects(handoffProject(project, report, dest), reason);
    assert.ok(!(await readdir(root)).includes("delivery"));
  }
  await assert.rejects(
    handoffProject(project, report, dest, { editable: "true" }),
    /boolean/u,
  );
  await assert.rejects(
    handoffProject(project, report, dest, { captions: ["one", "one"] }),
    /distinct/u,
  );
});

test("offline verification covers the exact received files without executing HTML or compiling a project", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zm-received-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = [];
  await mkdir(join(root, "project.zim"));
  for (const [path, text] of [
    ["index.html", "<script>throw 'no'</script>"],
    ["art.png", "unchanged"],
    ["project.zim/zimotion.json", "invalid project"],
    ["project.zim/LICENSE", ""],
    ["inputs.json", "{}"],
  ]) {
    await writeFile(join(root, path), text);
    files.push({
      path,
      bytes: Buffer.byteLength(text),
      sha256: createHash("sha256").update(text).digest("hex"),
    });
  }
  const manifest = {
    schemaVersion: 1,
    outputs: [
      {
        id: "art",
        kind: "image",
        frame: 0,
        width: 20,
        height: 12,
        image: "art.png",
      },
    ],
    captions: [],
    editable: {
      project: "project.zim",
      inputs: "inputs.json",
      baseSha256: "a".repeat(64),
      inputsSha256: "b".repeat(64),
    },
    files,
  };
  const file = join(root, "handoff.json");
  const save = (value) => writeFile(file, JSON.stringify(value));
  await save(manifest);
  const { reportSha256, pinned, files: count } = await verifyHandoff(root);
  assert.equal(pinned, false);
  assert.equal(count, 5);
  const verify = () => verifyHandoff(root, { reportSha256 });
  await writeFile(file, JSON.stringify(manifest, null, 2));
  await assert.rejects(verify(), /report changed/u);
  await save(manifest);
  const art = join(root, "art.png");
  await writeFile(art, "different");
  await assert.rejects(verify(), /differs/u);
  await writeFile(art, "unchanged");
  const stray = join(root, "extra.txt");
  await writeFile(stray, "private");
  await assert.rejects(verify(), /Unexpected file/u);
  assert.equal(await readFile(stray, "utf8"), "private");
  await rm(stray);
  const extra = join(root, "extra");
  await mkdir(extra);
  await assert.rejects(verify(), /Unexpected directory/u);
  await rm(extra, { recursive: true });
  await rm(art);
  await assert.rejects(verify(), /Missing handoff file/u);
  for (const change of [
    { files: [...files, files[0]] },
    { files: [...files, { ...files[0], path: "../out" }] },
    { files: [...files, { ...files[0], path: "handoff.json" }] },
    {
      outputs: [{ kind: "video", image: "art.png", movie: "undisclosed.mp4" }],
    },
  ]) {
    await save({ ...manifest, ...change });
    await assert.rejects(verifyHandoff(root), { code: "HANDOFF_INTEGRITY" });
  }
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
