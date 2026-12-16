import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { audioSampleAtFrame } from "../dist/packages/core/src/index.js";
import { resourceUrl } from "../dist/packages/core/src/assets.js";
import { waveHeader } from "../dist/packages/browser/src/audio.js";
import { selectSnapshot } from "../dist/packages/application/src/project.js";
import { motionReview } from "../dist/packages/application/src/motion-review.js";
import { reviewPlan } from "../dist/packages/application/src/review-sampling.js";
import {
  compareAudio,
  checkAudio,
} from "../dist/packages/application/src/audio-review.js";

const fps = { numerator: 30000, denominator: 1001 };
const at = (f) => audioSampleAtFrame(f, fps);
const hash = (b) => createHash("sha256").update(b).digest("hex");
const base = {
  schemaVersion: 2,
  fps,
  width: 320,
  height: 180,
  durationFrames: 75,
  scenes: [
    { id: "program", entry: "index.html", durationFrames: 75, kind: "html" },
  ],
  shots: [
    {
      id: "first",
      startFrame: 0,
      endFrame: 44,
      scene: "program",
      sourceStartFrame: 0,
    },
    {
      id: "final",
      startFrame: 44,
      endFrame: 75,
      scene: "program",
      sourceStartFrame: 44,
    },
  ],
  outputs: [{ id: "poster", kind: "image", frame: 0, width: 200, height: 200 }],
};
function movement(rows, still = false) {
  const r = motionReview(fps, still);
  for (const [frame, value, shot = "a"] of rows) {
    const data = Buffer.from([
      ...(Array.isArray(value) ? value : [value, value, value]),
      255,
    ]);
    r.add({ frame, shot, data, digest: hash(data) });
  }
  return r.finish();
}
test("motion uses only adjacent within-shot frames, identifies one-frame events, peaks and exact holds", () => {
  const rows = [
    [0, 1],
    [1, 255],
    [2, 13],
    [3, 14],
    [4, 23],
    [5, 24],
    [6, 26],
    [7, 223, "b"],
    [8, 26, "b"],
    [11, 26, "b"],
    ...Array.from({ length: 6 }, (_, i) => [13 + i, 20, "b"]),
    [19, 13, "b"],
  ];
  const m = movement(rows);
  assert.equal(m.state, "analyzed");
  assert.deepEqual(m.cuts, [7]);
  assert.equal(m.pairs.length, 13);
  assert.equal(m.pairs[0].meanChange, 254 / 255);
  assert.equal(m.pairs[0].lumaDelta, 254 / 255);
  assert.equal(m.pairs[0].changedRatio, 1);
  assert.deepEqual(
    m.peaks.map((p) => [p.shot, p.to]),
    [
      ["a", 1],
      ["b", 8],
    ],
  );
  assert.deepEqual(m.warnings, [
    { shot: "a", code: "motion_pulse", frame: 1, startFrame: 0, endFrame: 3 },
    { shot: "b", code: "motion_hold", frame: 13, startFrame: 13, endFrame: 19 },
  ]);
  assert.deepEqual(movement(rows, true).pairs, []);
  assert.equal(
    movement([
      [2, 0],
      [4, 255],
    ]).state,
    "no_adjacent_pairs",
  );
  assert.deepEqual(
    movement([
      [0, 0],
      [1, 255],
      [2, 130],
    ]).warnings,
    [],
  );
  assert.deepEqual(
    movement([
      [0, 0],
      [1, 255, "b"],
      [2, 0, "b"],
    ]).warnings,
    [],
  );
  assert.deepEqual(
    movement([
      [0, 0],
      [1, 255],
      [3, 0],
    ]).warnings,
    [],
  );
  assert.equal(
    movement([
      [0, [255, 0, 0]],
      [1, [0, 75, 0]],
      [2, [255, 0, 0]],
    ]).warnings[0].code,
    "motion_pulse",
  );
  assert.equal(
    movement([
      [0, 15],
      [1, 14],
      [2, 15],
    ]).warnings.length,
    0,
  );
  assert.equal(
    movement(Array.from({ length: 6 }, (_, i) => [i, 30])).warnings[0].endFrame,
    6,
  );
});

