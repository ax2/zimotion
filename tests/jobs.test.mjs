import assert from "node:assert/strict";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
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
import { loadDemo } from "../scripts/fixtures.mjs";

const source = fileURLToPath(
  new URL("../examples/m0/html.zim", import.meta.url),
);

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
