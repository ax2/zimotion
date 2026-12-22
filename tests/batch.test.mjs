import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { batchRows } from "../dist/packages/application/src/batch-records.js";
import {
  createBatch,
  executeBatch,
} from "../dist/packages/application/src/batch.js";
import {
  initProject,
  checkBatch,
  batchStatus,
  cancelBatch,
  waitForBatch,
} from "../dist/packages/application/src/v1.js";
import { parseProject } from "../dist/packages/core/src/index.js";
import { connect } from "./mcp-client.mjs";
import base from "../packages/application/templates/program.zim/zimotion.json" with { type: "json" };
const project = parseProject({
  ...base,
  inputs: { id: "sku", title: "base", count: 4, on: false, ink: "#fa3200" },
  controls: {
    count: { type: "range", min: 0, max: 6, step: 0.5 },
    ink: { type: "color" },
  },
});
const table = (csv) => batchRows({ project }, csv, true);
const csv =
  '@id,id,title,count,on,ink\r\nwest,001,"line 1, ""hello""\r\nline 2",+3,true,#00aa44\r\n,,,"0",false,\r\neast,46,"",2.5e0,,';
const exec = promisify(execFile);
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zi-batch-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const dir = join(root, "p.zim");
  await initProject(dir, "page", { controls: true });
  return { root, dir, file: join(root, "rows.csv"), output: join(root, "out") };
}
test("CSV distinguishes omitted, empty, numeric and quoted text and retains logical record numbers", () => {
  const accepted = table(csv.replace("+3", "3"));
  assert.equal(accepted.issueCount, 0);
  assert.deepEqual(accepted.rows, [
    {
      id: "west",
      inputs: {
        id: "001",
        title: 'line 1, "hello"\r\nline 2',
        count: 3,
        on: true,
        ink: "#00aa44",
      },
    },
    { id: "row-0002", inputs: { count: 0, on: false } },
    { id: "east", inputs: { id: "46", title: "", count: 2.5 } },
  ]);
  assert.deepEqual(
    table("title\n=1+2\n  带空格  ").rows.map((r) => r.inputs.title),
    ["=1+2", "  带空格  "],
  );
  const errors = table(
    "@id,count,on,ink\na,7,1,#abc\na,4.2,true,#bcaa11\naux,4,0\n../a,,true,#00ff00",
  );
  for (const [row, field] of [
    [1, "count"],
    [1, "on"],
    [1, "ink"],
    [2, "@id"],
    [2, "count"],
    [3, "record"],
    [3, "@id"],
    [3, "on"],
    [4, "@id"],
  ])
    assert.ok(errors.issues.some((e) => e.row === row && e.field === field));
  for (const bad of [
    "+2",
    "03",
    "1e999",
    "1e-999",
    "Infinity",
    "NaN",
    " 4",
    "4 ",
    "1,0",
    "0x1",
    "9007199254740993",
    '""',
  ])
    assert.ok(table("count\n" + bad).issueCount, bad);
  for (const bad of [
    "",
    "title\n",
    "wrong\n1",
    "title,title\na,b",
    'title\n"unclosed',
    'title\n"a"b',
    'title\na"',
    "title\ra",
    "title\n" + "a\n".repeat(1001),
  ])
    assert.throws(() => table(bad), { code: "BATCH_TABLE" });
  assert.equal(table("title\n" + "ok\n".repeat(1000)).rows.length, 1000);
});
test("record IDs and typed JSON overrides cannot redefine project properties or paths", () => {
  const parse = (rows) => batchRows({ project }, { schemaVersion: 1, rows });
  const result = parse([
    {},
    { inputs: null },
    { id: "con", inputs: { on: "true" } },
    { id: "../other", inputs: { foo: "x" } },
    { id: "row-0001", inputs: { count: 1.25 } },
    { inputs: {}, code: "none" },
    { inputs: { count: Infinity } },
    { inputs: JSON.parse('{"__proto__":true}') },
  ]);
  assert.ok(result.issueCount >= 10);
  assert.equal(
    parse([{ id: "a", inputs: { title: "", on: false, id: "5" } }]).issueCount,
    0,
  );
  assert.equal(
    parse(Array.from({ length: 80 }, () => ({ inputs: { count: 7 } }))).issues
      .length,
    50,
  );
  assert.equal(
    parse(Array.from({ length: 80 }, () => ({ inputs: { count: 7 } })))
      .issueCount,
    80,
  );
  for (const raw of [
    { schemaVersion: 1, rows: [] },
    { schemaVersion: 1, rows: [{ inputs: {} }], url: "x" },
    { schemaVersion: 2, rows: [{}] },
    null,
  ])
    assert.throws(() => batchRows({ project }, raw), { code: "BATCH_TABLE" });
});
test(
  "preflight reports row and column diagnostics, costs and both pins, never executes a scene or submits a bad batch",
  { timeout: 90000 },
  async (t) => {
    const { dir, root, file, output } = await fixture(t);
    const bytes = Buffer.from(
      "\uFEFF@id,title,energy,accent\na,第一条,0,#00AA44\nb,第二条,-1.2,\n",
    );
    await writeFile(file, bytes);
    const opts = { variants: ["portrait", "square"], render: true };
    const result = await checkBatch(dir, file, opts);
    assert.ok(result.valid);
    assert.equal(
      result.recordsSha256,
      createHash("sha256").update(bytes).digest("hex"),
    );
    assert.deepEqual(
      [result.rows, result.total, result.images, result.videos, result.frames],
      [2, 4, 4, 2, 362],
    );
    const opts2 = {
      ...opts,
      baseSha256: result.baseSha256,
      recordsSha256: result.recordsSha256,
    };
    const cli = async (...args) =>
      exec(
        process.execPath,
        ["scripts/zimotion.mjs", "batch-check", dir, file, ...args],
        { windowsHide: true },
      );
    assert.deepEqual(
      JSON.parse(
        (await cli("--variant", "portrait", "--variant", "square", "--render"))
          .stdout,
      ),
      result,
    );
    const client = await connect(root);
    try {
      const args = { project: "p.zim", records: "rows.csv", ...opts2 };
      assert.deepEqual(await client.run("batch_check", args), result);
      assert.deepEqual(await client.run("batch_check", { ...args, crf: 18 }), {
        ...result,
        crf: 18,
      });
      assert.equal(
        JSON.parse((await cli("--render", "--crf", "0")).stdout).crf,
        0,
      );
      await assert.rejects(cli("--render", "--crf", "52"), /crf/);
      await assert.rejects(cli("--render", "--crf", "1.5"), /crf/);
      const data = {
        schemaVersion: 1,
        rows: [{ id: "item-1", inputs: { title: "单条" } }],
      };
      const inline = await client.run("batch_check", {
        project: "p.zim",
        records: data,
      });
      assert.ok(inline.valid);
      assert.equal(inline.frames, 4);
      assert.deepEqual(inline, await checkBatch(dir, data));
      for (const bad of [
        { records: "../other.csv" },
        { recordsSha256: "f".repeat(64) },
        { baseSha256: "e".repeat(64) },
        { variants: ["ghost"] },
      ])
        assert.ok(
          (await client.call("batch_check", { ...args, ...bad })).isError,
        );
      assert.ok(
        (await client.call("batch", { ...args, output: "out", wait: true }))
          .isError,
      );
      await writeFile(file, 'title,energy,accent\n"",3.1,red\nOK,,#6699AA');
      await assert.rejects(checkBatch(dir, file, opts2), {
        code: "RECORDS_STALE",
      });
      const bad = await checkBatch(dir, file);
      assert.equal(bad.valid, false);
      assert.equal(bad.issueCount, 3);
      await assert.rejects(
        cli(),
        (e) => e.code === 1 && JSON.parse(e.stdout).issueCount === 3,
      );
      await assert.rejects(createBatch(dir, file, output), {
        code: "BATCH_INPUT",
      });
      assert.deepEqual((await readdir(root)).sort(), ["p.zim", "rows.csv"]);
      for (const contents of [
        Buffer.from([255, 254, 0]),
        Buffer.alloc(4 * 1024 * 1024 + 1),
      ]) {
        await writeFile(file, contents);
        await assert.rejects(checkBatch(dir, file), { code: "BATCH_TABLE" });
      }
    } finally {
      await client.close();
    }
  },
);
test("batch quality requires a movie and cannot be changed during recovery", async (t) => {
  const { dir, output } = await fixture(t);
  const records = { schemaVersion: 1, rows: [{ inputs: { title: "小雪" } }] };
  for (const options of [
    { crf: 18 },
    { crf: 0, render: true, variants: ["square"] },
    { crf: 52, render: true },
  ])
    await assert.rejects(createBatch(dir, records, output, options), /crf/);
  const settings = { render: true, crf: 0, variants: ["portrait", "square"] };
  const result = await checkBatch(dir, records, settings);
  assert.equal(result.crf, 0);
  assert.equal(result.videos, 1);
  const dirName = await createBatch(dir, records, output, settings);
  assert.equal(batchStatus(dirName).crf, 0);
  const path = join(dirName, "batch.json");
  const def = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...def, crf: "18" }));
  assert.throws(() => batchStatus(dirName), /crf/);
  await writeFile(path, JSON.stringify({ ...def, crf: 18 }));
  const broken = await executeBatch(dirName);
  assert.equal(broken.phase, "failed");
  assert.match(broken.diagnostic, /mismatch: crf/);
  assert.equal(broken.completed, 0);
});

test("queued batches support cancellation through the same durable attempt protocol", async (t) => {
  const { dir, output } = await fixture(t);
  const records = { schemaVersion: 1, rows: [{ inputs: { title: "新标题" } }] };
  await assert.rejects(
    createBatch(dir, records, join(dir, "inside")),
    /outside/,
  );
  const batch = await createBatch(dir, records, output);
  assert.equal(batchStatus(batch).phase, "queued");
  await assert.rejects(waitForBatch(batch, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(cancelBatch(batch).phase, "cancelled");
  assert.equal((await waitForBatch(batch)).attempt, 1);
  assert.equal(cancelBatch(batch).attempt, 1);
  const def = join(batch, "batch.json");
  await writeFile(
    def,
    JSON.stringify({ ...JSON.parse(await readFile(def, "utf8")), rows: 8 }),
  );
  assert.throws(() => batchStatus(batch), /Invalid/);
});
