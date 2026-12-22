import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { tally } from "../scripts/authoring-ballot.mjs";

const batch = randomUUID();
const audit = {
  schemaVersion: 1,
  batch,
  routes: ["before", "after"],
  records: [
    { number: 1, entries: [{ label: "B" }, { label: "A" }] },
    { number: 2, entries: [{ label: "A" }, { label: "A" }] },
    { number: 3, entries: [{ status: "failed" }, { label: "A" }] },
    { number: 4, entries: [{ label: "A" }, { label: "B" }] },
  ],
};
const ballot = (answers) => ({
  schemaVersion: 1,
  batch,
  ballot: randomUUID(),
  answers,
});
const answer = (number, label, ratings) => ({ number, label, ratings });

test("paired results use only distinct versions rated on the same criterion by the same reviewer", () => {
  const one = ballot([
    answer(1, "A", { visual: 5, watch: 4 }),
    answer(1, "B", { visual: 2 }),
    answer(2, "A", { visual: 3 }),
    answer(4, "B", { motion: 3 }),
  ]);
  const two = ballot([
    answer(1, "B", { watch: 4 }),
    answer(3, "A", { visual: 4 }),
    answer(4, "A", { visual: 5, motion: 2 }),
    answer(4, "B", { visual: 2, motion: 2 }),
  ]);
  const result = tally(audit, [one, two]);
  assert.equal(result.ballots, 2);
  assert.deepEqual(result.ratings[0].scores.visual, { n: 3, mean: 10 / 3 });
  assert.deepEqual(result.ratings[1].scores.visual, { n: 4, mean: 3.5 });
  const { paired, ...counts } = result.pairs[0];
  assert.deepEqual(counts, {
    left: "before",
    right: "after",
    distinct: 2,
    same: 1,
    missing: 1,
  });
  assert.deepEqual(paired.visual, { n: 2, left: 1, tie: 0, right: 1 });
  assert.deepEqual(paired.motion, { n: 1, left: 0, tie: 1, right: 0 });
  assert.equal(paired.watch.n, 0);
  assert.deepEqual(tally(audit, []).ratings[0].scores.visual, {
    n: 0,
    mean: null,
  });
});

test("ballots cannot be replayed, crossed between batches, or padded with invented options", () => {
  const a = answer(1, "A", { visual: 4 });
  const b = ballot([a]);
  assert.throws(
    () => tally(audit, [b, structuredClone(b)]),
    /duplicate ballot/,
  );
  assert.throws(() => tally(audit, [{ ...b, batch: randomUUID() }]), /foreign/);
  for (const entries of [
    [a, a],
    [{ ...a, label: "D" }],
    [answer(3, "B", {})],
    [answer(1, "B", { motion: 5.5 })],
    [answer(1, "B", { typo: 3 })],
    [{ ...a, recall: "x".repeat(801) }],
  ]) {
    assert.throws(() => tally(audit, [ballot(entries)]));
  }
});

test("trial input keeps incomplete routes, limits file access and preserves previous output on errors", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zm-eval-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = fileURLToPath(
    new URL("../scripts/authoring-trial.mjs", import.meta.url),
  );
  const file = join(root, "trial.json"),
    dest = join(root, "out");
  const item = {
    id: "case",
    source: "Text",
    instruction: "Instruction",
    entries: [
      { status: "unsupported", reason: "No compatible input" },
      { status: "failed", reason: "Interrupted", elapsedMs: 200, costUsd: 0 },
    ],
  };
  async function pack(entries) {
    await writeFile(
      file,
      JSON.stringify({
        schemaVersion: 1,
        method: "Private note",
        routes: ["v1", "v2"],
        cases: [{ ...item, entries }],
      }),
    );
    const { stdout } = await promisify(execFile)(process.execPath, [
      script,
      "prepare",
      file,
      dest,
    ]);
    return JSON.parse(stdout);
  }
  const report = await pack(item.entries);
  assert.equal(report.cases, 1);
  assert.equal(report.cuts, 0);
  assert.equal(report.results[0].unsupported, 1);
  assert.deepEqual(report.results[0].costUsd, { known: 0, total: null });
  assert.equal(report.results[1].failed, 1);
  assert.deepEqual(report.results[1].costUsd, { known: 1, total: 0 });
  assert.doesNotMatch(
    await readFile(report.index, "utf8"),
    /Private note|No compatible input/,
  );
  const old = await readdir(dest);
  const [first] = item.entries;
  const entry = {
    status: "complete",
    variant: "film",
    report: "../production.json",
  };
  for (const invalid of [
    [first],
    [first, { status: "reused", from: "v1" }],
    [first, { ...entry, costUsd: -1 }],
    [first, entry],
    [first, { ...entry, report: "C:/outside/production.json" }],
    [first, { ...entry, variant: "../clip" }],
  ]) {
    await assert.rejects(pack(invalid));
    assert.deepEqual(await readdir(dest), old);
  }
});
