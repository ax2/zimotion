import assert from "node:assert/strict";
import { test } from "node:test";
import { PNG } from "pngjs";
import { readFileSync } from "node:fs";
import {
  frameColors,
  suggestFrames,
} from "../dist/packages/application/src/suggested-frames.js";
import {
  reviewLayout,
  reviewPlan,
  spread,
} from "../dist/packages/application/src/review-sampling.js";
import { parseProject } from "../dist/packages/core/src/index.js";
import { comparisonSheet } from "../dist/packages/application/src/thumbnail.js";
import {
  changeImage,
  difference,
} from "../dist/packages/application/src/pixel-difference.js";

function candidate(frame, tint = frame, shot = "shot") {
  return {
    frame,
    shot,
    digest: String(tint),
    colors: new Uint8Array(12 * 12 * 4).fill(tint),
  };
}

test("suggestions prioritize measured visual signals, even on identical pixels, without expanding the frame budget", () => {
  const samples = Array.from({ length: 48 }, (_, i) => candidate(i, 10));
  const codes = [
    "near_white",
    "near_black",
    "solid_color",
    "seek_mismatch",
    "caption_unchanged",
    "motion_pulse",
    "motion_hold",
    "text_small",
  ];
  const warnings = codes.map((code, i) => ({
    frame: i + 1,
    shot: "shot",
    code,
  }));
  warnings.push(
    { frame: 2, shot: "shot", code: "near_black" },
    { frame: 2, shot: "shot", code: "audio_silence" },
    { frame: 1, shot: "missing", code: "caption_unchanged" },
    { frame: 50, shot: "shot", code: "text_overlap" },
  );
  const picks = suggestFrames(samples, warnings);
  assert.deepEqual(
    picks.map((p) => p.frame),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    picks.map((p) => p.codes),
    codes.slice(0, 6).map((code) => [code]),
  );
  assert.ok(picks.every((s) => s.reason === "signal"));
  assert.deepEqual(
    suggestFrames([...samples].reverse(), [...warnings].reverse()),
    picks,
  );
  assert.deepEqual(suggestFrames([samples[1]], warnings), [
    { frame: 1, reason: "only", codes: ["near_white"] },
  ]);
  assert.deepEqual(
    suggestFrames(samples, [
      { shot: "shot", frame: 1, code: "repeated_sample" },
    ]),
    [{ frame: 0, reason: "first", codes: [] }],
  );
  const schema = JSON.parse(
    readFileSync(
      new URL(
        "../dist/packages/application/src/suggested-frames-v1.schema.json",
        import.meta.url,
      ),
    ),
  );
  assert.equal(schema.maxItems, picks.length);
  assert.deepEqual(schema.items.required.sort(), Object.keys(picks[0]).sort());
  assert.deepEqual(schema.items.properties.reason.enum, [
    "signal",
    "only",
    "first",
    "last",
    "shot",
    "variation",
  ]);
});

test("frame choice spans shots and endpoints, then separates visible compositions with deterministic ties", () => {
  const first = candidate(0, 0),
    last = candidate(50, 0);
  const stripe = (vertical, alpha = 255) => {
    const pic = new PNG({ width: 23, height: 31 });
    for (let y = 0; y < pic.height; y++)
      for (let x = 0; x < pic.width; x++) {
        const white = vertical ? x < 11 : y < 15;
        const i = 4 * (y * pic.width + x);
        pic.data.fill(white ? 255 : 0, i, i + 3);
        pic.data[i + 3] = alpha;
      }
    return frameColors(pic);
  };
  assert.deepEqual(stripe(true, 0), stripe(false, 0));
  assert.notDeepEqual(stripe(true), stripe(false));
  const one = new PNG({ width: 1, height: 1 });
  one.data.set([255, 64, 0, 128]);
  assert.deepEqual([...frameColors(one).slice(0, 4)], [128, 32, 0, 128]);
  const horizontal = { ...candidate(2), colors: stripe(false) };
  const vertical = { ...candidate(3), colors: stripe(true) };
  const same = { ...candidate(4), colors: stripe(true) };
  const pick = suggestFrames([first, horizontal, vertical, same, last], []);
  assert.deepEqual(
    pick.map((p) => [p.frame, p.reason]),
    [
      [0, "first"],
      [2, "variation"],
      [4, "variation"],
    ],
  );
  const shots = [
    first,
    candidate(4, 100),
    candidate(7, 100, "rare"),
    candidate(23, 40),
    candidate(24, 40),
    candidate(25, 255),
  ];
  const spread = suggestFrames(shots, []);
  assert.deepEqual(
    spread.map((s) => [s.frame, s.reason]),
    [
      [0, "first"],
      [7, "shot"],
      [23, "variation"],
      [25, "last"],
    ],
  );
  const late = suggestFrames(
    shots,
    [23, 24, 25].map((frame) => ({
      frame,
      shot: "shot",
      code: "caption_unchanged",
    })),
  );
  assert.equal(late.at(-1).frame, 25);
  assert.equal(late.at(-1).reason, "signal");
});

