import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
  cp,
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
import { cancelJob, jobStatus } from "../dist/packages/application/src/jobs.js";
import { encodeMp4 } from "../dist/packages/browser/src/encoder.js";
import { openProject } from "../dist/packages/application/src/project.js";

const exec = promisify(execFile);
const cli = fileURLToPath(new URL("../scripts/job.mjs", import.meta.url));
const fixture = fileURLToPath(
  new URL("../examples/m0/html.zim", import.meta.url),
);
const run = async (args, options = {}) =>
  JSON.parse(
    (
      await exec(process.execPath, [cli, ...args], {
        windowsHide: true,
        ...options,
      })
    ).stdout,
  );

async function waitFor(dir, ready) {
  const end = Date.now() + 90000;
  let status;
  do {
    status = jobStatus(dir);
    if (ready(status)) return status;
    if (
      ["failed", "cancelled", "succeeded", "interrupted"].includes(status.phase)
    )
      break;
    await setTimeout(25);
  } while (Date.now() < end);
  assert.fail("Unexpected job status: " + JSON.stringify(status));
}

test(
  "independent one- and two-worker jobs survive cancellation and executor loss with the original pixels",
  { timeout: 180000 },
  async (t) => {
    const temp = await mkdtemp(join(tmpdir(), "zimotion-job-render-"));
    const dirs = [];
    t.after(async () => {
      for (const dir of dirs) {
        cancelJob(dir);
        await waitFor(dir, (s) => !["rendering", "encoding"].includes(s.phase));
      }
      await rm(temp, { recursive: true, force: true });
    });
    const source = join(temp, "source");
    await cp(fixture, source, { recursive: true });
    const manifest = join(source, "zimotion.json");
    const project = JSON.parse(await readFile(manifest, "utf8"));
    project.width = 320;
    project.height = 180;
    project.scenes[0].endFrame = project.durationFrames = 72;
    await writeFile(manifest, JSON.stringify(project));
    const output = join(temp, "renders");
    const [one, two] = await Promise.all(
      [1, 2].map(async (workers) => {
        const job = await run([
          "start",
          source,
          output,
          "--workers",
          String(workers),
          "--frames-only",
        ]);
        dirs.push(job.directory);
        return job;
      }),
    );
    assert.notEqual(one.id, two.id);
    assert.equal(one.snapshotSha256, two.snapshotSha256);
    await waitFor(one.directory, (s) => s.completed >= 1);
    // Call the service here so timing of cancellation is independent of CLI startup.
    assert.equal(cancelJob(one.directory).cancelRequested, true);
    const cancelled = await waitFor(
      one.directory,
      (s) => s.phase === "cancelled",
    );
    assert.ok(cancelled.completed >= 1 && cancelled.completed < 72);
    const stopped = await run(["cancel", one.directory]);
    assert.equal(stopped.phase, "cancelled");
    await rm(source, { recursive: true });
    const resumed = await run(["resume", one.directory]);
    assert.equal(resumed.attempt, 2);
    const partial = await waitFor(
      one.directory,
      (s) => s.completed > cancelled.completed,
    );
    assert.equal(partial.phase, "rendering");
    process.kill(partial.pid, "SIGKILL");
    await waitFor(one.directory, (s) => s.phase === "interrupted");
    const [key] = await readdir(join(one.directory, "checkpoints"));
    await writeFile(
      join(one.directory, "checkpoints", key, "0.frame"),
      "broken",
    );
    // Two independent clients race to resume one interrupted attempt.
    const claims = await Promise.allSettled([
      run(["resume", one.directory]),
      run(["resume", one.directory]),
    ]);
    assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1);
    const reference = await waitFor(
      two.directory,
      (s) => s.phase === "succeeded",
    );
    const recovered = await waitFor(
      one.directory,
      (s) => s.phase === "succeeded",
    );
    assert.equal(reference.restored, 0);
    assert.equal(recovered.attempt, 3);
    assert.ok(
      recovered.restored >= partial.completed - 1 && recovered.restored < 72,
    );
    assert.equal(recovered.completed, 72);
    assert.equal(recovered.output.video, undefined);
    const names = await readdir(reference.output.frames);
    assert.equal(names.length, 72);
    const digests = [];
    for (const name of names.sort()) {
      const original = await readFile(join(reference.output.frames, name));
      digests.push(createHash("sha256").update(original).digest("hex"));
      assert.deepEqual(
        await readFile(join(recovered.output.frames, name)),
        original,
        name,
      );
    }
    assert.equal(
      reference.output.frameSequence.sha256,
      createHash("sha256").update(digests.join("\n")).digest("hex"),
    );
    assert.deepEqual(
      reference.output.frameSequence,
      recovered.output.frameSequence,
    );
    assert.deepEqual(await run(["status", one.directory]), recovered);
  },
);

test(
  "an encoder failure retains all frames and publishes a verified MP4 on resume",
  { timeout: 90000 },
  async (t) => {
    const temp = await mkdtemp(join(tmpdir(), "zimotion-job-encode-"));
    const job = await run(["start", fixture, temp, "--crf", "0"], {
      env: { ...process.env, ZIMOTION_FFMPEG: join(temp, "missing-ffmpeg") },
    });
    t.after(async () => {
      cancelJob(job.directory);
      await waitFor(
        job.directory,
        (s) => !["rendering", "encoding"].includes(s.phase),
      );
      await rm(temp, { recursive: true, force: true });
    });
    const failure = await waitFor(job.directory, (s) => s.phase === "failed");
    assert.equal(failure.crf, 0);
    assert.equal(failure.completed, 24);
    assert.match(failure.diagnostic, /missing-ffmpeg/);
    assert.equal(failure.output, undefined);
    assert.deepEqual(
      await readdir(join(job.directory, "attempt-1", "result")),
      ["decision.json"],
    );
    await run(["resume", job.directory]);
    const success = await waitFor(
      job.directory,
      (s) => s.phase === "succeeded",
    );
    assert.equal(success.restored, 24);
    assert.equal(success.crf, 0);
    assert.match(success.output.frameSequence.sha256, /^[0-9a-f]{64}$/u);
    assert.equal(success.output.stream.nb_read_frames, 24);
    assert.equal(success.output.stream.codec_name, "h264");
    const { project, resources } = openProject(fixture);
    const encode = async (crf) => {
      const path = join(temp, "test-" + crf + ".mp4");
      await encodeMp4(
        project,
        success.output.frames,
        path,
        process.env.ZIMOTION_FFMPEG,
        undefined,
        resources,
        crf,
      );
      return readFile(path);
    };
    const actual = await readFile(success.output.video);
    assert.deepEqual(await encode(0), actual);
    assert.notDeepEqual(await encode(51), actual);
    await assert.rejects(encode(53), /crf/);
    await assert.rejects(() => run(["resume", job.directory]), /succeeded/);
  },
);
