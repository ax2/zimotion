import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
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
  "a partial demo checkpoint resumes in a new process and rebuilds a damaged frame",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-checkpoint-test-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const output = join(root, "output", "html");
    const checkpoints = join(output, "checkpoints");
    const args = [demo, "html", "--frames-only", "--resume"];
    const { stdout: cold } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(cold, /Captured 24; restored 0/u);
    const keys = await readdir(checkpoints);
    assert.equal(keys.length, 1);
    const directory = join(checkpoints, keys[0]);
    // Model interrupted storage exactly. The job suite covers live process termination.
    for (let frame = 2; frame < 24; frame++)
      await unlink(join(directory, frame + ".frame"));

    const { stdout: recovered } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(recovered, /Captured 22; restored 2/u);

    const { stdout: warm } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(warm, /Captured 0; restored 24/u);
    await writeFile(join(directory, "1.frame"), "partial");
    const { stdout: repaired } = await execFileAsync(process.execPath, args, {
      cwd: root,
    });
    assert.match(repaired, /Captured 1; restored 23/u);

    const [, coldFrames] =
      /Wrote 24 frames to (.+) \(Chromium/u.exec(cold) ?? [];
    assert.ok(coldFrames, cold);
    const reference = await frameDigests(coldFrames);
    assert.equal(reference.length, 24);
    for (const report of [recovered, warm, repaired]) {
      const [, frames] =
        /Wrote 24 frames to (.+) \(Chromium/u.exec(report) ?? [];
      assert.ok(frames, report);
      assert.deepEqual(await frameDigests(frames), reference);
    }
  },
);
