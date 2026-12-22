import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { createJob } from "../dist/packages/application/src/jobs.js";
import {
  startFrameComparison,
  waitForFrameComparison,
  frameComparisonStatus,
  cancelFrameComparison,
} from "../dist/packages/application/src/v1.js";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const box = { x: 2, y: 1, width: 3, height: 2 };
const sum = async (a, b, out, params) => {
  const ticket = await startFrameComparison(a, b, out, params);
  const status = await waitForFrameComparison(
    ticket.directory,
    AbortSignal.timeout(30000),
  );
  assert.deepEqual(status, frameComparisonStatus(ticket.directory));
  return status;
};

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-compare-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  async function sequence(
    label,
    {
      count = 24,
      numerator = 24,
      denominator = 1,
      edit = false,
      legacy = false,
      width = 7,
      height = 5,
    } = {},
  ) {
    const project = join(root, label);
    await mkdir(project);
    await writeFile(join(project, "art.html"), "<!doctype html><p>unused</p>");
    await writeFile(
      join(project, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 1,
        width,
        height,
        fps: { numerator, denominator },
        durationFrames: count,
        scenes: [
          {
            id: "frame",
            kind: "html",
            entry: "art.html",
            startFrame: 0,
            endFrame: count,
          },
        ],
      }),
    );
    const path = createJob(project, root, 1, true);
    const run = join(path, "attempt-1"),
      folder = join(run, "frames");
    await mkdir(join(run, "result"), { recursive: true });
    await mkdir(folder);
    const hashes = [];
    for (let i = 0; i < count; i++) {
      const p = new PNG({ width, height });
      p.data.fill(230);
      if (edit && i % 2 === 0) {
        // The right and bottom edges and the adjacent row are outside the region.
        for (const [x, y] of [
          [1, 1],
          [5, 2],
          [4, 3],
          [2, 0],
        ])
          p.data[4 * (y * width + x)] = 5;
        if (i === 2 || i === 4) p.data[4 * (width + 2) + 3] = 221;
        if (i === 4) p.data[4 * (width * 2 + 4) + 2] = 228;
      }
      if (edit && i === 3) p.data[4 * (width + 3) + 1] = 229;
      const png = PNG.sync.write(p, { filterType: edit && i === 1 ? 0 : 4 });
      hashes.push(hash(png));
      await writeFile(join(folder, String(i).padStart(6, "0") + ".png"), png);
    }
    const sha = hash(hashes.join("\n"));
    const progress = {
      attempt: 1,
      pid: process.pid,
      phase: "succeeded",
      completed: count,
      retries: 0,
      restored: 0,
    };
    await writeFile(
      join(run, "progress.jsonl"),
      JSON.stringify(progress) + "\n",
    );
    // Embedded paths are intentionally unusable. Only the job directory is trusted.
    const output = {
      frames: "../obsolete",
      chromium: "fixture",
      ...(!legacy && { frameSequence: { sha256: sha } }),
    };
    await writeFile(
      join(run, "result", "decision.json"),
      JSON.stringify({ ...progress, output }),
    );
    return { path, folder, sha };
  }
  return { root, sequence };
}

