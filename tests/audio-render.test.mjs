import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { connect } from "./mcp-client.mjs";
import { audioSampleAtFrame } from "../dist/packages/core/src/index.js";
import {
  initProject,
  mixProject,
  resumeRenderJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";
const run = promisify(execFile);
const cli = async (args, env = process.env) =>
  JSON.parse(
    (
      await run(process.execPath, ["scripts/zimotion.mjs", ...args], {
        env,
        windowsHide: true,
      })
    ).stdout,
  );
const fps = { numerator: 30000, denominator: 1001 };
const at = (frame) => audioSampleAtFrame(frame, fps);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const filename = (index) => String(index).padStart(6, "0") + ".png";
function rms(bytes, frame) {
  let power = 0;
  for (let i = at(frame) * 4; i < at(frame + 1) * 4; i += 2)
    power += bytes.readInt16LE(i) ** 2;
  return Math.sqrt(power / ((at(frame + 1) - at(frame)) * 2)) / 32768;
}
const program = {
  schemaVersion: 2,
  width: 240,
  height: 120,
  durationFrames: 21,
  fps,
  scenes: [
    {
      id: "ts",
      entry: "scenes/main.js",
      kind: "typescript",
      durationFrames: 10,
    },
    { id: "html", entry: "scenes/loud.html", kind: "html", durationFrames: 11 },
  ],
  shots: [
    {
      id: "one",
      scene: "ts",
      startFrame: 0,
      endFrame: 10,
      sourceStartFrame: 0,
    },
    {
      id: "two",
      scene: "html",
      startFrame: 10,
      endFrame: 21,
      sourceStartFrame: 0,
    },
  ],
  outputs: [
    { id: "reel", kind: "video", width: 240, height: 120, frame: 8 },
    { id: "cover", kind: "image", width: 251, height: 113, frame: 10 },
  ],
  audio: [
    {
      id: "hit",
      startFrame: 7,
      endFrame: 16,
      source: { kind: "tone", frequency: 550, endFrequency: 110 },
      gain: 0.52,
      fadeOutFrames: 4,
    },
    {
      id: "texture",
      startFrame: 7,
      endFrame: 9,
      source: { kind: "noise", seed: "pulse" },
      gain: 0.1,
      pan: 0.5,
      fadeOutFrames: 1,
    },
  ],
};
const scene = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{view,frame,audio})=>{
  if(!audio || !Object.isFrozen(audio) || !Object.isFrozen(audio.cues) || audio.globalFrame!==frame)
    throw new Error("Invalid frame audio");
  c.fillStyle=audio.rms>0.01?"#00ff00":"#000000";
  c.fillRect(0,0,view.width,view.height);
});`;
const html = `<!doctype html><script>
window.zimotion.onFrame(({audio,frame})=>{
 if(audio.globalFrame!==frame+10 || !Object.isFrozen(audio.cues)) throw new Error("Incorrect clock");
 if(audio.cues.length && (!Object.isFrozen(audio.cues[0]) || audio.cues[0].frame!==frame+3)) throw new Error("Cue drift");
 document.documentElement.style.background=audio.peak>0.001?"#00ff00":"#000000";
});
</script>`;
test(
  "an agent adds audio across a TS/HTML cut and verifies the encoded hit, clip, source, frame and WAV preview",
  { timeout: 145000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-score-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    await client.run("init", { directory: "empty.zim", template: "program" });
    const base = await client.run("source", { project: "empty.zim" });
    const { directory: project } = await client.run("revise", {
      project: "empty.zim",
      destination: "edit.zim",
      changes: {
        schemaVersion: 1,
        baseSha256: base.baseSha256,
        files: [
          { path: "zimotion.json", text: JSON.stringify(program) },
          { path: "scenes/main.ts", text: scene },
          { path: "scenes/loud.html", text: html },
        ],
      },
    });
    const { audio: timeline } = await client.run("check", { project });
    assert.equal(timeline.samples, at(21));
    const inspect = await client.run("inspect", { project, frame: 10 });
    assert.equal(inspect.layers[0].frame, 0);
    assert.deepEqual(inspect.audio.cues, [
      { id: "hit", frame: 3, durationFrames: 9 },
    ]);
    const mix = await client.call("mix", { project, output: "mix.wav" });
    assert.ok(!mix.isError, mix.content[0].text);
    const bytes = await readFile(mix.structuredContent.path);
    assert.equal(mix.content[1].type, "audio");
    assert.equal(mix.content[1].mimeType, "audio/wav");
    assert.equal(mix.content[1].data, bytes.toString("base64"));
    assert.equal(inspect.audio.rms, rms(bytes.subarray(44), 10));
    const clip = await cli([
      "mix",
      project,
      join(root, "clip.wav"),
      "--start",
      "8",
      "--end",
      "12",
    ]);
    assert.deepEqual(
      (await readFile(clip.path)).subarray(44),
      bytes.subarray(44 + at(8) * 4, 44 + at(12) * 4),
    );
    const receipt = await client.run("produce", {
      project,
      output: "proofs",
      render: true,
      workers: 2,
    });
    const [video, cover] = receipt.outputs;
    const job = await waitForJob(video.job.directory);
    assert.equal(job.phase, "succeeded", job.diagnostic);
    const { audio, nb_read_frames } = job.output.stream;
    assert.equal(nb_read_frames, 21);
    assert.equal(audio.pcmSha256, mix.structuredContent.pcmSha256);
    assert.equal(audio.samples, at(21));
    assert.equal(audio.clippedSamples, 0);
    assert.ok(Math.abs(audio.packetEndSample - at(21)) <= 48);
    assert.equal(audio.channels, 2);
    assert.equal(audio.codec_name, "aac");
    assert.deepEqual(
      await readFile(join(job.output.frames, filename(8))),
      await readFile(video.path),
    );
    assert.equal(PNG.sync.read(await readFile(cover.path)).data[1], 255);
    const serial = await cli([
      "render",
      project,
      join(root, "reference"),
      "--frames-only",
      "--wait",
    ]);
    assert.equal(serial.output.stream, undefined);
    for (let i = 0; i < 21; i++) {
      const actual = await readFile(join(job.output.frames, filename(i)));
      assert.equal(
        PNG.sync.read(actual).data[1],
        i >= 7 && i < 16 ? 255 : 0,
        "PNG " + i,
      );
      assert.deepEqual(
        actual,
        await readFile(join(serial.output.frames, filename(i))),
      );
    }
    const decode = async (args) =>
      (
        await run(
          process.env.ZIMOTION_FFMPEG || "ffmpeg",
          ["-v", "error", "-xerror", "-i", job.output.video, ...args, "pipe:1"],
          { encoding: "buffer", maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        )
      ).stdout;
    const pcm = await decode(["-map", "0:a:0", "-f", "s16le"]);
    const picture = await decode([
      "-map",
      "0:v:0",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
    ]);
    assert.equal(pcm.length / 4, audio.decodedSamples);
    const measured = [];
    for (let i = 0; i < 20; i++) {
      const expected = i >= 7 && i < 16;
      if (rms(pcm, i) > 0.01) measured.push(i);
      assert.equal(
        picture[i * 240 * 120 * 3 + 1] > 128,
        expected,
        "decoded picture " + i,
      );
      assert.ok(
        Math.abs(rms(pcm, i) - rms(bytes.subarray(44), i)) < 0.035,
        "decoded PCM " + i,
      );
    }
    assert.deepEqual(measured, [7, 8, 9, 10, 11, 12, 13, 14, 15]);
    const result = await client.run("quality", {
      project,
      output: "quality",
      frames: [6, 7, 8, 10, 15, 16],
      verifySeek: true,
    });
    assert.equal(result.seek.matched, true);
  },
);

test(
  "a failed encoder resumes from a snapshot containing the recorded WAV after the source is gone",
  { timeout: 95000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-wav-job-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const source = join(root, "source.zim");
    await initProject(source, "program");
    const file = join(source, "zimotion.json");
    const doc = {
      ...program,
      scenes: [program.scenes[0]],
      shots: [program.shots[0]],
      durationFrames: 10,
      outputs: [program.outputs[0]],
      audio: [{ ...program.audio[0], startFrame: 0, endFrame: 10 }],
    };
    await writeFile(file, JSON.stringify(doc));
    await writeFile(join(source, "scenes/main.ts"), scene);
    const recording = await mixProject(source, join(root, "recording.wav"));
    const bytes = await readFile(recording.path);
    await mkdir(join(source, "assets"), { recursive: true });
    const path = "assets/录音.wav";
    await writeFile(join(source, path), bytes);
    await writeFile(
      join(source, "assets/manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        assets: [
          {
            id: "audio",
            path,
            mimeType: "audio/wav",
            sha256: sha(bytes),
            source: "generated in test",
            license: "MIT",
          },
        ],
      }),
    );
    doc.audio = [
      { id: "wav", startFrame: 0, endFrame: 10, source: { kind: "wav", path } },
    ];
    await writeFile(file, JSON.stringify(doc));
    const job = await cli(["render", source, join(root, "jobs")], {
      ...process.env,
      ZIMOTION_FFMPEG: join(root, "no-ffmpeg"),
    });
    const failed = await waitForJob(job.directory);
    assert.equal(failed.phase, "failed");
    assert.equal(failed.completed, 10);
    assert.equal(failed.output, undefined);
    await rm(source, { recursive: true });
    await resumeRenderJob(job.directory);
    const result = await waitForJob(job.directory);
    assert.equal(result.phase, "succeeded", result.diagnostic);
    assert.equal(result.restored, 10);
    assert.equal(result.output.stream.audio.pcmSha256, recording.pcmSha256);
    assert.equal((await readdir(result.output.frames)).length, 10);
  },
);
