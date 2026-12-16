import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mkdtemp, rm, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  checkVisualQuality,
  mixProject,
} from "../dist/packages/application/src/v1.js";
import { audioSampleAtFrame } from "../dist/packages/core/src/index.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";
const cli = fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url));
const run = promisify(execFile);
const fps = { numerator: 30000, denominator: 1001 };
const at = (f) => audioSampleAtFrame(f, fps);
const cue = {
  id: "beat",
  startFrame: 1,
  endFrame: 3,
  source: { kind: "tone", frequency: 350 },
  pan: -1,
  gain: 0.2,
};
const tail = {
  id: "out",
  startFrame: 12,
  endFrame: 14,
  source: { kind: "noise", seed: "room" },
  pan: 1,
};
async function author(root, id, audio) {
  const dir = join(root, id);
  await mkdir(dir);
  await writeFile(
    join(dir, "zimotion.json"),
    JSON.stringify({
      schemaVersion: 2,
      width: 160,
      height: 96,
      durationFrames: 18,
      fps,
      scenes: [
        { id: "start", entry: "entry.html", durationFrames: 10, kind: "html" },
        { id: "end", entry: "close.js", kind: "typescript", durationFrames: 8 },
      ],
      shots: [
        {
          id: "start",
          scene: "start",
          startFrame: 0,
          endFrame: 10,
          sourceStartFrame: 0,
        },
        {
          id: "end",
          scene: "end",
          startFrame: 10,
          endFrame: 18,
          sourceStartFrame: 0,
        },
      ],
      outputs: [
        { id: "poster", kind: "image", width: 220, height: 112, frame: 14 },
      ],
      audio,
    }),
  );
  await writeFile(
    join(dir, "entry.html"),
    `<!doctype html><body style="margin:0"><canvas width="160" height="96"></canvas><script>
  const g=document.querySelector("canvas").getContext("2d");
  window.zimotion.onFrame(({frame})=>{
    g.fillStyle=frame===2?"#fceaa9":"#182446";g.fillRect(0,0,160,96);
    g.fillStyle="#7f87d2";g.fillRect(30,39,100,18);
  });
  </script>`,
  );
  await writeFile(
    join(dir, "close.ts"),
    `import {defineCanvas} from "/@zimotion/v1/canvas.js";
    export default defineCanvas((g,{frame})=>{
      g.fillStyle="#fbefd2";g.fillRect(0,0,innerWidth,innerHeight);
      g.fillStyle="#197067";g.fillRect(15+frame*frame,16,8,48);
    });`,
  );
  return dir;
}
test(
  "inspect a pulsing HTML frame and held segment, ignore a cut and catch an audio-only neighbor edit across CLI, SDK and MCP",
  { timeout: 180000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zi-motion-audio-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const before = await author(root, "before", [cue]);
    const after = await author(root, "after", [
      { ...cue, pan: 1, gain: 2 },
      tail,
    ]);
    const cliResult = JSON.parse(
      (
        await run(
          process.execPath,
          [
            cli,
            "quality",
            after,
            join(root, "receipts"),
            "--start",
            "0",
            "--end",
            "18",
            "--motion",
            "--audio",
          ],
          { cwd: root },
        )
      ).stdout,
    );
    const report = JSON.parse(await readFile(cliResult.report, "utf8"));
    assert.deepEqual(cliResult.motion, report.motion);
    assert.deepEqual(cliResult.audio, report.audio);
    assert.deepEqual(report.motion.cuts, [10]);
    assert.equal(report.motion.pairs.length, 16);
    assert.deepEqual(
      report.motion.warnings.map((w) => [w.code, w.frame, w.endFrame]),
      [
        ["motion_pulse", 2, 4],
        ["motion_hold", 3, 10],
      ],
    );
    assert.equal(report.motion.peaks[1].shot, "end");
    assert.ok(
      report.warnings.some((w) => w.code === "audio_clipping" && w.frame === 1),
    );
    assert.equal(report.audio.firstClipAt.shot, "start");
    assert.deepEqual(report.audio.firstClipAt.activeClips, ["beat"]);
    const wav = await mixProject(after, join(root, "listen.wav"));
    assert.equal(report.audio.pcmSha256, wav.pcmSha256);
    assert.equal(report.audio.clippedSamples, wav.clippedSamples);
    const bytes = await readFile(wav.path);
    assert.equal(
      report.audio.pcmSha256,
      createHash("sha256").update(bytes.subarray(44)).digest("hex"),
    );
    const client = await connect(root);
    try {
      const input = {
        project: "before",
        revision: "after",
        shot: "end",
        output: "receipts",
        audio: true,
      };
      const reviewed = await client.run("review", input);
      assert.equal(reviewed.verdict, "no_visible_change");
      assert.equal(reviewed.audio.verdict, "unexpected_changes");
      assert.equal(reviewed.audio.after.pcmSha256, wav.pcmSha256);
      assert.equal(reviewed.audio.firstUnexpected.frame, 1);
      assert.equal(reviewed.audio.firstUnexpected.shot, "start");
      assert.ok(reviewed.audio.unexpectedSamples > 0);
      assert.ok(reviewed.audio.targetSamples > 0);
      assert.equal(reviewed.audio.samples, at(18));
      assert.equal(reviewed.sampling.fullTimeline, false);
      const sub = await client.run("review", { ...input, start: 10, end: 15 });
      assert.equal(sub.audio.verdict, "target_only");
      assert.equal(sub.audio.after.startSample, at(10));
      assert.equal(sub.audio.changedSamples, reviewed.audio.targetSamples);
      assert.equal(
        sub.audio.after.pcmSha256,
        createHash("sha256")
          .update(bytes.subarray(44 + 4 * at(10), 44 + 4 * at(15)))
          .digest("hex"),
      );
      const json = JSON.parse(
        await readFile(join(dirname(sub.report), "review.json"), "utf8"),
      );
      assert.deepEqual(json.audio, sub.audio);
    } finally {
      await client.close();
    }
    const poster = await checkVisualQuality(
      before,
      join(root, "receipts"),
      [],
      browserOptions(),
      { variant: "poster", motion: true, audio: true },
    );
    assert.deepEqual(poster.frames, [14]);
    assert.equal(poster.audio.state, "image");
    assert.equal(poster.motion.state, "image");
  },
);