test("a small local event and well-spaced samples take priority over similar neighboring views", () => {
  const from = candidate(0, 0);
  const to = candidate(100, 255);
  const flag = candidate(50, 1, "event");
  // A bright patch in one corner on an otherwise dark screen.
  flag.colors.fill(240, 0, 12);
  const flat = candidate(52, 25, "event");
  // Four visual signals leave two slots for endpoints. With three, the
  // last free slot compares a local change to a much broader tint shift.
  const crowded = [candidate(5, 5), candidate(6, 6), candidate(7, 7)];
  const codes = ["motion_pulse", "text_clipped", "text_small"];
  const signals = crowded.map((s, i) => ({
    frame: s.frame,
    shot: s.shot,
    code: codes[i],
  }));
  const choices = suggestFrames([from, flag, flat, ...crowded, to], signals);
  assert.deepEqual(
    choices.map((s) => s.frame),
    [0, 5, 6, 7, 50, 100],
  );
  const adjacent = candidate(8, 105, "event");
  const later = candidate(55, 85, "event");
  const spaced = suggestFrames(
    [from, adjacent, later, ...crowded, to],
    signals,
  );
  assert.deepEqual(
    spaced.map((s) => s.frame),
    [0, 5, 6, 7, 55, 100],
  );
});

function sequence(count, duration = 7) {
  const p = parseProject({
    schemaVersion: 2,
    width: 255,
    height: 143,
    fps: { numerator: 30000, denominator: 1001 },
    durationFrames: count * duration,
    scenes: [
      {
        id: "card",
        kind: "html",
        entry: "card.html",
        durationFrames: duration,
      },
    ],
    shots: Array.from({ length: count }, (_, i) => ({
      id: "s" + i,
      scene: "card",
      sourceStartFrame: 0,
      startFrame: i * duration,
      endFrame: (i + 1) * duration,
    })),
  });
  return p;
}
const plan = (p, manual = [], opts = {}, focus) =>
  reviewPlan(reviewLayout({ project: p }), manual, opts, [p], focus);

test("long reviews preserve manual samples, inspect the target cut and account for every missing frame", () => {
  assert.deepEqual(plan(sequence(2, 6), [1, 1]).frames, [0, 1, 3, 5, 6, 9, 11]);
  assert.deepEqual(plan(sequence(2, 6), [1, 1]).sampling.gaps, [
    { startFrame: 2, endFrame: 3 },
    { startFrame: 4, endFrame: 5 },
    { startFrame: 7, endFrame: 9 },
    { startFrame: 10, endFrame: 11 },
  ]);
  for (const count of [1, 2, 16, 17, 32, 50, 79, 200])
    for (const duration of [1, 2, 3, 8]) {
      const p = sequence(count, duration);
      const mid = Math.floor(count / 2);
      const wanted = [
        p.durationFrames - 1,
        0,
        Math.floor(p.durationFrames * 0.27),
      ];
      const result = plan(p, wanted, {}, "s" + mid),
        { frames, sampling } = result;
      assert.ok(frames.length <= 48);
      assert.deepEqual(
        frames,
        [...new Set(frames)].sort((a, b) => a - b),
      );
      for (const n of wanted) assert.ok(frames.includes(n));
      assert.equal(sampling.fullTimeline, frames.length === p.durationFrames);
      const covered = p.shots.filter((s) =>
        frames.some((f) => f >= s.startFrame && f < s.endFrame),
      );
      assert.equal(sampling.sampledShots, covered.length);
      const unseen = p.shots.find((s) => !covered.includes(s));
      assert.deepEqual(
        sampling.firstUnseenShot,
        unseen && {
          id: unseen.id,
          startFrame: unseen.startFrame,
          endFrame: unseen.endFrame,
        },
      );
      if (count <= 32) assert.equal(sampling.sampledShots, count);
      if (count > 16 && duration >= 3)
        for (const n of [
          mid * duration - 1,
          mid * duration,
          mid * duration + Math.floor(duration / 2),
          (mid + 1) * duration - 1,
          (mid + 1) * duration,
        ])
          assert.ok(frames.includes(n), String(n));
      const expectedGaps = Array.from(
        { length: p.durationFrames },
        (_, i) => i,
      ).filter((i) => !frames.includes(i));
      assert.deepEqual(
        sampling.gaps.flatMap((g) =>
          Array.from(
            { length: g.endFrame - g.startFrame },
            (_, i) => i + g.startFrame,
          ),
        ),
        expectedGaps,
      );
      assert.deepEqual(plan(p, wanted.toReversed(), {}, "s" + mid), result);
    }
  assert.deepEqual(spread([5, 6, 7, 8, 9], 2), [5, 9]);
  assert.deepEqual(spread([5, 6, 7, 8, 9], 1), [7]);
  assert.deepEqual(spread([], 1), []);
  const p = sequence(80);
  const many = Array.from({ length: 48 }, (_, i) => i + 9);
  assert.deepEqual(plan(p, many).frames, many);
  assert.throws(() => plan(p, [...many, 0]), { code: "REVIEW_LIMIT" });
});
test("ranges inspect exactly the requested frames without supplementing captions or transitions", () => {
  const base = sequence(40, 10);
  const p = parseProject({
    ...base,
    shots: base.shots.map((s, i) =>
      i === 1 ? { ...s, transition: { kind: "fade", frames: 7 } } : s,
    ),
    captions: [
      {
        id: "cn",
        mode: "overlay",
        cues: [{ startFrame: 12, endFrame: 17, text: "峰值" }],
      },
    ],
  });
  const { frames, sampling, coverage } = plan(p, [], { start: 49, end: 97 });
  assert.equal(frames.length, 48);
  assert.equal(sampling.mode, "range");
  assert.equal(sampling.complete, true);
  assert.equal(sampling.fullTimeline, false);
  assert.equal(sampling.adjacentPairs, 47);
  assert.equal(coverage[0].sampledPlacements, 0);
  assert.deepEqual(sampling.gaps, [
    { startFrame: 0, endFrame: 49 },
    { startFrame: 97, endFrame: 400 },
  ]);
  assert.deepEqual(plan(p, [], { start: 399, end: 400 }).frames, [399]);
  for (const opts of [
    { start: 1 },
    { end: 2 },
    { start: 1, end: 1 },
    { start: -1, end: 1 },
    { start: 1.5, end: 3 },
    { start: 1, end: 50 },
    { start: 399, end: 401 },
    { start: NaN, end: 3 },
  ]) {
    assert.throws(() => plan(p, [], opts), { code: "REVIEW_RANGE" });
  }
  assert.throws(() => plan(p, [1], { start: 1, end: 4 }), {
    code: "REVIEW_RANGE",
  });
  assert.throws(() => plan(p, [400]), { code: "REVIEW_RANGE" });
  const still = parseProject({
    ...p,
    outputs: [
      {
        kind: "image",
        id: "cover",
        frame: 123,
        width: p.width,
        height: p.height,
      },
    ],
    selectedOutput: "cover",
  });
  assert.deepEqual(plan(still).frames, [123]);
  assert.equal(plan(still).sampling.mode, "image");
  assert.equal(plan(still).sampling.complete, true);
  assert.equal(plan(still).sampling.fullTimeline, false);
  assert.deepEqual(plan(still, [], { start: 0, end: 1 }).frames, [0]);
  const huge = sequence(1, Number.MAX_SAFE_INTEGER);
  const end = huge.durationFrames;
  assert.deepEqual(plan(huge, [], { start: end - 2, end }).frames, [
    end - 2,
    end - 1,
  ]);
});

