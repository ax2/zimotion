import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdtemp,
  writeFile,
  readFile,
  readdir,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import {
  parseVideoIndex,
  videoFrameAt,
  videoFrameCount,
} from "../dist/packages/core/src/index.js";
import {
  prepareResources,
  restoreResources,
} from "../dist/packages/application/src/snapshot-resources.js";
import {
  packetTimeline,
  sampleOrdinals,
  videoSegment,
  verifyFrames,
} from "../dist/packages/application/src/video-decode.js";
import {
  createSnapshotJob,
  executeJob,
} from "../dist/packages/application/src/jobs.js";
import {
  importVideo,
  inspectVideo,
  initProject,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import { loadDemo } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";

const data = {
  schemaVersion: 1,
  inputSha256: "e".repeat(64),
  firstFrame: 4,
  width: 80,
  height: 43,
  timeBase: { numerator: 1, denominator: 30000 },
  frames: [-10, 991, 2993, 6997].map((pts, i) => ({
    pts,
    path: "assets/test/f" + i + ".png",
  })),
  endPts: 7998,
  audio: { samples: 12813, path: "assets/test/sound.wav" },
};
const clock = (frame) => ({ frame, fpsNumerator: 30000, fpsDenominator: 1001 });

test("irregular video uses exact source intervals for forward, reverse, delayed and fractional-rate reads", () => {
  const video = parseVideoIndex(data);
  const fps = { numerator: 30000, denominator: 1001 };
  assert.equal(videoFrameCount(video, fps), 8);
  assert.equal(
    videoFrameCount(video, fps, { numerator: 3, denominator: 1 }),
    3,
  );
  assert.equal(videoFrameCount(video, { numerator: 60, denominator: 1 }), 17);
  assert.equal(videoFrameCount(video, { numerator: 24, denominator: 1 }), 7);
  assert.throws(() => videoFrameCount(video, { numerator: 0, denominator: 1 }));
  assert.throws(() =>
    videoFrameCount(
      video,
      { numerator: Number.MAX_SAFE_INTEGER, denominator: 1 },
      { numerator: 1, denominator: Number.MAX_SAFE_INTEGER },
    ),
  );
  const forward = [0, 1, 1, 2, 2, 2, 2, 3],
    reverse = [...forward].reverse();
  for (const n of [
    7,
    2,
    0,
    5,
    3,
    2,
    0,
    1,
    4,
    6,
    8,
    15,
    16,
    12,
    23,
    64,
    Number.MAX_SAFE_INTEGER,
  ]) {
    for (const backward of [false, true]) {
      const reference = backward ? reverse : forward;
      assert.equal(
        videoFrameAt(video, clock(n), { reverse: backward }),
        reference[n],
      );
      assert.equal(
        videoFrameAt(video, clock(n), { reverse: backward, after: "hold" }),
        reference[Math.min(7, n)],
      );
      assert.equal(
        videoFrameAt(video, clock(n), { reverse: backward, after: "loop" }),
        reference[n % 8],
      );
      assert.equal(
        videoFrameAt(video, clock(n), {
          reverse: backward,
          after: "loop",
          startFrame: 2,
          rate: { numerator: 1, denominator: 2 },
        }),
        n < 2 ? undefined : reference[Math.floor((n - 2) / 2) % 8],
      );
      assert.equal(
        videoFrameAt(video, clock(n), {
          reverse: backward,
          after: "loop",
          rate: { numerator: 3, denominator: 1 },
        }),
        reference[Number((BigInt(n) * 3n) % 8n)],
      );
    }
  }
  assert.ok(Object.isFrozen(video.frames) && Object.isFrozen(video.frames[0]));
  for (const bad of [
    { reverse: 0 },
    { after: "clamp" },
    { rate: { numerator: -1, denominator: 1 } },
    { rate: { numerator: 1, denominator: 0 } },
    { startFrame: 0.1 },
  ])
    assert.throws(() => videoFrameAt(video, clock(1), bad));
  assert.throws(() => videoFrameAt(video, clock(-1)));
  for (const patch of [
    { schemaVersion: 2 },
    { inputSha256: "../" },
    { start: 1 },
    { width: 0 },
    { height: NaN },
    { endPts: 6997 },
    { timeBase: { numerator: 1, denominator: 0 } },
    { frames: [] },
    { frames: [...data.frames].reverse() },
    { frames: [data.frames[0], data.frames[0]] },
    { frames: [{ pts: 1, path: "../outside.png" }] },
    { frames: [{ pts: 1, path: "assets/tmp.js" }] },
    { firstFrame: Number.MAX_SAFE_INTEGER },
    { audio: { path: "assets/a.png", samples: 1 } },
  ])
    assert.throws(() => parseVideoIndex({ ...data, ...patch }));
});

test("packet metadata and image checksums reject duplicate timestamps, truncated images and out-of-order decoding", () => {
  const packets =
    "#tb 0: 1/90000\n#media_type 0: video\n#codec_id 0: h264\n#dimensions 0: 80x43\n#sar 0: 1/1\n0, -2, 6000, 900, 50, 0xaaaaaaaa\n0, -1, 0, 3000, 22, 0xaaaaaabb\n0, 0, 3000, 3000, 25, 0xaaaaaaaa\n";
  assert.deepEqual(sampleOrdinals(1), [0]);
  assert.deepEqual(sampleOrdinals(3), [0, 1, 2]);
  assert.deepEqual(sampleOrdinals(150000, [149999, 3, 0]), [0, 3, 149999]);
  assert.deepEqual(sampleOrdinals(17), [0, 2, 4, 6, 8, 10, 12, 14, 16]);
  for (const bad of [
    null,
    [],
    [0, 0],
    [-1],
    [0, 3],
    [1.25],
    ["0"],
    Array(25).fill(1),
  ])
    assert.throws(() => sampleOrdinals(3, bad));
  const stream = packetTimeline(packets);
  const selected = videoSegment(stream, { start: 1, end: 2 });
  assert.equal(selected.endPts, 6000);
  assert.deepEqual(selected.pts, [3000]);
  assert.equal(videoSegment(stream, {}).endPts, 6900);
  assert.throws(() => videoSegment(stream, { start: 2, end: 2 }));
  assert.throws(() => videoSegment(stream, { end: 4 }));
  for (const invalid of [
    packets.replace("6000", "3000"),
    packets.replace("1/1", "2/1"),
    packets.replace("80x43", "99999x99999"),
    packets.replace("h264", "fake"),
    packets.replace("90000", "0"),
  ])
    assert.throws(() => packetTimeline(invalid));
  const rgb = new PNG({ width: 2, height: 1 });
  rgb.data.fill(0);
  rgb.data[0] = 1;
  rgb.data[3] = rgb.data[7] = 255;
  const png = PNG.sync.write(rgb, { colorType: 2, inputHasAlpha: true });
  const log =
    "[Parsed_showinfo_1 @ 0x1] config in time_base: 1/30000, frame_rate: 30/1\n[Parsed_showinfo_1 @ 0x1] n:  0 pts: 1000 pts_time:0.03333 fmt:rgb24 sar:1/1 s:2x1 i:P checksum:00060001 mean:[1]";
  assert.deepEqual(verifyFrames(png, log, selected).frames[0].bytes, png);
  for (const bad of [
    "",
    log.replace("1000", "1001"),
    log.replace("2x1", "1x2"),
    log.replace("00060001", "00070001"),
    log.replace("1/30000", "0/1"),
  ])
    assert.throws(() => verifyFrames(png, bad, selected));
  assert.throws(() =>
    verifyFrames(png.subarray(0, png.length - 2), log, selected),
  );
  assert.throws(() => verifyFrames(Buffer.concat([png, png]), log, selected));
});

test("snapshot resources round trip inline, deduplicate blobs and reject moved or tampered content", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-blob-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const small = new Map([
    ["/scenes/a.js", { contentType: "text/javascript", body: "你好" }],
  ]);
  const inline = prepareResources(small);
  assert.equal(inline.index.storage, undefined);
  assert.equal(
    restoreResources(root, undefined, inline.index.resources)
      .get("/scenes/a.js")
      .body.toString(),
    "你好",
  );
  assert.throws(() => restoreResources(root, "sha256-v2", []), /storage/);
  const block = { contentType: "image/png", body: Buffer.alloc(2300000, 124) };
  const one = prepareResources(
    new Map([["/assets/a.png", block], ["/assets/b.png", block], ...small]),
  );
  assert.equal(one.index.storage, "sha256-v1");
  const { storage, resources } = one.index;
  one.write(root);
  assert.equal((await readdir(join(root, "blobs"))).length, 2);
  const loaded = restoreResources(root, storage, resources);
  assert.deepEqual(loaded.get("/assets/a.png"), block);
  assert.strictEqual(
    loaded.get("/assets/a.png").body,
    loaded.get("/assets/b.png").body,
  );
  const [entry, second] = resources;
  for (const bad of [
    entry,
    { ...second, sha256: "../" + entry.sha256 },
    { ...second, sha256: "0".repeat(64) },
    { ...second, bytes: 1 },
    { ...second, data: "foo" },
    { ...second, contentType: 5 },
  ])
    assert.throws(() => restoreResources(root, storage, [entry, bad]));
  const file = join(root, "blobs", entry.sha256);
  await writeFile(file, Buffer.alloc(block.body.length, 123));
  assert.throws(
    () => restoreResources(root, storage, resources),
    /SHA-256 mismatch/,
  );
  await writeFile(file, "short");
  assert.throws(
    () => restoreResources(root, storage, resources),
    /Missing or invalid/,
  );
  await rm(file);
  assert.throws(
    () => restoreResources(root, storage, resources),
    /Missing or invalid/,
  );
  const other = await mkdtemp(join(root, "other-"));
  await symlink(join(root, "blobs"), join(other, "blobs"), "junction");
  assert.throws(
    () => restoreResources(other, storage, resources),
    /blob directory/,
  );
});

