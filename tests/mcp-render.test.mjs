import assert from "node:assert/strict";
import { mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { cancelJob, waitForJob } from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";

async function terminal(client, directory) {
  const deadline = Date.now() + 90000;
  do {
    const status = await client.run("jobs", { action: "status", directory });
    if (!["queued", "rendering", "encoding"].includes(status.phase))
      return status;
    await setTimeout(100);
  } while (Date.now() < deadline);
  assert.fail("Timed out waiting for render job");
}

test(
  "MCP reconnects to a cancelled job and renders the same PNG as preview and inline review",
  { timeout: 150000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-mcp-render-"));
    let client = await connect(root);
    let directory;
    t.after(async () => {
      await client.close();
      if (directory) {
        cancelJob(directory);
        await waitForJob(directory, AbortSignal.timeout(15000));
      }
      await rm(root, { recursive: true, force: true });
    });
    const { directory: project } = await client.run("init", {
      directory: "mixed.zim",
    });
    const preview = await client.run("preview", {
      project,
      output: "review",
      frames: [24, 23],
    });
    assert.deepEqual(preview.frames, [23, 24]);
    const snapshot = await client.call("snapshot", {
      project,
      output: "cut.png",
      frame: 24,
    });
    assert.ok(!snapshot.isError, snapshot.content[0].text);
    const image = snapshot.content[1];
    assert.equal(image.mimeType, "image/png");
    const png = await readFile(snapshot.structuredContent.path);
    assert.deepEqual(Buffer.from(image.data, "base64"), png);
    assert.deepEqual(
      await readFile(join(dirname(preview.page), "frames", "000024.png")),
      png,
    );
    const job = await client.run("render", {
      project,
      output: "jobs",
      workers: 2,
    });
    directory = job.directory;
    assert.equal(job.phase, "rendering");
    assert.equal(job.output, undefined);
    await client.run("jobs", { action: "cancel", directory });
    assert.equal((await terminal(client, directory)).phase, "cancelled");
    await client.close();
    await rename(project, join(root, "moved.zim"));
    client = await connect(root);
    const resumed = await client.run("jobs", { action: "resume", directory });
    assert.equal(resumed.id, job.id);
    assert.equal(resumed.attempt, 2);
    const result = await terminal(client, directory);
    assert.equal(result.phase, "succeeded", result.diagnostic);
    assert.equal(result.output.stream.nb_read_frames, 48);
    assert.ok((await stat(result.output.video)).size > 0);
    assert.deepEqual(
      await readFile(join(result.output.frames, "000024.png")),
      png,
    );
  },
);
