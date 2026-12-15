import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  parseProject,
  createLayerTimeline,
  planShotTransitions,
  transition,
  upgradeProject,
} from "../dist/packages/core/src/index.js";
import { compositeReviewFrames } from "../dist/packages/application/src/composite-review.js";
import {
  setShotTransition,
  inspectFrame,
  initProject,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import schema from "../packages/core/src/project-v2.schema.json" with { type: "json" };
import { connect } from "./mcp-client.mjs";
const ref = (id, scene, startFrame, endFrame, sourceStartFrame = 0) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame,
});
const source = (id, durationFrames) => ({
  id,
  durationFrames,
  entry: id + ".html",
  kind: "html",
});
const group = (id, durationFrames, ...layers) => ({
  id,
  durationFrames,
  kind: "group",
  layers,
});
const fade = { kind: "fade", frames: 5, easing: "linear" };
const timeline = (tail = "auto", count = 10) => ({
  schemaVersion: 2,
  width: 160,
  height: 90,
  durationFrames: 16,
  fps: { numerator: 30, denominator: 1 },
  scenes: [source("a", count), source("b", 12), source("c", 8)],
  shots: [
    ref("one", "a", 0, 4, 2),
    { ...ref("two", "b", 4, 11, 3), transition: { ...fade, tail } },
    { ...ref("three", "c", 11, 16), transition: { kind: "wipe", frames: 5 } },
  ],
});
const info = (plan, f) =>
  plan
    .seek(f)
    .layers.map((l) => [
      l.scene.id,
      l.context.frame,
      l.stack?.[0].effect.opacity,
    ]);

test("incoming transitions continue only with enough spare frames and keep the original shot clocks", () => {
  const input = timeline();
  const p = parseProject(input);
  const t = createLayerTimeline(p);
  assert.equal(t.hasComposites, true);
  assert.ok(Object.isFrozen(p.shots[1].transition));
  const exposed = t.seek(6).transition;
  assert.equal(Reflect.set(exposed, "completeFrame", 0), false);
  assert.equal(t.seek(6).layers.length, 2);
  input.shots[1].transition.frames = 2;
  const expected = [
    [0, [["a", 2, undefined]]],
    [3, [["a", 5, undefined]]],
    [4, [["a", 6, undefined]]],
    [
      5,
      [
        ["a", 7, undefined],
        ["b", 4, 0.25],
      ],
    ],
    [
      6,
      [
        ["a", 8, undefined],
        ["b", 5, 0.5],
      ],
    ],
    [
      7,
      [
        ["a", 9, undefined],
        ["b", 6, 0.75],
      ],
    ],
    [8, [["b", 7, undefined]]],
    [10, [["b", 9, undefined]]],
    [11, [["b", 9, undefined]]],
    [
      13,
      [
        ["b", 9, undefined],
        ["c", 2, 1],
      ],
    ],
    [15, [["c", 4, undefined]]],
  ];
  for (const [f, values] of [...expected.toReversed(), ...expected])
    assert.deepEqual(info(t, f), values, "frame " + f);
  const plans = planShotTransitions(p);
  assert.deepEqual(plans.get("two").summary, {
    kind: "fade",
    previousShot: "one",
    startFrame: 4,
    endFrame: 9,
    completeFrame: 8,
    availableFrames: 4,
    requiredFrames: 4,
    tail: "continue",
  });
  assert.equal(plans.get("three").summary.tail, "hold");
  assert.equal(inspectFrame(p, 6).layers[1].path, "two/$transition/to");
  assert.equal(inspectFrame(p, 8).layers[0].path, "two");
  assert.equal(inspectFrame(p, 7).transition.tail, "continue");
  assert.equal(inspectFrame(p, 14).transition.availableFrames, 2);
  assert.deepEqual(info(createLayerTimeline(timeline("auto", 9)), 6), [
    ["a", 5, undefined],
    ["b", 5, 0.5],
  ]);
  assert.deepEqual(info(createLayerTimeline(timeline("hold", 40)), 6), [
    ["a", 5, undefined],
    ["b", 5, 0.5],
  ]);
  const reloaded = JSON.parse(JSON.stringify(p));
  assert.deepEqual(inspectFrame(p, 6), inspectFrame(reloaded, 6));
  const random = (timeline) =>
    timeline.seek(6).layers.map((layer) => layer.context.random("spark"));
  assert.deepEqual(random(t), random(createLayerTimeline(reloaded)));
  const { frames, coverage } = compositeReviewFrames([0, 15], false, p);
  for (const f of [3, 4, 6, 7, 8, 10, 11, 13, 14, 15])
    assert.ok(frames.includes(f), String(f));
  assert.equal(coverage[0].sampledPlacements, 2);
  assert.equal(coverage[0].sampledLandmarks, coverage[0].landmarks);
});

