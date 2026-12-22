import { compositeReviewFrames } from "../dist/packages/application/src/composite-review.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileComposite,
  transition,
  parseProject,
  createLayerTimeline,
  selectProgramOutput,
} from "../dist/packages/core/src/index.js";
import { compositedText } from "../dist/packages/browser/src/composite-text.js";
import {
  getSceneSdk,
  inspectFrame,
} from "../dist/packages/application/src/v1.js";
import schema from "../packages/core/src/project-v2.schema.json" with { type: "json" };
import motion from "../packages/core/src/motion-v1.schema.json" with { type: "json" };

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const extent = { left: 0, right: 1, top: 0, bottom: 1 };
const ref = (id, scene, startFrame, endFrame, sourceStartFrame = 0) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame,
});
function group(id, durationFrames, layers) {
  return { id, kind: "group", durationFrames, layers };
}
const src = {
  id: "base",
  kind: "html",
  durationFrames: 80,
  entry: "base.html",
};
const base = {
  schemaVersion: 2,
  width: 320,
  height: 200,
  durationFrames: 6,
  fps: { numerator: 30, denominator: 1 },
  scenes: [
    src,
    group("a", 20, [
      {
        ...ref("paint", "base", 5, 17, 8),
        composite: {
          x: {
            kind: "keyframes",
            points: [
              { frame: 0, value: 0 },
              { frame: 10, value: 1 },
            ],
          },
        },
      },
    ]),
    group("b", 14, [
      {
        ...ref("container", "a", 2, 12, 5),
        clip: { left: 0.1, right: 0.9, top: 0, bottom: 1 },
        composite: transition("fade", 4, { easing: "linear" }),
      },
    ]),
  ],
  shots: [ref("main", "b", 0, 6, 2)],
  outputs: [{ id: "tall", kind: "image", width: 180, height: 300, frame: 3 }],
};

test("local layer clock, source offset, clipping and isolated steps survive output selection and random access", () => {
  const project = parseProject(base);
  const index = createLayerTimeline(project);
  assert.equal(index.seek(0).layers.length, 0);
  for (const i of [5, 1, 3, 4, 2, 1, 5]) {
    const { layers } = index.seek(i);
    assert.equal(layers.length, 1);
    const l = layers[0];
    assert.equal(l.context.frame, 8 + i);
    assert.deepEqual(l.clip, extent);
    const [outer, inner] = l.stack;
    assert.equal(inner.path, "main/container/paint");
    assert.equal(outer.path, "main/container");
    near(outer.clip.left, 0.1);
    near(outer.effect.opacity, Math.min(1, i / 3));
    near(inner.effect.matrix[4], i * 32);
  }
  const portrait = selectProgramOutput(project, { variant: "tall" });
  const frames = inspectFrame(portrait, 3);
  near(frames.layers[0].stack[1].effect.matrix[4], 54);
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(project))), project);
  assert.ok(Object.isFrozen(project.scenes[1].layers[0].composite.x.points[1]));
  assert.equal(
    schema.$defs.layer.properties.composite.$ref,
    "#/$defs/composite",
  );
  assert.equal(
    schema.$defs.control.oneOf[1].$ref,
    "motion-v1.schema.json#/$defs/clip",
  );
  assert.ok(motion.$defs.clip.oneOf.length >= 5);
  const sdk = getSceneSdk(["composite"]).modules.filter((m) => m.declaration);
  assert.deepEqual(sdk.map((m) => m.name).sort(), [
    "animation",
    "composite",
    "motion",
  ]);
});

