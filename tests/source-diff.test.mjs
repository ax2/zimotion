import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  compareLines,
  lines,
} from "../dist/packages/application/src/source-lines.js";
import {
  compareProgramSources,
  initProject,
  readProgramSource,
  reviseProgram,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";

test("bounded source alignment exactly reconstructs both inputs, including newline differences and repeated lines", () => {
  const values = [
    "",
    "x",
    "x\r",
    "x\n",
    "x\r\n",
    "\n",
    "\r\n",
    "A\nA\nB\nx\nA\n",
    "A\nB\nA\nx\nA\n",
    "\ufeff中\u202e\n\t x\r\nend",
  ];
  for (const left of values)
    for (const right of values)
      for (const cells of [0, 1500000]) {
        const a = lines(left),
          b = lines(right);
        assert.equal(a.join(""), left);
        const result = compareLines(a, b, { cells });
        const original = result.rows.filter((r) => r.type !== "add");
        const revised = result.rows.filter((r) => r.type !== "remove");
        assert.equal(original.map((r) => r.line).join(""), left);
        assert.equal(revised.map((r) => r.line).join(""), right);
        assert.ok(original.every((r, i) => r.before === i + 1));
        assert.ok(revised.every((r, i) => r.after === i + 1));
        assert.ok(
          result.rows
            .filter((r) => r.type === "same")
            .every((r) => a[r.before - 1] === b[r.after - 1]),
        );
      }
  const budget = { cells: 9 };
  const a = ["x", "A"],
    b = ["A", "x"];
  assert.equal(compareLines(a, b, budget).block, false);
  assert.equal(budget.cells, 0);
  assert.ok(compareLines(a, b, budget).block);
});

test("a static comparison of active code and notices agrees across SDK and MCP without embedding excluded data", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-diff-"));
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  const base = join(root, "base.zim"),
    next = join(root, "second.zim");
  await initProject(base, "program");
  const entry = "scenes/main.ts";
  const edit = await readProgramSource(base, entry);
  const code =
    'import {shade} from "./style.js";\nthrow Error("no execution "+shade);\n' +
    edit.text;
  const helper = 'export const shade="#fff";';
  await reviseProgram(
    base,
    {
      schemaVersion: 1,
      baseSha256: edit.baseSha256,
      files: [
        { path: entry, text: code },
        { path: "scenes/style.ts", text: helper },
      ],
    },
    next,
  );
  await writeFile(join(next, "LICENSE"), "no embedding of license bytes");
  await writeFile(join(next, "private.html"), "<p>not an active source</p>");
  const report = await compareProgramSources(
    base,
    next,
    join(root, "review.html"),
  );
  assert.equal(report.baseSha256, edit.baseSha256);
  assert.equal(
    report.revisionSha256,
    (await readProgramSource(next)).baseSha256,
  );
  assert.equal(report.unchanged, 1);
  assert.equal(report.digestOnly, 1);
  assert.deepEqual(
    report.files.map((f) => [f.path, f.status, f.detail.mode]),
    [
      ["LICENSE", "added", "digest"],
      [entry, "modified", "lines"],
      ["scenes/style.ts", "added", "lines"],
    ],
  );
  assert.equal(report.files[1].detail.insertions, 2);
  assert.equal(
    report.files[2].after.sha256,
    createHash("sha256").update(helper).digest("hex"),
  );
  const document = await readFile(report.path, "utf8");
  assert.ok(
    !document.includes("no embedding") &&
      !document.includes("private.html") &&
      !document.includes("not an active"),
  );
  assert.ok(
    document.includes("no execution") && document.includes("scenes/style.ts"),
  );
  const mcp = await client.run("diff", {
    project: "base.zim",
    revision: "second.zim",
    output: "agent.html",
  });
  assert.deepEqual(mcp, { ...report, path: mcp.path });
  assert.equal(await readFile(mcp.path, "utf8"), document);
  const reverse = await compareProgramSources(
    next,
    base,
    join(root, "reverse.html"),
  );
  assert.deepEqual(
    reverse.files.map((f) => f.status),
    ["removed", "modified", "removed"],
  );
  assert.equal(reverse.files[1].detail.deletions, 2);
  await assert.rejects(compareProgramSources(base, next, report.path));
  assert.equal(await readFile(report.path, "utf8"), document);
  for (const path of [
    join(base, "bad.html"),
    join(next, "bad.html"),
    join(root, "bad.js"),
  ])
    await assert.rejects(compareProgramSources(base, next, path));
  const same = await compareProgramSources(base, base, join(root, "same.html"));
  assert.deepEqual(same.files, []);
  assert.equal(same.unchanged, 2);
  assert.equal(
    (
      await client.call("diff", {
        project: "base.zim",
        revision: "second.zim",
        output: "../outside.html",
      })
    ).structuredContent.code,
    "WORKSPACE_PATH",
  );
});

test("line budgets and file size limits are explicit and the report never treats a whole rewrite as a safe no-op", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-comparison-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = join(root, "a"),
    b = join(root, "b"),
    path = "scenes/main.html";
  await initProject(a, "page");
  await initProject(b, "page");
  await writeFile(join(a, path), "a\n".repeat(1300));
  for (const [content, mode, reason] of [
    ["b\n".repeat(1300), "block"],
    ["\n".repeat(24001), "digest", "budget"],
    ["c".repeat(131073), "digest", "size"],
    [Buffer.from([0xff, 0xfe]), "digest", "encoding"],
  ]) {
    await writeFile(join(b, path), content);
    const report = await compareProgramSources(
      a,
      b,
      join(root, (reason ?? mode) + ".html"),
    );
    const detail = report.files[0].detail;
    assert.equal(detail.mode, mode);
    assert.equal(detail.reason, reason);
    if (mode === "block")
      assert.deepEqual([detail.insertions, detail.deletions], [1300, 1300]);
  }
});
