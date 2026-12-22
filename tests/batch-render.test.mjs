import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { connect } from "./mcp-client.mjs";
import {
  createBatch,
  executeBatch,
} from "../dist/packages/application/src/batch.js";
import {
  initProject,
  checkBatch,
  batchStatus,
  cancelBatch,
  startBatch,
  resumeBatch,
  waitForBatch,
  snapshotProject,
} from "../dist/packages/application/src/v1.js";
const exec = promisify(execFile);
const cli = async (args, extras = {}) =>
  JSON.parse(
    (
      await exec(process.execPath, ["scripts/zimotion.mjs", ...args], {
        windowsHide: true,
        ...extras,
      })
    ).stdout,
  );
const digest = async (file) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const table = {
  schemaVersion: 1,
  rows: [
    { id: "spring", inputs: { title: "春", accent: "#00ac39" } },
    { id: "fall", inputs: { title: "秋", accent: "#e25912", energy: 0.5 } },
  ],
};
async function setup(t, template = "page", duration = 7) {
  const root = await mkdtemp(join(tmpdir(), "zi-batch-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "project.zim"),
    file = join(root, "records.csv"),
    dest = join(root, "out");
  await initProject(dir, template, { controls: true });
  const path = join(dir, "zimotion.json"),
    p = await json(path);
  p.durationFrames =
    p.scenes[0].durationFrames =
    p.shots[0].endFrame =
      duration;
  p.fps = { numerator: 24000, denominator: 1001 };
  p.outputs = [
    { id: "print", kind: "image", width: 391, height: 223, frame: 2 },
    { id: "movie", kind: "video", width: 180, height: 244, frame: 4 },
  ];
  await writeFile(path, JSON.stringify(p));
  await writeFile(
    file,
    "@id,title,accent,energy\nspring,春,#00ac39,\nfall,秋,#e25912,0.5\n",
  );
  return { root, dir, file, dest };
}
async function receipt(status) {
  const report = await json(status.report);
  assert.equal(report.crf, status.crf);
  const root = dirname(status.report);
  assert.equal(report.items.length, status.total);
  const entries = [];
  for (const item of report.items) {
    const data = await json(join(root, item.data));
    if (item.error) {
      assert.equal(item.image, undefined);
      continue;
    }
    const image = join(root, item.image.path);
    const png = PNG.sync.read(await readFile(image));
    assert.deepEqual([png.width, png.height], [item.width, item.height]);
    assert.equal(item.image.sha256, await digest(image));
    if (item.movie)
      assert.equal(
        item.movie.sha256,
        await digest(join(root, item.movie.path)),
      );
    entries.push({ ...item, data, image });
  }
  return entries;
}
test(
  "an MCP batch pins the CSV, recovers valid records, recomputes corruption, and delivers mixed images and clips after the source goes away",
  { timeout: 160000 },
  async (t) => {
    const { dir, root, file, dest } = await setup(t);
    const { baseSha256, recordsSha256 } = await checkBatch(dir, file);
    const known = await snapshotProject(
      dir,
      join(root, "expected.png"),
      4,
      process.env.ZIMOTION_CHROMIUM
        ? { executablePath: process.env.ZIMOTION_CHROMIUM }
        : {},
      { inputs: table.rows[1].inputs, variant: "movie", baseSha256 },
    );
    const start = await cli(
      [
        "batch",
        dir,
        file,
        dest,
        "--render",
        "--crf",
        "18",
        "--workers",
        "2",
        "--records-sha256",
        recordsSha256,
        "--base-sha256",
        baseSha256,
      ],
      {
        env: { ...process.env, ZIMOTION_FFMPEG: join(root, "missing-ffmpeg") },
      },
    );
    assert.equal(start.kind, "batch");
    assert.equal(start.crf, 18);
    assert.equal(start.total, 4);
    const failed = await waitForBatch(start.directory);
    assert.equal(failed.phase, "failed");
    assert.equal(failed.completed, 2);
    assert.equal(failed.failed, 2);
    const first = await receipt(failed);
    assert.equal(first[0].data.energy, 1);
    assert.equal(first[1].data.energy, 0.5);
    assert.notEqual(await digest(first[0].image), await digest(first[1].image));
    await writeFile(first[0].image, "deliberately damaged");
    await rename(dir, join(root, "moved.zim"));
    await rename(file, join(root, "moved.csv"));
    const client = await connect(root);
    try {
      const { directory } = start;
      const current = await client.run("jobs", { action: "status", directory });
      assert.equal(current.attempt, 1);
      const resumed = await client.run("jobs", { action: "resume", directory });
      assert.equal(resumed.id, failed.id);
      assert.equal(resumed.attempt, 2);
      const ready = await cli(["jobs", "wait", directory]);
      assert.equal(ready.phase, "succeeded", ready.diagnostic);
      assert.equal(ready.completed, 4);
      assert.equal(ready.restored, 1);
      assert.equal(ready.crf, 18);
      const good = await receipt(ready);
      assert.equal(good.filter((i) => i.movie).length, 2);
      assert.equal(good[0].restoredFrom, undefined);
      assert.equal(good[2].restoredFrom, 1);
      assert.equal(await digest(good[2].image), await digest(first[1].image));
      assert.equal(
        await readFile(first[0].image, "utf8"),
        "deliberately damaged",
      );
      assert.equal(await digest(good[3].image), await digest(known.path));
      assert.equal(ready.baseSha256, baseSha256);
      assert.equal(ready.recordsSha256, recordsSha256);
      await assert.rejects(resumeBatch(directory), /succeeded/);
      const browser = await chromium.launch(
        process.env.ZIMOTION_CHROMIUM
          ? { executablePath: process.env.ZIMOTION_CHROMIUM }
          : { channel: "chromium" },
      );
      try {
        const p = await browser.newPage({
          viewport: { width: 360, height: 700 },
        });
        await p.goto(pathToFileURL(ready.page).href);
        await p.evaluate(() =>
          Promise.all([...document.images].map((i) => i.decode())),
        );
        assert.equal(await p.locator("tbody tr").count(), 4);
        assert.equal(await p.locator("a[href$='.mp4']").count(), 2);
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      } finally {
        await browser.close();
      }
    } finally {
      await client.close();
    }
  },
);

test(
  "a cancelled TypeScript batch resumes completed outputs and checked video frames, with one winner per attempt",
  { timeout: 120000 },
  async (t) => {
    const { dir, dest } = await setup(t, "program", 32);
    const args = { schemaVersion: 1, rows: table.rows.slice(0, 1) };
    const { directory } = await startBatch(dir, args, dest, { render: true });
    const until = Date.now() + 50000;
    let status = batchStatus(directory);
    while (status.phase === "rendering" && Date.now() < until) {
      if (status.completed === 1 && status.current?.frames >= 2) {
        cancelBatch(directory);
        break;
      }
      await pause(30);
      status = batchStatus(directory);
    }
    const stop = await waitForBatch(directory);
    assert.equal(stop.phase, "cancelled", stop.diagnostic);
    assert.equal(stop.completed, 1);
    assert.ok(stop.current.frames >= 2);
    const cache = join(directory, "checkpoints");
    assert.equal((await readdir(cache)).length, 1);
    const results = await Promise.allSettled([
      resumeBatch(directory),
      resumeBatch(directory),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const done = await waitForBatch(directory);
    assert.equal(done.phase, "succeeded", done.diagnostic);
    assert.equal(done.completed, 2);
    assert.equal(done.restored, 1);
    assert.ok(done.restoredFrames >= 2);
    assert.deepEqual(await readdir(cache), []);
    const entries = await receipt(done);
    assert.equal(entries[0].restoredFrom, 1);
    assert.ok(entries[1].movie.bytes > 100);
  },
);
test(
  "failed inputs are isolated while later rows still finish. Recovered outputs respect the runtime epoch and checked snapshot",
  { timeout: 90000 },
  async (t) => {
    const { root, dir, dest } = await setup(t);
    const file = join(dir, "scenes", "main.html");
    const original = await readFile(file, "utf8");
    await writeFile(
      file,
      original.replace(
        "if (!/^#",
        'if(inputs.title === "reject") throw new Error("rejected data");\n      if (!/^#',
      ),
    );
    const records = {
      schemaVersion: 1,
      rows: [{ id: "bad", inputs: { title: "reject" } }, ...table.rows],
    };
    const client = await connect(root);
    let started;
    try {
      started = await client.run("batch", {
        project: "project.zim",
        records,
        output: "out",
        variants: ["print"],
      });
    } finally {
      await client.close();
    }
    const first = await waitForBatch(started.directory);
    assert.equal(first.phase, "failed");
    assert.equal(first.failed, 1);
    assert.equal(first.completed, 2);
    assert.match((await json(first.report)).items[0].error, /rejected data/);
    assert.equal((await receipt(first)).length, 2);
    const res = await cli(["jobs", "resume", first.directory], {
      env: {
        ...process.env,
        ZIMOTION_CACHE_EPOCH: "epoch-revised-" + first.id,
      },
    });
    const after = await waitForBatch(res.directory);
    assert.equal(after.restored, 0);
    assert.equal(after.completed, 2);
    const queued = await createBatch(dir, records, dest);
    await writeFile(join(queued, "snapshot.json"), "{}");
    const failed = await executeBatch(queued);
    assert.equal(failed.phase, "failed");
    assert.equal(failed.completed, 0);
    assert.match(failed.diagnostic, /SHA-256/);
  },
);
test(
  "CLI batch --wait defaults to proofs; no encoder is needed and untrusted text cannot enter HTML",
  { timeout: 90000 },
  async (t) => {
    const { dir, dest, root } = await setup(t, "program");
    const file = join(root, "data.json");
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        rows: [{ inputs: { title: "<script>" } }],
      }),
    );
    const result = await cli(["batch", dir, file, dest, "--wait"], {
      env: { ...process.env, ZIMOTION_FFMPEG: join(root, "absent") },
    });
    assert.equal(result.phase, "succeeded");
    assert.equal(result.completed, 2);
    assert.equal(result.render, false);
    const entries = await receipt(result);
    assert.ok(entries.every((i) => !i.movie && i.data.title === "<script>"));
    assert.doesNotMatch(await readFile(result.page, "utf8"), /<script/iu);
  },
);