test("exact RGBA deltas survive tiny edits, nonadjacent pixels, identical re-encodes and alpha changes", () => {
  const a = new PNG({ width: 130, height: 71 });
  a.data.fill(255);
  const rgb = PNG.sync.write(a, { colorType: 2 });
  const rgba = PNG.sync.write(a, { colorType: 6 });
  assert.notDeepEqual(rgb, rgba);
  const b = PNG.sync.read(rgb);
  assert.deepEqual(changeImage(a, b).metrics, {
    changedPixels: 0,
    maxChannelDelta: 0,
    changedRatio: 0,
  });
  const tiny = 4 * (69 * 130 + 129);
  b.data[tiny + 3]--;
  const single = changeImage(a, b);
  assert.deepEqual(single.metrics.bounds, {
    x: 129,
    y: 69,
    width: 1,
    height: 1,
  });
  assert.equal(single.image.data[tiny], 255);
  assert.ok(single.image.data[0] < 100);
  const hidden = new PNG({ width: 2, height: 1 });
  hidden.data.set([255, 255, 255, 0, 0, 0, 0, 0]);
  const dark = changeImage(hidden, hidden).image.data;
  assert.deepEqual(dark.subarray(0, 4), dark.subarray(4, 8));
  b.data[4 * 2] = 0;
  const both = changeImage(a, b);
  assert.deepEqual(both.metrics, {
    bounds: { x: 2, y: 0, width: 128, height: 70 },
    changedPixels: 2,
    maxChannelDelta: 255,
    changedRatio: 2 / (130 * 71),
  });
  assert.deepEqual(difference(a.data, b.data), {
    changedPixels: 2,
    maxChannelDelta: 255,
  });
  assert.throws(
    () => changeImage(a, new PNG({ width: 71, height: 130 })),
    /dimensions/,
  );
  assert.throws(() => difference(a.data, Buffer.alloc(2)), /RGBA/);
  const list = Array.from(
    { length: 8 },
    (_, i) => Number.MAX_SAFE_INTEGER - 9 + i,
  );
  for (const [w, h] of [
    [130, 71],
    [10000, 1],
    [1, 10000],
    [1, 1],
  ]) {
    const pane = comparisonSheet(w, h, list);
    const img = new PNG({ width: w, height: h });
    img.data.fill(255);
    for (const n of list)
      pane.add(n, img, img, img, true, {
        x: w - 1,
        y: h - 1,
        width: 1,
        height: 1,
      });
    const sheet = PNG.sync.read(pane.png());
    assert.ok(sheet.width * sheet.height < 3000000);
    assert.ok(sheet.data.includes(Buffer.from([106, 241, 219, 255])));
  }
});
