import assert from "node:assert/strict";
import { test } from "node:test";
import { compileMotion } from "../dist/packages/core/src/motion.js";

const rise = {
  kind: "keyframes",
  points: [
    { frame: 0, value: 0 },
    { frame: 2, value: 2 },
  ],
};
const hold = (frames, value) => ({ kind: "hold", frames, value });
const documentFor = (clip, options = {}) => ({
  schemaVersion: 1,
  tracks: [{ id: "letter", ...options, clip }],
});

test("motion scores sequence, reverse and repeat half-open clips with parallel staggered tracks", () => {
  const clip = {
    kind: "sequence",
    clips: [
      rise,
      hold(2, 9),
      { kind: "repeat", count: 2, clip: { kind: "reverse", clip: rise } },
    ],
  };
  const document = documentFor(clip, {
    startFrame: 2,
    count: 3,
    staggerFrames: 2,
  });
  document.tracks.push({ id: "ink", clip: hold(4, 7) });
  const motion = compileMotion(document);
  const values = [0, 1, 2, 9, 9, 2, 1, 0, 2, 1, 0];
  assert.equal(motion.durationFrames, 17);
  for (const frame of [
    16, 0, 2, 4, 6, 8, 10, 12, 14, 15, 3, 5, 7, 9, 11, 13, 1, 99, 8,
  ]) {
    assert.equal(motion.sample("ink", frame), 7);
    for (let i = 0; i < 3; i++) {
      const local = Math.min(10, Math.max(0, frame - 2 - 2 * i));
      assert.equal(motion.sample("letter", frame, i), values[local]);
    }
  }
  document.tracks[0].clip.clips[1].value = -7;
  document.tracks[0].startFrame = 0;
  assert.equal(motion.sample("letter", 5), 9);
  const single = compileMotion(
    documentFor({ kind: "reverse", clip: hold(1, 4) }),
  );
  assert.equal(single.durationFrames, 1);
  assert.equal(single.sample("letter", Number.MAX_SAFE_INTEGER), 4);
});

test("composition preserves easing and clamps around a delayed first keyframe", () => {
  const motion = compileMotion(
    documentFor({
      kind: "keyframes",
      easing: "ease-in",
      points: [
        { frame: 3, value: 10 },
        { frame: 7, value: 18 },
      ],
    }),
  );
  assert.equal(motion.durationFrames, 8);
  assert.deepEqual(
    [7, 0, 6, 8, 5, 3].map((f) => motion.sample("letter", f)),
    [18, 10, 14.5, 18, 12, 10],
  );
  const huge = compileMotion(
    documentFor({ kind: "repeat", clip: rise, count: 1_000_000_000 }),
  );
  assert.equal(huge.durationFrames, 3_000_000_000);
  assert.equal(huge.sample("letter", 2_999_999_998), 1);
});

test("invalid score shapes, cyclic input, bad instance indices and duration overflow are diagnosed", () => {
  const loop = { kind: "reverse" };
  loop.clip = loop;
  const max = Number.MAX_SAFE_INTEGER;
  for (const [value, reason] of [
    [null, /object/],
    [{ schemaVersion: 3, tracks: [] }, /schemaVersion/],
    [{ schemaVersion: 1, tracks: [] }, /nonempty/],
    [
      {
        schemaVersion: 1,
        tracks: [...documentFor(rise).tracks, ...documentFor(rise).tracks],
      },
      /Duplicate.*letter/,
    ],
    [documentFor(hold(0, 1)), /frames/],
    [documentFor(hold(2, Infinity)), /finite/],
    [documentFor(rise, { startFrame: -1 }), /startFrame/],
    [documentFor(rise, { staggerFrames: 0.5 }), /staggerFrames/],
    [documentFor({ kind: "sequence", clips: [] }), /clips/],
    [documentFor({ kind: "repeat", count: 0, clip: rise }), /count/],
    [documentFor({ kind: "mystery" }), /kind/],
    [documentFor({ ...rise, easing: ["linear"] }), /easing/],
    [
      documentFor({
        kind: "keyframes",
        points: [
          { frame: 1, value: 1 },
          { frame: 1, value: 3 },
        ],
      }),
      /letter.*increasing/,
    ],
    [
      documentFor({ kind: "keyframes", points: [{ frame: max, value: 0 }] }),
      /durationFrames/,
    ],
    [
      documentFor({ kind: "sequence", clips: [hold(max, 1), hold(1, 1)] }),
      /durationFrames/,
    ],
    [documentFor({ kind: "repeat", count: max, clip: rise }), /durationFrames/],
    [documentFor(hold(1, 0), { startFrame: max }), /durationFrames/],
    [
      documentFor(hold(1, 0), { count: max, staggerFrames: 2 }),
      /durationFrames/,
    ],
    [documentFor(loop), /cycle/],
    [documentFor({ ...rise, extra: 1 }), /extra/],
  ])
    assert.throws(() => compileMotion(value), reason);
  const motion = compileMotion(documentFor(rise));
  for (const args of [
    ["absent", 0],
    ["letter", -1],
    ["letter", 0.5],
    ["letter", 0, 1],
    ["letter", 0, -1],
  ])
    assert.throws(() => motion.sample(...args), RangeError);
});
