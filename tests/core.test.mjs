import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  createAnimation,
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
    () => parseProject({ ...manifest, schemaVersion: 2 }),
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
