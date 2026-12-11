import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createCheckpointId } from "../scripts/frame-checkpoints.mjs";
import { loadDemo } from "../scripts/fixtures.mjs";

const execFileAsync = promisify(execFile);
const demo = fileURLToPath(
  new URL("../scripts/render-demo.mjs", import.meta.url),
);

async function frameDigests(directory) {
  const names = (await readdir(directory)).sort();
  return await Promise.all(
    names.map(async (name) => {
      return createHash("sha256")
        .update(await readFile(join(directory, name)))
        .digest("hex");
    }),
  );
}

test("checkpoint key changes with content and the rendering environment", async () => {
  const { project, resources } = await loadDemo("mixed");
  const environment = { chromiumVersion: "156.0.8078.4" };
  const id = await createCheckpointId(project, resources, environment);
  const reversed = new Map([...resources].reverse());
  assert.equal(await createCheckpointId(project, reversed, environment), id);
  assert.notEqual(
    await createCheckpointId(
      { ...project, width: 1280 },
      resources,
      environment,
    ),
    id,
  );
  assert.notEqual(
    await createCheckpointId(project, resources, {
      ...environment,
      epoch: "changed-fonts",
    }),
    id,
  );
  const asset = reversed.get("/scenes/rings.html");
  reversed.set("/scenes/rings.html", {
    ...asset,
    body: Buffer.concat([asset.body, Buffer.from("\n")]),
  });
  assert.notEqual(await createCheckpointId(project, reversed, environment), id);
});

test(
  "interrupted demo resumes in a new process and rebuilds a damaged frame",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-checkpoint-test-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const output = join(root, "output", "html");
    const checkpoints = join(output, "checkpoints");
    await mkdir(checkpoints, { recursive: true });

    const args = [demo, "html", "--frames-only", "--resume"];
    const child = spawn(process.execPath, args, {
      cwd: root,
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk;
    });
    const exited = new Promise((resolve, reject) => {
      child.once("close", (code, signal) => resolve({ code, signal }));
      child.once("error", reject);
    });
    let directory;
    let saved = [];
    try {
      for (
        let attempt = 0;
        attempt < 400 && child.exitCode === null;
        attempt++
      ) {
        const [key] = await readdir(checkpoints);
        if (key) {
          directory = join(checkpoints, key);
          saved = (await readdir(directory)).filter((name) =>
            name.endsWith(".frame"),
          );
          if (saved.length >= 2) break;
        }
        await setTimeout(25);
      }
      assert.ok(
        directory && saved.length >= 2 && saved.length < 24,
        `Expected a partial render: ${stderr}`,
      );
      assert.equal(child.kill(), true);
    } finally {
      if (!child.killed && child.exitCode === null) child.kill();
      await exited;
    }

    const { stdout: recovered } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    const [, captured, restored] =
      /Captured (\d+); restored (\d+)/u.exec(recovered) ?? [];
    assert.ok(Number(restored) >= 2 && Number(captured) > 0, recovered);
    assert.equal(Number(captured) + Number(restored), 24);

    const { stdout: warm } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(warm, /Captured 0; restored 24/u);
    await writeFile(join(directory, "1.frame"), "partial");
    const { stdout: repaired } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(repaired, /Captured 1; restored 23/u);

    await execFileAsync(process.execPath, [demo, "html", "--frames-only"], {
      cwd: root,
    });
    const reference = await frameDigests(join(output, "frames"));
    assert.equal(reference.length, 24);
    for (const report of [recovered, warm, repaired]) {
      const [, frames] =
        /Wrote 24 frames to (.+) \(Chromium/u.exec(report) ?? [];
      assert.ok(frames, report);
      assert.deepEqual(await frameDigests(frames), reference);
    }
  },
);
