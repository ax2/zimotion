import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createJob,
  jobStatus,
  cancelJob,
  executeJob,
} from "../dist/packages/application/src/jobs.js";
import { renderSnapshot } from "../dist/packages/application/src/render.js";
import { frameSequence } from "../dist/packages/application/src/frame-sequence.js";
import { loadDemo } from "../scripts/fixtures.mjs";

const source = fileURLToPath(
  new URL("../examples/m0/html.zim", import.meta.url),
);

const hash = (data) => createHash("sha256").update(data).digest("hex");

test("PNG sequence summaries are ordered by frame, stop at cuts and count exact runs", () => {
  const frames = Array.from("aaaaabbbbbbbbbbbccccdddddd", (s) =>
    Buffer.from(s),
  );
  const project = {
    schemaVersion: 2,
    fps: { numerator: 24000, denominator: 1001 },
    durationFrames: frames.length,
    shots: [
      { id: "one", startFrame: 0, endFrame: 10 },
      { id: "two", startFrame: 10, endFrame: frames.length },
    ],
  };
  const indices = frames.map((_, i) => i);
  const expected = {
    sha256: hash(frames.map(hash).join("\n")),
    holdThresholdFrames: 5,
    holdCount: 4,
    heldFrames: 22,
    longestHolds: [
      { shot: "two", startFrame: 10, endFrame: 16 },
      { shot: "two", startFrame: 20, endFrame: 26 },
      { shot: "one", startFrame: 0, endFrame: 5 },
      { shot: "one", startFrame: 5, endFrame: 10 },
    ],
  };
  for (const order of [
    indices,
    indices.toReversed(),
    [...indices.slice(1), 0],
    indices.toSorted((a, b) => (a % 7) - (b % 7)),
  ]) {
    const seq = frameSequence(project);
    for (const i of order) seq.add(i, frames[i]);
    assert.deepEqual(seq.finish(), expected);
  }
  const edited = frameSequence(project);
  frames.forEach((b, i) => edited.add(i, i === 2 ? Buffer.from("A") : b));
  const result = edited.finish();
  assert.notEqual(result.sha256, expected.sha256);
  assert.equal(result.holdCount, 3);
  assert.equal(result.heldFrames, 17);
});

test("PNG holds keep eight longest examples with exact totals at low fps; holes or duplicates cannot publish", () => {
  const project = {
    schemaVersion: 1,
    fps: { numerator: 12, denominator: 1 },
    durationFrames: 36,
    scenes: [{ id: "long", startFrame: 0, endFrame: 36 }],
  };
  const seq = frameSequence(project);
  for (let i = 0; i < 36; i++)
    seq.add(i, Buffer.of(Math.min(10, Math.floor(i / 3))));
  const summary = seq.finish();
  assert.equal(summary.holdThresholdFrames, 3);
  assert.equal(summary.holdCount, 11);
  assert.equal(summary.heldFrames, 36);
  assert.deepEqual(
    summary.longestHolds.map((s) => s.startFrame),
    [30, 0, 3, 6, 9, 12, 15, 18],
  );
  const partial = frameSequence(project);
  const one = Buffer.from("png");
  partial.add(0, one);
  partial.add(2, one);
  for (const i of [-1, 0, 1.5, 2, 36])
    assert.throws(() => partial.add(i, one), /Unexpected frame/);
  assert.throws(() => partial.finish(), /Missing frames/);
  const still = frameSequence({
    ...project,
    durationFrames: 1,
    scenes: [{ id: "still", startFrame: 0, endFrame: 1 }],
  });
  still.add(0, one);
  assert.deepEqual(still.finish(), {
    sha256: hash(hash(one)),
    holdThresholdFrames: 3,
    holdCount: 0,
    heldFrames: 0,
    longestHolds: [],
  });
});

