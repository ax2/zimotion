import assert from "node:assert/strict";
import { test } from "node:test";
import {
  audioSampleAtFrame,
  audioTimeline,
  createAudioMixer,
  parseProject,
  readWave,
} from "../dist/packages/core/src/index.js";
import { validateAudioReports } from "../dist/packages/browser/src/audio-report.js";
import {
  initProject,
  openProject,
  mixProject,
  exportProject,
  checkProject,
} from "../dist/packages/application/src/v1.js";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  rm,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const fps = { numerator: 30000, denominator: 1001 };
const strike = {
  id: "strike",
  startFrame: 2,
  endFrame: 8,
  source: { kind: "tone", frequency: 440, endFrequency: 110 },
};
const project = {
  schemaVersion: 2,
  width: 320,
  height: 180,
  fps,
  durationFrames: 10,
  scenes: [{ id: "one", entry: "main.html", kind: "html", durationFrames: 10 }],
  shots: [
    {
      id: "one",
      scene: "one",
      sourceStartFrame: 0,
      startFrame: 0,
      endFrame: 10,
    },
  ],
  audio: [strike],
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const at = (frame) => audioSampleAtFrame(frame, fps);

function wave(samples, channels = 1) {
  // Deliberately include an odd-sized chunk and a nonzero view offset.
  const buffer = Buffer.alloc(65 + samples.length * 2).subarray(11);
  buffer.write("RIFF");
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEJUNK", 8);
  buffer.writeUInt32LE(1, 16);
  buffer.write("fmt ", 22);
  buffer.writeUInt32LE(16, 26);
  buffer.writeUInt16LE(1, 30);
  buffer.writeUInt16LE(channels, 32);
  buffer.writeUInt32LE(48000, 34);
  buffer.writeUInt32LE(96000 * channels, 38);
  buffer.writeUInt16LE(channels * 2, 42);
  buffer.writeUInt16LE(16, 44);
  buffer.write("data", 46);
  buffer.writeUInt32LE(samples.length * 2, 50);
  samples.forEach((sample, index) =>
    buffer.writeInt16LE(sample, 54 + index * 2),
  );
  return buffer;
}

test("audio clock rounds absolute boundaries once, even for long fractional timelines", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map(at),
    [0, 1602, 3203, 4805, 6406, 8008],
  );
  assert.equal(at(108000), 172972800);
  assert.equal(
    audioSampleAtFrame(24000, { numerator: 24000, denominator: 1001 }),
    48048000,
  );
  assert.equal(audioSampleAtFrame(1, { numerator: 32000, denominator: 1 }), 2);
  assert.equal(
    audioSampleAtFrame(3333333333333, {
      numerator: 1000000000000,
      denominator: 50000000000,
    }),
    7999999999999200,
  );
  assert.throws(() => at(-1), /frame/);
  assert.throws(() => at(Number.MAX_SAFE_INTEGER), /sample/);
  const normalized = parseProject(project);
  assert.ok(Object.isFrozen(normalized.audio[0].source));
  const plan = audioTimeline(normalized);
  assert.equal(plan.clips[0].startSample, 3203);
  assert.equal(plan.clips[0].endSample, 12813);
  assert.equal(plan.samples, 16016);
  assert.throws(
    () => parseProject({ ...project, audio: [strike, strike] }),
    /Duplicate/,
  );
  assert.throws(
    () =>
      parseProject({ ...project, fps: { numerator: 50001, denominator: 1 } }),
    /one sample/,
  );
  assert.throws(() => parseProject({ ...project, audio: [] }), /audio/);
  for (const bad of [
    { startFrame: 1.5 },
    { endFrame: 11 },
    { endFrame: 2 },
    { fadeInFrames: 3, fadeOutFrames: 4 },
    { pan: 1.1 },
    { gain: NaN },
    { gain: -1 },
    { fadeInFrames: -1 },
    { gain: undefined },
    { source: { kind: "wav", path: "../x.wav" } },
    { source: { kind: "noise", seed: " " } },
    { source: { kind: "tone", frequency: 0 } },
    { source: { ...strike.source, url: "remote" } },
    { source: { kind: "script" } },
  ])
    assert.throws(
      () => parseProject({ ...project, audio: [{ ...strike, ...bad }] }),
      /audio/,
    );
});