test("motion selection preserves landmarks and variant scopes without expanding sparse or full-budget requests past 48", () => {
  const anchors = reviewPlan(base, [7], {}, [base]).frames;
  const { frames, sampling } = reviewPlan(base, [7], { motion: true }, [base]);
  assert.ok(anchors.every((f) => frames.includes(f)));
  assert.ok([1, 6, 8, 21, 23, 42, 45, 73].every((f) => frames.includes(f)));
  assert.ok(sampling.adjacentPairs >= 8);
  assert.deepEqual(
    reviewPlan(base, [], { motion: true, start: 6, end: 9 }, [base]).frames,
    [6, 7, 8],
  );
  const full = Array.from({ length: 48 }, (_, i) => i + 2);
  assert.deepEqual(
    reviewPlan(base, full, { motion: true }, [base]).frames,
    full,
  );
  assert.deepEqual(
    reviewPlan({ ...base, selected: base.outputs[0] }, [], { motion: true }, [
      base,
    ]).frames,
    [0],
  );
});
const empty = { project: base, resources: new Map() };
function wave(pcm, gain = 1) {
  const path = "assets/stereo.wav";
  return {
    project: {
      ...base,
      audio: [
        {
          id: "cue",
          startFrame: 0,
          endFrame: 75,
          gain,
          source: { kind: "wav", path },
        },
      ],
    },
    resources: new Map([
      [
        resourceUrl(path),
        {
          contentType: "audio/wav",
          body: Buffer.concat([waveHeader(pcm.length / 4), pcm]),
        },
      ],
    ]),
  };
}
test("fractional FPS addresses clipped, silent, and full-scale stereo samples, including across a block boundary", () => {
  const bytes = Buffer.alloc(at(75) * 4);
  bytes.writeInt16LE(-32768, 1 * 4);
  bytes.writeInt16LE(32767, at(2) * 4 + 2);
  bytes.writeInt16LE(8192, at(57) * 4);
  const meter = checkAudio(wave(bytes), {});
  assert.equal(meter.pcmSha256, hash(bytes));
  assert.equal(meter.peak, 1);
  assert.equal(meter.peakAt.sample, 1);
  assert.equal(meter.clippedSamples, 0);
  assert.equal(meter.silentSamples, at(75) - 3);
  assert.equal(meter.silenceCount, 2);
  assert.deepEqual(meter.warnings[0], {
    code: "audio_silence",
    frame: 2,
    shot: "first",
    sample: at(2) + 1,
    endSample: at(57),
  });
  assert.equal(meter.waveform.length, 120);
  assert.equal(Math.max(...meter.waveform), 1);
  const piece = checkAudio(wave(bytes), { start: 2, end: 48 });
  assert.equal(piece.samples, at(48) - at(2));
  assert.equal(piece.pcmSha256, hash(bytes.subarray(at(2) * 4, at(48) * 4)));
  assert.equal(piece.peakAt.frame, 2);
  assert.equal(piece.peakAt.sample, at(2));
  const loud = checkAudio(wave(bytes, 2), { start: 2, end: 48 });
  assert.equal(loud.clippedSamples, 1);
  assert.equal(loud.firstClipAt.frame, 2);
  assert.equal(loud.firstClipAt.sample, at(2));
  assert.deepEqual(loud.firstClipAt.activeClips, ["cue"]);
  assert.equal(loud.warnings[0].code, "audio_clipping");
  assert.equal(loud.peakBeforeClipping, 65534 / 32768);
  assert.equal(loud.peak, 32767 / 32768);
  const mute = checkAudio(wave(bytes, 0), { start: 4, end: 5 });
  assert.equal(mute.silenceCount, 1);
  assert.equal(mute.silentSamples, mute.samples);
  assert.equal(mute.peakAt, undefined);
  assert.equal(checkAudio(empty, {}).state, "no_track");
  const still = selectSnapshot(wave(bytes), { variant: "poster" });
  assert.equal(checkAudio(still, {}).state, "image");
  assert.equal(compareAudio(still, still, "first", {}).state, "image");
});

test("sample comparison includes the right channel, handles track presence and divides the boundary exactly", () => {
  const u = Buffer.alloc(at(75) * 4),
    v = Buffer.from(u);
  const changes = [at(44) - 1, at(44), at(45) + 4, at(75) - 1];
  for (const i of changes) v.writeInt16LE(-1, i * 4 + 2);
  const all = compareAudio(wave(u), wave(v), "final", {});
  assert.equal(all.trackChange, "none");
  assert.equal(all.verdict, "unexpected_changes");
  assert.equal(all.changedSamples, 4);
  assert.equal(all.targetSamples, 3);
  assert.equal(all.unexpectedSamples, 1);
  assert.deepEqual(all.firstUnexpected, {
    sample: at(44) - 1,
    frame: 43,
    shot: "first",
  });
  assert.deepEqual(all.last, { sample: at(75) - 1, frame: 74, shot: "final" });
  assert.equal(all.after.pcmSha256, hash(v));
  const part = compareAudio(wave(u), wave(v), "final", { start: 44, end: 46 });
  assert.equal(part.first.frame, 44);
  assert.equal(part.changedSamples, 2);
  assert.equal(part.maxChannelDelta, 1);
  assert.equal(part.verdict, "target_only");
  assert.equal(
    compareAudio(wave(v), wave(v), "final", {}).verdict,
    "unchanged",
  );
  assert.equal(compareAudio(empty, empty, "final", {}).state, "no_tracks");
  const silence = compareAudio(empty, wave(u), "final", {});
  assert.equal(silence.verdict, "unchanged");
  assert.equal(silence.trackChange, "added");
  const removed = compareAudio(wave(v), empty, "final", {});
  assert.equal(removed.changedSamples, 4);
  assert.equal(removed.trackChange, "removed");
  assert.equal(removed.after.state, "no_track");
});

test("audio inspection is bounded by both time and mixing work, silence reports keep counts and truncate only the list", () => {
  const program = (tracks, n) => ({
    resources: new Map(),
    project: {
      ...base,
      fps: { numerator: 1, denominator: 1 },
      durationFrames: n,
      shots: [{ ...base.shots[0], endFrame: n }],
      audio: Array.from({ length: tracks }, (_, i) => ({
        id: "t" + i,
        startFrame: 0,
        endFrame: n,
        source: { kind: "tone", frequency: 400 },
      })),
    },
  });
  assert.throws(() => checkAudio(program(1, 601), {}), {
    code: "AUDIO_REVIEW_LIMIT",
  });
  assert.throws(() => checkAudio(program(5, 481), {}), {
    code: "AUDIO_REVIEW_LIMIT",
  });
  assert.equal(
    checkAudio(program(5, 481), { start: 6, end: 7 }).samples,
    48000,
  );
  const long = program(1, 40);
  long.project.audio = Array.from({ length: 20 }, (_, i) => ({
    ...long.project.audio[0],
    id: "a" + i,
    startFrame: 2 * i,
    endFrame: 2 * i + 1,
  }));
  const result = checkAudio(long, {});
  assert.equal(result.silenceCount, 20);
  assert.equal(result.silencesTruncated, true);
  assert.equal(result.warnings.length, 16);
});