test("compositing channels use the motion compiler, hold their endpoints and own every nested value", () => {
  const x = {
    kind: "sequence",
    clips: [
      { kind: "hold", frames: 2, value: 0.2 },
      {
        kind: "reverse",
        clip: {
          kind: "repeat",
          count: 2,
          clip: {
            kind: "keyframes",
            points: [
              { frame: 0, value: 0.6 },
              { frame: 1, value: 0.3 },
            ],
          },
        },
      },
    ],
  };
  const f = compileComposite({ x, blend: "screen", opacity: 0.8 });
  x.clips[0].value = 15;
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 100].map((i) => f.sample(i, 100, 100).matrix[4]),
    [20, 20, 30, 60, 30, 60, 60, 60],
  );
  const a = compileComposite({
    x: 0.1,
    y: -0.3,
    scaleX: 2,
    scaleY: 0.5,
    rotation: Math.PI / 2,
  }).sample(0, 200, 100);
  [0, 2, -0.5, 0, 145, -180].forEach((expected, i) =>
    near(a.matrix[i], expected),
  );
  for (const n of [NaN, 0.2, -1]) assert.throws(() => f.sample(n, 100, 100));
  for (const kind of ["fade", "slide", "zoom", "iris", "wipe", "clock"]) {
    const ramp = compileComposite(
      transition(kind, 5, { exit: true, delayFrames: 6, easing: "linear" }),
    );
    const begin = ramp.sample(5, 100, 100),
      mid = ramp.sample(8, 100, 100),
      end = ramp.sample(10, 100, 100);
    const amp = (o) =>
      kind === "slide"
        ? 1 - o.matrix[4] / 100
        : (o.reveal?.progress ?? o.opacity);
    near(amp(begin), 1);
    near(amp(mid), 0.5);
    near(amp(end), 0);
    assert.deepEqual(ramp.sample(6, 100, 100), begin);
    assert.deepEqual(ramp.sample(11, 100, 100), end);
  }
});

test("validate every branch, including offscreen and unsampled channels, and cap isolated depth", () => {
  const nested = {
    kind: "sequence",
    clips: [
      { kind: "hold", frames: 10, value: 0.6 },
      { kind: "keyframes", points: [{ frame: 400, value: 1.1 }] },
    ],
  };
  for (const invalid of [
    {},
    { opacity: nested },
    { blend: "copy" },
    { originX: 1.1 },
    { x: Infinity },
    { scaleX: 0 },
    { scaleY: 65 },
    { scale: 1 },
    { opacity: null },
    { reveal: { kind: "iris", progress: 1, angle: 1 } },
    { reveal: { kind: "clock", progress: 0.4, feather: 0.1 } },
    { reveal: { kind: "wipe", progress: 1, centerX: 0.3 } },
    { reveal: { kind: "iris", progress: -0.1 } },
    { reveal: { kind: "iris" } },
    { reveal: { kind: "strange", progress: 1 } },
  ]) {
    assert.throws(() => compileComposite(invalid));
    const p = structuredClone(base);
    p.scenes[1].layers[0].composite = invalid;
    assert.throws(() => parseProject(p), /composite/);
  }
  const cycle = { kind: "reverse" };
  cycle.clip = cycle;
  assert.throws(() => compileComposite({ x: cycle }), /complexity/);
  assert.throws(() => transition("wipe", 1));
  assert.throws(() =>
    transition("wipe", 5, { delayFrames: Number.MAX_SAFE_INTEGER }),
  );
  assert.throws(() => transition("fade", 2, { feather: 0.5 }));
  assert.throws(() => transition("clock", 3, { easing: "random" }));
  const project = structuredClone(base);
  project.shots[0].composite = { opacity: 1 };
  assert.throws(() => parseProject(project), /composite/);
  delete project.shots[0].composite;
  project.scenes = [src];
  let last = "base";
  for (let i = 1; i <= 9; i++) {
    project.scenes.push(
      group("g" + i, 12, [
        { ...ref("layer", last, 0, 12), composite: { opacity: 0.9 } },
      ]),
    );
    last = "g" + i;
    project.shots[0].scene = last;
    if (i <= 8)
      assert.equal(
        createLayerTimeline(project).seek(0).layers[0].stack.length,
        i,
      );
    else assert.throws(() => parseProject(project), /8 isolated/);
  }
});