test("compare-frames separates encoded files from RGBA, keeps canvas bounds and counts runs beyond the sample limit", async (t) => {
  const { root, sequence } = await setup(t);
  const a = await sequence("a"),
    b = await sequence("b", { edit: true, numerator: 48, denominator: 2 });
  const result = await sum(a.path, b.path, root, {
    region: box,
    beforeSha256: a.sha,
    afterSha256: b.sha,
    proof: true,
  });
  assert.equal(result.phase, "succeeded", result.diagnostic);
  assert.equal(result.completed, 24);
  const { differentFiles, full, region } = result.output;
  assert.equal(differentFiles, 14);
  assert.equal(full.changedFrames, 13);
  assert.equal(full.changedPixels, 52);
  assert.equal(full.maxChannelDelta, 225);
  assert.equal(full.rangeCount, 11);
  assert.equal(full.ranges.length, 8);
  assert.deepEqual(full.ranges[1], { startFrame: 2, endFrame: 5 });
  assert.deepEqual(region, {
    changedFrames: 3,
    changedPixels: 4,
    maxChannelDelta: 9,
    firstFrame: 2,
    lastFrame: 4,
    peak: { frame: 4, changedPixels: 2, bounds: box },
    rangeCount: 1,
    ranges: [{ startFrame: 2, endFrame: 5 }],
  });
  const { proof } = result.output;
  assert.equal(proof.frame, 4);
  assert.deepEqual(proof.crop, box);
  const bytes = await readFile(proof.path);
  assert.equal(hash(bytes), proof.sha256);
  assert.ok(PNG.sync.read(bytes).width > 1000);
  const moved = join(root, "relocated");
  await rename(result.directory, moved);
  const copy = frameComparisonStatus(moved);
  assert.equal(hash(await readFile(copy.output.proof.path)), proof.sha256);
  assert.ok(copy.output.proof.path.startsWith(moved));
  const empty = await sum(a.path, b.path, root, {
    region: { x: 0, y: 0, width: 1, height: 1 },
    proof: true,
  });
  assert.equal(empty.output.region.changedFrames, 0);
  assert.equal(empty.output.proof, undefined);
  const same = await sum(a.path, a.path, root);
  assert.equal(same.output.full.changedFrames, 0);
  assert.equal(same.output.full.peak, undefined);
  assert.equal(same.output.region, undefined);
  assert.equal(same.output.full.rangeCount, 0);
  const off = await sum(a.path, b.path, root);
  assert.equal(off.output.proof, undefined);
  const all = await sum(a.path, b.path, root, { proof: true });
  assert.equal(all.output.proof.frame, all.output.full.peak.frame);
  assert.deepEqual(all.output.proof.crop, { x: 0, y: 0, width: 7, height: 5 });
});

test("compare-frames requires valid timing, pins, bounds and intact original frames before publishing results", async (t) => {
  const { root, sequence } = await setup(t);
  const a = await sequence("old", { legacy: true }),
    b = await sequence("new");
  const pin = { beforeSha256: a.sha };
  await assert.rejects(startFrameComparison(a.path, b.path, root), /SHA-256/);
  await assert.rejects(
    startFrameComparison(b.path, b.path, root, { proof: 1 }),
    /boolean/,
  );
  await assert.rejects(
    startFrameComparison(b.path, b.path, root, { afterSha256: "0".repeat(64) }),
    /SHA-256/,
  );
  await assert.rejects(
    startFrameComparison(b.path, b.path, join(b.path, "tries")),
    /outside/,
  );
  for (const region of [
    null,
    {},
    { ...box, x: -1 },
    { ...box, y: 0.5 },
    { ...box, width: 0 },
    { ...box, height: 5 },
    { ...box, x: 6 },
  ]) {
    await assert.rejects(
      startFrameComparison(b.path, b.path, root, { region }),
      /region/,
    );
  }
  for (const [k, opts] of Object.entries({
    rate: { numerator: 25 },
    dimensions: { width: 8 },
    duration: { count: 5 },
  })) {
    const other = await sequence(k, opts);
    await assert.rejects(
      startFrameComparison(b.path, other.path, root),
      /Match dimensions/,
    );
  }
  assert.equal((await sum(a.path, b.path, root, pin)).phase, "succeeded");
  const file = join(a.folder, "000022.png"),
    raw = await readFile(file);
  const pixel = PNG.sync.read(raw);
  pixel.data[0]--;
  const fail = async (pattern) => {
    const result = await sum(a.path, b.path, root, pin);
    assert.equal(result.phase, "failed");
    assert.match(result.diagnostic, pattern);
    assert.equal(result.output, undefined);
  };
  await writeFile(file, PNG.sync.write(pixel));
  await fail(/SHA-256/);
  await writeFile(file, Buffer.alloc(35));
  await fail(/Frame 22/);
  await writeFile(file, raw);
  await writeFile(join(a.folder, "000024.png"), raw);
  await fail(/exactly/);
  await rm(join(a.folder, "000024.png"));
  await rm(file);
  await fail(/exactly/);
  const renamed = join(root, "moved");
  await rename(a.folder, renamed);
  await symlink(renamed, a.folder, "junction");
  await assert.rejects(
    startFrameComparison(a.path, b.path, root, pin),
    /ordinary frames/,
  );
});

test("compare-frames supports cancellation without publishing a partial result or changing either source", async (t) => {
  const { root, sequence } = await setup(t);
  const a = await sequence("cancel", { count: 320 });
  const ticket = await startFrameComparison(a.path, a.path, root);
  cancelFrameComparison(ticket.directory);
  const result = await waitForFrameComparison(
    ticket.directory,
    AbortSignal.timeout(30000),
  );
  assert.equal(result.phase, "cancelled");
  assert.equal(result.output, undefined);
  assert.equal((await sum(a.path, a.path, root)).phase, "succeeded");
});
