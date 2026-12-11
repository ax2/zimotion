import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  parseProject,
  createLayerTimeline,
  upgradeProject,
} from "../dist/packages/core/src/index.js";

const ref = (id, scene, startFrame, endFrame, sourceStartFrame = 0) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame,
});
test("v1 migration preserves all shot-local frames and the inspector locates a nested v2 frame", async () => {
  const source = JSON.parse(
    await readFile(
      new URL("../examples/m0/mixed.zim/zimotion.json", import.meta.url),
      "utf8",
    ),
  );
  const updated = upgradeProject(source);
  assert.equal(updated.schemaVersion, 2);
  assert.equal(source.schemaVersion, 1);
  const original = createLayerTimeline(source),
    converted = createLayerTimeline(updated);
  for (let frame = 0; frame < 48; frame++) {
    for (const timeline of [original, converted]) {
      const { shot, layers } = timeline.seek(frame);
      assert.equal(shot.id, frame < 24 ? "seek" : "rings");
      assert.equal(layers.length, 1);
      assert.equal(layers[0].context.frame, frame % 24);
      assert.equal(layers[0].context.durationFrames, 24);
    }
  }
  const local = (path) => fileURLToPath(new URL(path, import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [
    local("../scripts/inspect-frame.mjs"),
    local("../examples/m1/echo.zim"),
    "210",
  ]);
  const info = JSON.parse(stdout);
  assert.equal(info.shot, "weight");
  assert.deepEqual(
    info.layers.map((x) => [x.path, x.frame]),
    [
      ["weight/paper", 210],
      ["weight/type/copy", 210],
    ],
  );
});
const project = {
  schemaVersion: 2,
  width: 96,
  height: 54,
  fps: { numerator: 30000, denominator: 1001 },
  durationFrames: 7,
  scenes: [
    { id: "ink", kind: "html", entry: "art.html", durationFrames: 32 },
    {
      id: "pair",
      kind: "group",
      durationFrames: 10,
      layers: [
        ref("back", "ink", 0, 10, 11),
        {
          ...ref("front", "ink", 4, 8, 2),
          clip: { left: 0.25, top: 0, right: 0.875, bottom: 0.75 },
        },
      ],
    },
    {
      id: "print",
      kind: "group",
      durationFrames: 8,
      layers: [
        {
          ...ref("inset", "pair", 1, 6, 4),
          clip: { left: 0, top: 0.25, right: 0.75, bottom: 1 },
        },
      ],
    },
  ],
  shots: [ref("opening", "print", 0, 5, 1), ref("ending", "print", 5, 7, 0)],
};

test("nested v2 timing preserves source duration, addressing, parent trims, crop intersection and layer order", () => {
  const parsed = parseProject(project);
  const timeline = createLayerTimeline(parsed);
  const expected = [[15, 2], [16, 3], [17, 4], [18, 5], [19], [], [15, 2]];
  for (const index of [6, 3, 5, 0, 4, 1, 2, 0]) {
    const { shot, layers } = timeline.seek(index);
    assert.equal(shot.id, index < 5 ? "opening" : "ending");
    assert.deepEqual(
      layers.map((x) => x.context.frame),
      expected[index],
    );
    if (layers.length === 2) {
      assert.deepEqual(
        layers.map((x) => x.path),
        [shot.id + "/inset/back", shot.id + "/inset/front"],
      );
      assert.deepEqual(layers[1].clip, {
        left: 0.25,
        top: 0.25,
        right: 0.75,
        bottom: 0.75,
      });
      assert.equal(layers[0].context.durationFrames, 32);
      assert.equal(
        layers[0].context.timeSeconds,
        (expected[index][0] * 1001) / 30000,
      );
    }
  }
  for (const bad of [7, -1, 0.5])
    assert.throws(() => timeline.seek(bad), RangeError);
  assert.ok(Object.isFrozen(parsed.scenes[1].layers[1].clip));
});

test("v2 validation diagnoses duplicates, dangling refs, source overflow, cycles and broken edits", () => {
  const cases = [
    [(p) => p.scenes.push(p.scenes[0]), /scenes.*duplicate id ink/],
    [(p) => (p.shots[1].id = "opening"), /shots.*duplicate/],
    [(p) => (p.scenes[1].layers[1].id = "back"), /layers.*duplicate/],
    [(p) => (p.shots[1].startFrame = 4), /ending.*frame 5/],
    [(p) => p.shots.pop(), /cover/],
    [(p) => (p.scenes[1].layers[1].scene = "absent"), /pair\/front.*absent/],
    [
      (p) => (p.shots[0].sourceStartFrame = Number.MAX_SAFE_INTEGER),
      /opening.*source/,
    ],
    [(p) => (p.scenes[1].layers[0].endFrame = 11), /parent/],
    [
      (p) =>
        p.scenes.push({
          id: "unused",
          kind: "group",
          durationFrames: 1,
          layers: [ref("loop", "unused", 0, 1)],
        }),
      /cycle.*unused -> unused/i,
    ],
    [
      (p) => (p.scenes[1].layers[1] = ref("loop", "print", 0, 2)),
      /cycle.*pair -> print -> pair/i,
    ],
    [(p) => (p.scenes[1].layers[1].clip.left = 0.9), /positive area/],
    [(p) => (p.scenes[1].layers[1].clip.top = -0.1), /between/],
    [(p) => (p.scenes[0].entry = "../art.html"), /entry/],
    [(p) => (p.scenes[1].entry = "art.html"), /entry/],
    [(p) => (p.shots[0].clip = {}), /clip/],
  ];
  for (const [edit, message] of cases) {
    const copy = structuredClone(project);
    edit(copy);
    assert.throws(() => parseProject(copy), message);
  }
});