test("PCM blocks, deterministic noise, automation and frame levels are independent of seek order", () => {
  const noise = {
    id: "rustle",
    startFrame: 3,
    endFrame: 7,
    source: { kind: "noise", seed: "A" },
    gain: 0.35,
    pan: -0.35,
  };
  const mix = createAudioMixer({
    ...project,
    audio: [{ ...strike, fadeInFrames: 1, fadeOutFrames: 2 }, noise],
  });
  const whole = mix.mix(0, mix.samples);
  for (const [start, end] of [
    [8080, 16016],
    [1, 3],
    [0, 8079],
    [at(5), at(7)],
    [0, 8079],
  ]) {
    assert.deepEqual(
      mix.mix(start, end).pcm,
      whole.pcm.slice(2 * start, 2 * end),
    );
  }
  const changed = createAudioMixer({
    ...project,
    audio: [{ ...noise, source: { kind: "noise", seed: "B" } }],
  }).mix(at(3), at(4));
  const single = createAudioMixer({ ...project, audio: [noise] }).mix(
    at(3),
    at(4),
  );
  assert.notEqual(hash(changed.pcm), hash(single.pcm));
  assert.equal(whole.clippedSamples, 0);
  assert.equal(whole.pcm[2 * at(8) - 1], 0);
  assert.equal(mix.frame(8).rms, 0);
  assert.equal(mix.frame(1).peak, 0);
  assert.deepEqual(mix.frame(3).cues, [
    { id: "strike", frame: 1, durationFrames: 6 },
    { id: "rustle", frame: 0, durationFrames: 4 },
  ]);
  assert.deepEqual(
    mix.frame(7).cues.map((c) => c.id),
    ["strike"],
  );
  const frame = mix.frame(5);
  const window = whole.pcm.slice(frame.startSample * 2, frame.endSample * 2);
  assert.equal(
    frame.rms,
    Math.sqrt(window.reduce((sum, v) => sum + v * v, 0) / window.length) /
      32768,
  );
  assert.equal(frame.peak, Math.max(...window.map((v) => Math.abs(v))) / 32768);
  assert.ok(Object.isFrozen(frame.cues[0]));
  assert.throws(() => mix.frame(10), /frame/);
  assert.throws(() => mix.mix(1, 1), /endSample/);
  assert.throws(() => mix.mix(0, mix.samples + 1), /range/);
});

test("WAV source offsets, stereo balance, clipping, exact fade endpoints and invalid headers", () => {
  const mono = wave([300, 16384, -8192, 16384, 0]);
  const stereo = wave([1, -1, 2, -2, 3, -3, 4, -4, 5, -5], 2);
  const source = { kind: "wav", path: "assets/one.wav", startSample: 1 };
  const input = {
    fps: { numerator: 48000, denominator: 1 },
    durationFrames: 4,
    audio: [{ id: "music", startFrame: 0, endFrame: 4, source }],
  };
  const render = (bytes, o = {}) =>
    createAudioMixer(
      { ...input, audio: [{ ...input.audio[0], ...o }] },
      () => bytes,
    ).mix(0, 4);
  assert.deepEqual(
    [...render(mono).pcm],
    [16384, 16384, -8192, -8192, 16384, 16384, 0, 0],
  );
  assert.deepEqual([...render(stereo).pcm], [2, -2, 3, -3, 4, -4, 5, -5]);
  assert.deepEqual(
    [...render(stereo, { pan: -1 }).pcm],
    [2, 0, 3, 0, 4, 0, 5, 0],
  );
  assert.deepEqual(
    [...render(mono, { fadeInFrames: 2, fadeOutFrames: 2 }).pcm],
    [0, 0, -4096, -4096, 8192, 8192, 0, 0],
  );
  const loud = render(mono, { gain: 4, pan: 1 });
  assert.equal(loud.peakBeforeClipping, 2);
  assert.equal(loud.clippedSamples, 2);
  assert.equal(loud.pcm[1], 32767);
  assert.equal(loud.pcm[3], -32768);
  assert.throws(
    () => render(mono, { source: { ...source, startSample: 2 } }),
    /exceeds/,
  );
  assert.throws(() => readWave(mono.subarray(0, -1)), /RIFF/);
  for (const [offset, value] of [
    [16, 65535],
    [30, 3],
    [32, 4],
    [34, 44100],
    [44, 8],
    [50, 9999],
    [50, 9],
  ]) {
    const bytes = Buffer.from(mono);
    bytes.writeUInt16LE(value, offset);
    assert.throws(() => readWave(bytes), /WAV/);
  }
});