test("a large render job fails with a specific diagnostic before launching the browser if a listed blob changed", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-job-blob-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = await loadDemo("html");
  input.resources.set("/assets/test.bin", {
    contentType: "application/octet-stream",
    body: Buffer.alloc(4194304, 17),
  });
  const job = createSnapshotJob(input, root, 1, true);
  const raw = await readFile(join(job, "snapshot.json"));
  assert.ok(raw.length < 10240);
  const item = JSON.parse(raw).resources.find(
    (entry) => entry.path === "/assets/test.bin",
  );
  const blob = join(job, "blobs", item.sha256);
  await writeFile(blob, Buffer.alloc(item.bytes, 18));
  const result = await executeJob(job, {});
  assert.equal(result.phase, "failed");
  assert.match(result.diagnostic, /SHA-256 mismatch for \/assets\/test.bin/);
  await rm(blob);
  const again = await executeJob(job, {});
  assert.equal(again.phase, "failed");
  assert.equal(again.attempt, 2);
  assert.match(again.diagnostic, /Missing or invalid snapshot blob/);
});

test("video import rejects invalid input, credits, paths and stale or cancelled requests without publishing an output", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-video-input-"));
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  const src = join(root, "input.zim"),
    movie = join(root, "local.mp4"),
    out = join(root, "new.zim");
  await initProject(src, "program");
  await writeFile(movie, "not a clip");
  const options = { id: "local", source: "unit test", license: "MIT" };
  const args = {
    ...options,
    project: src,
    destination: out,
    input: "local.mp4",
  };
  const before = await readdir(root);
  for (const patch of [
    { id: "../x" },
    { id: "con" },
    { id: "" },
    { id: "a".repeat(65) },
    {},
  ])
    await assert.rejects(
      importVideo(src, movie, out, { ...options, ...patch }),
      { code: "VIDEO_IMPORT" },
    );
  for (const patch of [
    { source: "" },
    { license: "\t" },
    { licenseFile: movie },
  ])
    await assert.rejects(
      importVideo(src, movie, out, { ...options, ...patch }),
      { code: "ASSET_IMPORT" },
    );
  await assert.rejects(
    importVideo(src, movie, out, { ...options, baseSha256: "d".repeat(64) }),
    { code: "SOURCE_STALE" },
  );
  await assert.rejects(importVideo(src, movie + ".m3u8", out, options), {
    code: "VIDEO_IMPORT",
  });
  await assert.rejects(
    importVideo(src, movie, join(src, "inside"), options),
    /outside/,
  );
  await assert.rejects(
    importVideo(src, movie, out, { ...options, signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
  for (const patch of [
    { input: "../outside.mp4" },
    { destination: "../escape.zim" },
    { width: 0 },
    { width: 1.5 },
    { audio: "yes" },
    { start: -1 },
    { end: 0 },
  ])
    assert.ok(
      (await client.call("video_import", { ...args, ...patch })).isError,
    );
  await writeFile(movie, "0000ftypbad");
  const stale = {
    inputSha256: "f".repeat(64),
    ffmpeg: join(root, "missing-decoder"),
  };
  await assert.rejects(inspectVideo(movie, join(root, "index.png"), stale), {
    code: "VIDEO_STALE",
  });
  await assert.rejects(importVideo(src, movie, out, { ...options, ...stale }), {
    code: "VIDEO_STALE",
  });
  await assert.rejects(inspectVideo(movie, join(root, "index.html")), {
    code: "VIDEO_IMPORT",
  });
  for (const patch of [{ input: "../other.mp4" }, { output: "../bad.png" }]) {
    const blocked = await client.call("video_info", {
      input: "local.mp4",
      output: "index.png",
      ...patch,
    });
    assert.equal(blocked.structuredContent.code, "WORKSPACE_PATH");
  }
  await assert.rejects(
    importVideo(src, movie, out, {
      ...options,
      ffmpeg: join(root, "missing-decoder"),
    }),
    /FFmpeg is not available/,
  );
  assert.equal((await readProgramSource(src)).project.audio, undefined);
  assert.deepEqual(await readdir(root), before);
});