test("text bounds and visible type scale accumulate transforms without inflating counter-rotating boxes", () => {
  const ink = {
    left: 70,
    top: 45,
    right: 110,
    bottom: 60,
    fontSize: 15,
    node: 1,
    source: "dom",
    clip: { left: 0, top: 0, right: 200, bottom: 100 },
  };
  const step = (o, clip = extent) => ({
    path: "pair",
    clip,
    effect: compileComposite(o).sample(0, 200, 100),
  });
  const [line] = compositedText(
    [ink],
    [step({ rotation: 1 }), step({ rotation: -1 })],
  );
  for (const k of ["left", "right", "top", "bottom", "fontSize"])
    near(line[k], ink[k]);
  const [tilted] = compositedText(
    [{ ...ink, source: "canvas" }],
    [step({ rotation: -0.36 })],
  );
  assert.equal(tilted.corners.length, 4);
  const [restored] = compositedText([tilted], [step({ rotation: 0.36 })]);
  for (const k of ["left", "right", "top", "bottom", "fontSize"])
    near(restored[k], ink[k]);
  const [small] = compositedText(
    [ink],
    [
      step({
        scaleX: 0.7,
        scaleY: 0.5,
        reveal: { kind: "iris", progress: 0.1 },
      }),
    ],
  );
  near(small.fontSize, 7.5);
  assert.equal(small.revealing, true);
  const [masked] = compositedText(
    [ink],
    [step({ x: 0.2 }, { ...extent, right: 0.6 })],
  );
  assert.equal(masked.clipped, true);
  near(masked.left, 110);
  assert.equal(
    compositedText(
      [ink],
      [step({ reveal: { kind: "wipe", progress: 0.9 } })],
    )[0].revealing,
    undefined,
  );
  assert.equal(
    compositedText(
      [ink],
      [step({ reveal: { kind: "clock", progress: 0.25 } })],
    )[0].revealing,
    true,
  );
  const [moved] = compositedText(
    [{ ...ink, clip: { ...ink.clip, right: 100 } }],
    [step({ x: -0.1 })],
  );
  assert.equal(moved.clipped, true);
});
test("quality supplements invisible short composites, sees deleted layers and bounds enormous repetitions", () => {
  const program = structuredClone(base);
  delete program.outputs;
  program.durationFrames = 120;
  program.scenes = [
    { ...src, durationFrames: 500 },
    group("region", 200, [ref("title", "base", 22, 53, 8)]),
    group("deck", 150, [ref("insert", "region", 5, 110, 10)]),
  ];
  program.shots = [ref("part", "deck", 0, 120, 3)];
  const old = parseProject(program);
  const defaults = [0, 60, 119];
  assert.deepEqual(compositeReviewFrames(defaults, false, old), {
    frames: defaults,
    coverage: undefined,
  });
  const title = program.scenes[1].layers[0];
  // Global start = 5 - 3 + 22 - 10 = 14. Partial reveal at frame 21.
  title.composite = transition("wipe", 5, { delayFrames: 5 });
  const active = parseProject(program);
  const reviewed = compositeReviewFrames(defaults, false, active, old);
  for (const i of [13, 14, 19, 21, 23, 44, 45])
    assert.ok(reviewed.frames.includes(i), "missing frame " + i);
  assert.equal(reviewed.coverage[0].placements, 1);
  assert.equal(reviewed.coverage[0].firstUnsampled, undefined);
  assert.equal(reviewed.coverage[1].placements, 0);
  assert.deepEqual(compositeReviewFrames([20], true, active).frames, [20]);
  const full = compositeReviewFrames(
    Array.from({ length: 48 }, (_, i) => i + 70),
    false,
    active,
  );
  assert.equal(full.frames.length, 48);
  assert.equal(full.coverage[0].sampledLandmarks, 0);
  assert.equal(full.coverage[0].firstUnsampled, 13);
  assert.equal(full.coverage[0].firstUnseenPlacement.path, "part/insert/title");
  const reverse = {
    kind: "reverse",
    clip: {
      kind: "sequence",
      clips: [
        { kind: "hold", value: 0.4, frames: 4 },
        transition("fade", 9).opacity,
      ],
    },
  };
  title.composite = { opacity: reverse };
  const flipped = compositeReviewFrames(defaults, false, parseProject(program));
  assert.ok(flipped.frames.includes(18));
  const count = 1e9;
  const long = structuredClone(old);
  long.durationFrames = long.shots[0].endFrame = count;
  long.shots[0].sourceStartFrame = 0;
  long.scenes = [
    { ...src, durationFrames: count },
    group("deck", count, [
      {
        ...ref("long", "base", 0, count),
        composite: {
          opacity: {
            kind: "repeat",
            count: count / 2,
            clip: transition("fade", 2).opacity,
          },
        },
      },
    ]),
  ];
  const bounded = compositeReviewFrames(
    [0, count - 1],
    false,
    parseProject(long),
  );
  assert.equal(bounded.coverage[0].truncated, true);
  assert.equal(bounded.frames.length, 18);
  assert.ok(
    bounded.frames.every((f) => f >= 0 && f < count && Number.isInteger(f)),
  );
});