test("holding a source freezes its entire child timeline but not a parent effect or global captions", () => {
  const p = timeline();
  const track = transition("fade", 5, { easing: "linear" });
  p.scenes.push(
    group(
      "inner",
      6,
      { ...ref("visible", "a", 1, 6, 3), composite: track },
      { ...ref("other", "c", 0, 2), composite: track },
    ),
  );
  p.scenes.push(group("middle", 2, ref("inside", "inner", 1, 2, 3)));
  p.scenes.push(
    group("outer", 16, {
      ...ref("frozen", "middle", 0, 16, 1),
      playback: "hold",
      composite: track,
    }),
  );
  p.shots = [ref("long", "outer", 0, 16)];
  p.captions = [
    {
      id: "title",
      mode: "overlay",
      cues: [{ startFrame: 2, endFrame: 4, text: "Live" }],
    },
  ];
  const t = createLayerTimeline(p);
  for (const frame of [15, 3, 2, 1, 8]) {
    const { layers } = t.seek(frame);
    assert.equal(layers.length, 1);
    assert.equal(layers[0].context.frame, 5);
    assert.deepEqual(
      layers[0].stack.map((x) => x.effect.opacity),
      [Math.min(1, frame / 4), 0.5],
    );
    assert.equal(
      layers[0].context.captions.cues.length,
      frame === 2 || frame === 3 ? 1 : 0,
    );
  }
  assert.deepEqual(info(t, 0), []);
  const { frames, coverage } = compositeReviewFrames([], false, p);
  assert.equal(coverage[0].placements, 2);
  assert.deepEqual(frames, [0, 2, 4, 8, 15]);
  const layer = p.scenes.at(-1).layers[0];
  delete layer.playback;
  assert.throws(() => parseProject(p), /exceeds source/);
  layer.playback = "hold";
  layer.sourceStartFrame = 2;
  assert.throws(() => parseProject(p), /exceeds source/);
  layer.sourceStartFrame = 1;
  layer.playback = "forward";
  assert.throws(() => parseProject(p), /playback/);
});

test("the shot schema admits the six SDK effects, rejects invalid timing and reserves one isolation boundary", () => {
  const kinds = schema.$defs.shotTransition.properties.kind.enum;
  assert.deepEqual(
    new Set(kinds),
    new Set(["fade", "wipe", "clock", "iris", "slide", "zoom"]),
  );
  assert.equal(schema.$defs.layer.properties.playback.const, "hold");
  for (const kind of kinds) {
    const p = timeline();
    p.shots[1].transition = { kind, frames: 2 };
    assert.deepEqual(
      planShotTransitions(parseProject(p)).get("two").layers[1].composite,
      transition(kind, 2),
    );
    assert.equal(inspectFrame(p, 5).layers.length, 1);
  }
  for (const spec of [
    null,
    {},
    { kind: "cut", frames: 3 },
    { ...fade, frames: 0 },
    { ...fade, frames: 1 },
    { ...fade, frames: 8 },
    { ...fade, frames: 2.2 },
    { ...fade, angle: 0 },
    { ...fade, feather: 0.3 },
    { ...fade, easing: "fast" },
    { ...fade, delayFrames: 0 },
    { ...fade, exit: true },
    { ...fade, tail: "loop" },
    { ...fade, tail: null },
    { kind: "clock", frames: 4, angle: Infinity },
    { kind: "wipe", frames: 4, feather: -0.1 },
  ]) {
    const p = timeline();
    p.shots[1].transition = spec;
    assert.throws(() => parseProject(p), undefined, JSON.stringify(spec));
  }
  const p = timeline();
  p.shots[0].transition = fade;
  assert.throws(() => parseProject(p), /first shot/);
  delete p.shots[0].transition;
  p.shots[0].playback = "hold";
  assert.throws(() => parseProject(p), /playback/);
  assert.throws(
    () => parseProject(timeline("continue", 9)),
    /only 3 available/,
  );
  const deep = timeline();
  for (let i = 1; i <= 8; i++) {
    const old = deep.shots[1].scene;
    deep.shots[1].scene = "g" + i;
    deep.scenes.push(
      group("g" + i, 12, {
        ...ref("to", old, 0, 12),
        composite: { opacity: 1 },
      }),
    );
    if (i < 8) parseProject(deep);
  }
  assert.throws(() => parseProject(deep), /8 isolated/);
  delete deep.shots[1].transition;
  parseProject(deep);
});
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-shot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const src = join(root, "old.zim");
  await initProject(src, "mixed");
  const v1 = await readProgramSource(src);
  return { root, src, v1 };
}
test("the offline edit handles v1, swaps and removes effects without stale writes, extra wrappers or execution", async (t) => {
  const { root, src, v1 } = await fixture(t);
  const dest = join(root, "transition.zim");
  const next = join(root, "next.zim");
  const cut = join(root, "cut.zim");
  const first = await setShotTransition(src, dest, {
    shot: "rings",
    baseSha256: v1.baseSha256,
    ...fade,
  });
  assert.equal(first.sourceVersion, 1);
  assert.equal(first.projectVersion, 2);
  assert.equal(first.transition.tail, "hold");
  assert.deepEqual(first.reviewFrames, [23, 24, 26, 28]);
  assert.deepEqual(first.changedRange, { startFrame: 24, endFrame: 28 });
  assert.deepEqual(await readProgramSource(src), v1);
  const v2 = await readProgramSource(dest);
  assert.deepEqual(v2.project.scenes, upgradeProject(v1.project).scenes);
  assert.deepEqual(v2.project.shots[1].transition, fade);
  await assert.rejects(
    setShotTransition(src, dest, { shot: "rings", ...fade }),
    { code: "OUTPUT_EXISTS" },
  );
  await assert.rejects(
    setShotTransition(src, join(src, "bad.zim"), { shot: "rings", ...fade }),
    /outside|inside/,
  );
  await assert.rejects(
    setShotTransition(dest, next, {
      shot: "rings",
      kind: "cut",
      baseSha256: v1.baseSha256,
    }),
    { code: "SOURCE_STALE" },
  );
  for (const edit of [
    { shot: "rings", ...fade },
    { shot: "rings", kind: "cut", frames: 2 },
    { shot: "rings", kind: "wipe" },
    { shot: "rings", kind: "zoom", frames: 25 },
    { shot: "rings", kind: "slide", frames: 3, tail: "continue" },
    { shot: "rings", kind: "iris", frames: 3, feather: NaN },
    { shot: "missing", kind: "cut" },
    { shot: "seek", ...fade },
    { shot: "rings", kind: "cut", unrelated: 5 },
  ])
    await assert.rejects(setShotTransition(dest, next, edit), {
      code: "TRANSITION_INVALID",
    });
  assert.deepEqual((await readdir(root)).sort(), ["old.zim", "transition.zim"]);
  const edit = { kind: "iris", frames: 9, feather: 0.13 };
  const second = await setShotTransition(dest, next, {
    shot: "rings",
    ...edit,
  });
  assert.deepEqual(second.before, fade);
  assert.deepEqual(second.after, edit);
  assert.deepEqual(second.reviewFrames, [23, 24, 26, 28, 32]);
  const last = await setShotTransition(next, cut, {
    shot: "rings",
    kind: "cut",
  });
  assert.deepEqual(last.before, edit);
  assert.equal(last.after, null);
  assert.equal(last.transition, undefined);
  assert.deepEqual(
    (await readProgramSource(cut)).project,
    upgradeProject(v1.project),
  );
  for (const file of v1.files.filter((x) => x.path !== "zimotion.json"))
    assert.deepEqual(
      await readFile(join(src, file.path)),
      await readFile(join(cut, file.path)),
    );
  // A throwing body would abort any accidental frame evaluation.
  await writeFile(
    join(src, "scenes/seek.ts"),
    'throw new Error("must never execute"); export default ()=>{};',
  );
  const result = await setShotTransition(src, join(root, "inert.zim"), {
    shot: "rings",
    ...fade,
  });
  assert.equal(result.after.kind, "fade");
});

