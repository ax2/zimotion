import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  experiment,
  describeStudy,
} from "../dist/examples/m1/frame-study.zim/scenes/data.js";

test("frame study uses the twelve published measurements and derives the displayed values", () => {
  const [header, ...lines] = readFileSync(
    new URL("../docs/benchmarks/m0-windows.csv", import.meta.url),
    "utf8",
  )
    .trim()
    .split(/\r?\n/u);
  const keys = header.split(",");
  assert.equal(lines.length, 12);
  const published = lines.map((line) =>
    Object.fromEntries(line.split(",").map((v, i) => [keys[i], Number(v)])),
  );
  const { rows, phases, detail, input, formatTime, savedMs, changeMiB } =
    experiment;
  assert.equal(input.runs.length, published.length);
  for (const [i, row] of input.runs.entries())
    for (const [k, v] of Object.entries(row))
      assert.equal(v, published[i][k], k);
  assert.deepEqual(
    rows.map((r) => formatTime(r.ms)),
    ["2.37", "1.59", "8.44", "6.41"],
  );
  assert.equal(formatTime(savedMs), "2.03");
  assert.equal(Math.round(changeMiB), 207);
  assert.equal(detail.round, 2);
  assert.deepEqual(
    phases.map((p) => p.ms),
    [403.56, 6408.38, 53.76, 967.79],
  );
  assert.equal(formatTime(phases.reduce((s, p) => s + p.ms, 0)), "7.83");
});

test("data edits update values and measured round regardless of input order", () => {
  const input = structuredClone(experiment.input);
  input.timeUnit = "ms";
  input.detailRound = 1;
  input.runs.reverse();
  for (const row of input.runs)
    if (row.height === 1080 && row.workers === 2)
      row.capture_ms = 9000 + row.round;
  const changed = describeStudy(input);
  assert.equal(changed.formatTime(changed.high2.ms), "9002");
  assert.equal(changed.formatTime(changed.savedMs), "-565");
  assert.equal(changed.detail.capture_ms, 9001);
  assert.throws(
    () => describeStudy({ ...input, runs: input.runs.slice(1) }),
    /paired resolutions/,
  );
  assert.throws(
    () => describeStudy({ ...input, runs: [...input.runs, input.runs[0]] }),
    /Duplicate/,
  );
  assert.throws(
    () => describeStudy({ ...input, timeUnit: "minutes" }),
    /timeUnit/,
  );
  assert.throws(
    () => describeStudy({ ...input, detailRound: 4 }),
    /detailRound/,
  );
});