test("jobs reject nested outputs, invalid worker counts and a changed snapshot", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "zimotion-job-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  assert.throws(() => createJob(source, join(source, "nested")), /outside/);
  assert.throws(() => createJob(source, temp, 3), /workers/);
  const dir = createJob(source, temp);
  assert.equal(jobStatus(dir).phase, "queued");
  assert.equal(cancelJob(dir).phase, "cancelled");
  await appendFile(join(dir, "attempt-1", "progress.jsonl"), '{"phase":');
  assert.equal(jobStatus(dir).phase, "cancelled");
  await writeFile(join(dir, "snapshot.json"), "{}");
  const result = await executeJob(dir, {
    browser: {},
    checkpoints: assert.fail,
  });
  assert.equal(result.phase, "failed");
  assert.equal(result.attempt, 2);
  assert.match(result.diagnostic, /SHA-256/);
  assert.equal(result.output, undefined);
});

test("MP4 quality is optional, pinned to the job and rejected before launching invalid renders", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "zimotion-crf-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const crf of [null, "18", true, -1, 18.25, 52, Infinity, NaN])
    assert.throws(() => createJob(source, temp, 1, false, { crf }), /crf/);
  assert.throws(() => createJob(source, temp, 1, true, { crf: 0 }), /MP4/);
  const snap = await loadDemo("html");
  await assert.rejects(
    renderSnapshot(
      snap,
      { browser: {}, frames: join(temp, "frames"), crf: 18 },
      assert.fail,
    ),
    /MP4/,
  );
  assert.deepEqual(await readdir(temp), []);
  const old = createJob(source, temp);
  const { snapshotSha256 } = jobStatus(old);
  assert.ok(!("crf" in jobStatus(old)));
  assert.ok(
    !("crf" in JSON.parse(await readFile(join(old, "snapshot.json"), "utf8"))),
  );
  assert.equal(
    jobStatus(createJob(source, temp, 2, true)).snapshotSha256,
    snapshotSha256,
  );
  for (const crf of [0, 51]) {
    const dir = createJob(source, temp, 1, false, { crf });
    const state = jobStatus(dir);
    assert.equal(state.crf, crf);
    assert.notEqual(state.snapshotSha256, snapshotSha256);
    assert.equal(
      JSON.parse(await readFile(join(dir, "snapshot.json"), "utf8")).crf,
      crf,
    );
    const path = join(dir, "job.json");
    const def = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...def, crf: -1 }));
    assert.throws(() => jobStatus(dir), /crf/);
    await writeFile(path, JSON.stringify({ ...def, crf: 17 }));
    const result = await executeJob(dir, {
      browser: {},
      checkpoints: assert.fail,
    });
    assert.equal(result.phase, "failed");
    assert.match(result.diagnostic, /snapshot/);
    assert.equal(result.completed, 0);
  }
});

test("the scheduler replaces a disconnected browser once and closes every worker", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "zimotion-scheduler-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const snapshot = await loadDemo("html");
  let starts, closes, retries;
  const options = {
    frames: temp,
    browser: {},
    workers: 2,
    onRetry: () => retries++,
  };
  for (const scenario of [
    "disconnected",
    "repeated disconnect",
    "scene error",
  ]) {
    starts = closes = retries = 0;
    const create = async () => {
      const id = ++starts;
      const fails = scenario === "repeated disconnect" || id === 1;
      return {
        chromiumVersion: "test",
        isConnected: () => scenario === "scene error" || !fails,
        async capture() {
          if (fails) throw new Error(scenario);
          return Buffer.from("image");
        },
        async close() {
          closes++;
        },
      };
    };
    const execution = renderSnapshot(snapshot, options, create);
    if (scenario === "disconnected") {
      await execution;
      assert.equal(starts, 3);
      assert.equal(retries, 1);
    } else {
      await assert.rejects(execution, new RegExp(scenario));
      if (scenario === "scene error") assert.equal(retries, 0);
      else assert.ok(retries >= 1 && retries <= 2);
    }
    assert.equal(closes, starts, scenario);
  }
});