test("CLI and stdio MCP accept the same edit, decimal angles and bounded destinations", async (t) => {
  const { root, src, v1 } = await fixture(t);
  const client = await connect(root);
  t.after(() => client.close());
  const cli = fileURLToPath(
    new URL("../scripts/zimotion.mjs", import.meta.url),
  );
  const invoke = (...args) =>
    spawnSync(
      process.execPath,
      [
        cli,
        "transition",
        src,
        join(root, "cli.zim"),
        "--shot",
        "rings",
        "--kind",
        "wipe",
        "--frames",
        "9",
        ...args,
      ],
      { cwd: root, encoding: "utf8" },
    );
  for (const x of ["0x1", "Infinity", "NaN", "1f", "  ", "1e999"]) {
    const bad = invoke("--angle=" + x);
    assert.equal(bad.status, 2, bad.stderr);
    assert.equal(JSON.parse(bad.stderr).code, "CLI_USAGE");
  }
  const edit = {
    shot: "rings",
    kind: "wipe",
    frames: 9,
    angle: -0.214,
    feather: 0.12,
    easing: "ease-out",
    baseSha256: v1.baseSha256,
    tail: "auto",
  };
  const ok = invoke(
    "--angle=-.214",
    "--feather",
    "1.2e-1",
    "--tail",
    "auto",
    "--base-sha256",
    v1.baseSha256,
    "--easing",
    "ease-out",
  );
  assert.equal(ok.status, 0, ok.stderr);
  const cliResult = JSON.parse(ok.stdout);
  const args = { ...edit, project: "old.zim", destination: "agent.zim" };
  const result = await client.run("transition", args);
  assert.deepEqual(result.after, cliResult.after);
  assert.deepEqual(result.transition, cliResult.transition);
  assert.deepEqual(
    await readProgramSource(result.directory),
    await readProgramSource(cliResult.directory),
  );
  assert.equal(
    (await client.call("transition", { ...args, destination: "../escape.zim" }))
      .structuredContent.code,
    "WORKSPACE_PATH",
  );
  assert.equal(
    (
      await client.call("transition", {
        ...args,
        destination: "new.zim",
        frames: 1,
      })
    ).isError,
    true,
  );
  assert.equal(
    (
      await client.call("transition", {
        ...args,
        destination: "new.zim",
        kind: "cut",
      })
    ).structuredContent.code,
    "TRANSITION_INVALID",
  );
});
