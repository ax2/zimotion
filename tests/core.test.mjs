import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  createAnimation,
  createCueMap,
  createFrameClock,
  createProjectTimeline,
  createTimeline,
  parseProject,
} from "../dist/packages/core/src/index.js";

const fps = { numerator: 30000, denominator: 1001 };
const manifest = JSON.parse(
  await readFile(
    new URL("../examples/m0/mixed.zim/zimotion.json", import.meta.url),
  ),
);

test("FrameClock preserves fractional rates and repeatable seeded random access", () => {
  const clock = createFrameClock(fps, 200);
  const first = clock.seek(150);
  assert.equal(first.timeSeconds, 5.005);
  assert.equal(first.fpsNumerator, fps.numerator);
  assert.equal(first.fpsDenominator, fps.denominator);
  for (const frame of [0, 80, 20, 199, 1, 100]) clock.seek(frame);
  assert.equal(clock.seek(150).random("particle"), first.random("particle"));
  assert.notEqual(clock.seek(149).random("particle"), first.random("particle"));
  assert.notEqual(first.random("another"), first.random("particle"));
  for (const invalid of [-1, 1.5, Infinity, 200, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => clock.seek(invalid), RangeError);
  }
  assert.throws(
    () => createFrameClock({ ...fps, denominator: 0 }, 5),
    RangeError,
  );
  assert.throws(() => createFrameClock(fps, 0), RangeError);
});

test("cue maps preserve design endpoints, single frames and random access on the selected track", () => {
  const boundaries = [5, 8, 9, 17];
  const at = createCueMap(boundaries);
  boundaries.splice(0, boundaries.length);
  const cue = (index, frame, durationFrames) => ({
    index,
    frame,
    durationFrames,
  });
  const sequence = (index, duration) =>
    Array.from({ length: duration }, (_, frame) =>
      at(cue(index, frame, duration)),
    );
  assert.deepEqual(sequence(0, 5), [5, 6, 6, 7, 7]);
  assert.deepEqual(sequence(1, 4), [8, 8, 8, 8]);
  assert.deepEqual(sequence(2, 1), [9]);
  assert.deepEqual(sequence(2, 4), [9, 11, 14, 16]);
  assert.deepEqual(sequence(2, 8), [9, 10, 11, 12, 13, 14, 15, 16]);
  const secondTrack = createCueMap(Object.freeze([0, 2]));
  const active = Object.freeze([cue(0, 1, 3), cue(2, 3, 4)]);
  assert.equal(at(active[1]), 16);
  assert.equal(secondTrack(active[0]), 1);
  for (const f of [7, 1, 4, 0, 3, 2, 6, 5, 1, 7])
    assert.equal(at(cue(2, f, 8)), f + 9);
  const max = Number.MAX_SAFE_INTEGER;
  const huge = createCueMap([0, max]);
  assert.equal(huge(cue(0, max - 2, max)), max - 2);
  assert.equal(huge(cue(0, max - 3, max - 1)), max - 2);
  assert.equal(huge(cue(0, max - 1, max)), max - 1);
});

test("cue maps reject invalid cuts, missing intervals and inactive frames", () => {
  for (const cuts of [
    null,
    "01",
    {},
    [],
    [1],
    [0, 0],
    [1, 0],
    [-1, 2],
    [0, 1.2],
    [0, NaN],
    [0, Infinity],
    [0, Number.MAX_SAFE_INTEGER + 1],
    Array(2),
  ]) {
    assert.throws(() => createCueMap(cuts), RangeError);
  }
  const at = createCueMap([0, 5]);
  const valid = { index: 0, frame: 0, durationFrames: 1 };
  for (const bad of [
    { index: 1 },
    { index: -1 },
    { index: 0.5 },
    { frame: -1 },
    { frame: 1 },
    { frame: 0.1 },
    { durationFrames: 0 },
    { durationFrames: Infinity },
    { durationFrames: undefined },
  ]) {
    assert.throws(() => at({ ...valid, ...bad }), RangeError);
  }
});

test("Timeline uses half-open ranges and preserves order of overlapping entries", () => {
  const timeline = createTimeline(
    [
      { id: "a", startFrame: 0, endFrame: 2 },
      { id: "b", startFrame: 1, endFrame: 4 },
    ],
    5,
  );
  assert.deepEqual(
    timeline.at(1).map((entry) => entry.id),
    ["a", "b"],
  );
  assert.deepEqual(
    timeline.at(2).map((entry) => entry.id),
    ["b"],
  );
  assert.deepEqual(timeline.at(4), []);
  assert.deepEqual(
    timeline.at(0).map((entry) => entry.id),
    ["a"],
  );
  assert.throws(() => timeline.at(5), RangeError);
  assert.throws(
    () => createTimeline([{ startFrame: 2, endFrame: 2 }], 5),
    RangeError,
  );
});

test("Animations clamp endpoints and evaluate by frame with no playback state", () => {
  const animation = createAnimation([
    { frame: 2, value: 0 },
    { frame: 6, value: 8 },
  ]);
  assert.deepEqual(
    [10, 4, 1, 2, 6, 4].map(animation.evaluate),
    [8, 4, 0, 0, 8, 4],
  );
  assert.equal(
    createAnimation(
      [
        { frame: 0, value: 0 },
        { frame: 4, value: 8 },
      ],
      "ease-in",
    ).evaluate(2),
    2,
  );
  assert.throws(() => createAnimation([]), RangeError);
  assert.throws(
    () => createAnimation([{ frame: 0, value: Infinity }]),
    RangeError,
  );
  assert.throws(
    () =>
      createAnimation([
        { frame: 0, value: 1 },
        { frame: 0, value: 2 },
      ]),
    RangeError,
  );
  assert.throws(
    () => createAnimation([{ frame: 0, value: 1 }], "unknown"),
    RangeError,
  );
  assert.throws(() => animation.evaluate(-1), RangeError);
});

test("Project v1 validates entries and seeks scene-local frames at cuts", () => {
  const parsed = parseProject(manifest);
  const timeline = createProjectTimeline(parsed);
  assert.equal(timeline.seek(23).scene.id, "seek");
  assert.equal(timeline.seek(24).scene.id, "rings");
  assert.equal(timeline.seek(24).context.frame, 0);
  assert.equal(timeline.seek(47).context.frame, 23);
  assert.equal(timeline.seek(1).context.frame, 1);
  assert.throws(() => timeline.seek(48), RangeError);
  assert.throws(
    () => parseProject({ ...manifest, schemaVersion: 3 }),
    /schemaVersion/,
  );
  assert.throws(
    () => parseProject({ ...manifest, extra: true }),
    /project.extra/,
  );
  assert.throws(() => parseProject({ ...manifest, width: 0 }), /width/);
  assert.throws(
    () => parseProject({ ...manifest, scenes: [manifest.scenes[0]] }),
    /cover/,
  );
  for (const overrides of [
    { id: "seek" },
    { startFrame: 25 },
    { startFrame: 23 },
    { entry: "../rings.html" },
    { entry: "https://example.org/rings.html" },
    { entry: "scenes/rings.mjs" },
  ]) {
    assert.throws(() =>
      parseProject({
        ...manifest,
        scenes: [manifest.scenes[0], { ...manifest.scenes[1], ...overrides }],
      }),
    );
  }
});