test("assets require a licensed digest and matching PCM. Export reopens and mixes the same audio without a browser", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-wave-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source.zim"),
    target = join(root, "portable.zim");
  await initProject(source, "page");
  const saved = join(root, "clip.wav");
  await assert.rejects(mixProject(source, saved), { code: "AUDIO_MISSING" });
  const doc = join(source, "zimotion.json");
  const file = JSON.parse(await readFile(doc, "utf8"));
  const path = "assets/音 色.wav";
  const clip = { ...strike, source: { kind: "wav", path } };
  file.audio = [clip];
  await writeFile(doc, JSON.stringify(file));
  assert.throws(() => openProject(source), { code: "AUDIO_INVALID" });
  const bytes = wave(new Array(9600).fill(160));
  await mkdir(join(source, "assets"), { recursive: true });
  await writeFile(join(source, path), bytes);
  const manifest = join(source, "assets/manifest.json");
  const asset = {
    id: "music",
    path,
    mimeType: "audio/wav",
    sha256: hash(bytes),
    source: "Generated in test",
    license: "MIT",
  };
  const publish = (override = {}) =>
    writeFile(
      manifest,
      JSON.stringify({ schemaVersion: 1, assets: [{ ...asset, ...override }] }),
    );
  await publish({ license: "" });
  assert.throws(() => openProject(source), /license/);
  await publish({ mimeType: "audio/mpeg" });
  assert.throws(() => openProject(source), { code: "AUDIO_INVALID" });
  await publish({ sha256: "0".repeat(64) });
  assert.throws(() => openProject(source), { code: "ASSET_DIGEST" });
  await publish();
  assert.equal((await checkProject(source)).audio.clips[0].startSample, 3200);
  await exportProject(source, target);
  const report = await mixProject(target, saved, { start: 1, end: 9 });
  const contents = await readFile(saved);
  assert.equal(readWave(contents).samples, 12800);
  assert.equal(readWave(contents).read(1600, 0), 160 / 32768);
  assert.equal(readWave(contents).read(11200, 1), 0);
  assert.equal(report.pcmSha256, hash(contents.subarray(44)));
  await assert.rejects(mixProject(target, saved, { end: 2 }), {
    code: "EEXIST",
  });
  assert.deepEqual(await readFile(saved), contents);
  await assert.rejects(mixProject(source, join(source, "out.wav")), /outside/i);
  await assert.rejects(
    mixProject(source, join(root, "out.wav"), { maxSeconds: 2 }),
    { code: "MIX_LIMIT" },
  );
  await assert.rejects(
    mixProject(source, join(root, "out.wav"), { start: 8, end: 6 }),
    /range/,
  );
  await assert.rejects(
    mixProject(source, join(root, "out.wav"), { signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
  assert.ok(
    !(await readdir(root)).some(
      (name) => name === "out.wav" || name.startsWith(".zimotion-file-"),
    ),
  );
});

test("encoded audio rejects timing gaps, damaged channels, decode truncation and excess tail", () => {
  const packet =
    "#tb 1: 1/48000\n#media_type 1: audio\n#codec_id 1: aac\n#sample_rate 1: 48000\n#channel_layout_name 1: stereo\n1, -1024, -1024, 1024, 202, 0x0\n1, 0, 0, 1024, 204, 0x1\n1, 1024, 1024, 560, 202, 0x2";
  const decoded =
    "#tb 0: 1/48000\n#media_type 0: audio\n#codec_id 0: pcm_s16le\n#sample_rate 0: 48000\n#channel_layout_name 0: stereo\n0, 0, 0, 1024, 4096, 0x1\n0, 1024, 1024, 1024, 4096, 0x2";
  assert.equal(
    validateAudioReports(packet, decoded, 1602).decodedSamples,
    2048,
  );
  for (const bad of [
    packet.replace("stereo", "mono"),
    packet.replace("1024, 1024, 560", "1025, 1025, 560"),
    packet.replace("560", "1"),
    packet.replace("aac", "mp3"),
  ])
    assert.throws(
      () => validateAudioReports(bad, decoded, 1602),
      /udio|stereo/,
    );
  for (const bad of [
    decoded.split("\n").slice(0, -1).join("\n"),
    decoded.replace("4096", "4095"),
    decoded + "\n0, 2048, 2048, 1024, 4096, 0x3",
  ])
    assert.throws(() => validateAudioReports(packet, bad, 1602), /udio/);
});
