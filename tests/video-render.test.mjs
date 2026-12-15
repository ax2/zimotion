import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { browserOptions } from "../scripts/fixtures.mjs";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { readWave } from "../dist/packages/core/src/pcm.js";
import { parseVideoIndex } from "../dist/packages/core/src/video.js";
import {
  checkVisualQuality,
  getSceneSdk,
  importVideo,
  inspectVideo,
  initProject,
  openProgram,
  readProgramSource,
  snapshotProject,
  startRenderJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";

const execute = promisify(execFile);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const command = {
  windowsHide: true,
  encoding: "buffer",
  maxBuffer: 8 * 1024 * 1024,
};
const ffmpeg = async (...args) =>
  (
    await execute(
      process.env.ZIMOTION_FFMPEG ?? "ffmpeg",
      ["-nostdin", "-v", "error", "-xerror", "-n", ...args],
      command,
    )
  ).stdout;
const cli = async (...args) =>
  JSON.parse(
    (
      await execute(
        process.execPath,
        ["scripts/zimotion.mjs", ...args],
        command,
      )
    ).stdout,
  );
const browser = browserOptions();
const file = (n) => String(n).padStart(6, "0") + ".png";
const readJson = async (path) => JSON.parse(await readFile(path));
const options = {
  id: "clip",
  license: "MIT",
  source: "ZiMotion generated integer ramps",
};
const width = 96,
  height = 64,
  stride = width * height * 3;
const audioAt = (i) => Math.round((i * 48000 * 1001) / 30000);
const sequence = Array.from({ length: 20 }, (_, i) => i);
const selected = sequence.filter((n) => [0, 1, 3].includes(n % 5));
const reference = (input) =>
  ffmpeg(
    "-i",
    input,
    "-map",
    "0:v:0",
    "-vsync",
    "0",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  );

async function movie(root, variant) {
  const input = join(root, variant + " 试片.mp4");
  for (const i of sequence) {
    const png = new PNG({ width, height });
    for (let p = 0; p < png.data.length; p += 4) {
      const level = 20 + i * 11;
      png.data[p] = png.data[p + 1] = png.data[p + 2] = level;
      png.data[p + 3] = 255;
    }
    await writeFile(join(root, file(i)), PNG.sync.write(png));
  }
  const filter =
    variant === "variable"
      ? ["-vf", "select='eq(mod(n,5),0)+eq(mod(n,5),1)+eq(mod(n,5),3)'"]
      : [];
  await ffmpeg(
    "-framerate",
    "30000/1001",
    "-i",
    join(root, "%06d.png"),
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=493:sample_rate=48000:duration=0.9",
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-c:a",
    "aac",
    ...filter,
    "-vsync",
    "passthrough",
    "-c:v",
    "libx264",
    "-x264-params",
    "b-adapt=0:scenecut=0",
    "-bf",
    "3",
    "-g",
    "7",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "8",
    input,
  );
  return input;
}
function rgbFromPng(bytes) {
  const image = PNG.sync.read(bytes),
    rgb = Buffer.alloc(image.width * image.height * 3);
  for (let i = 0, k = 0; i < image.data.length; i += 4) {
    assert.equal(image.data[i + 3], 255);
    for (let j = 0; j < 3; j++) rgb[k++] = image.data[i + j];
  }
  return rgb;
}
async function checkIndex(input, out, report, positions, start, end) {
  const raw = await reference(input);
  assert.equal(raw.length, stride * positions.length);
  assert.equal(report.inputSha256, sha(await readFile(input)));
  assert.equal(report.codec, "h264");
  const { fps, durationFrames } = await readJson(join(out, "zimotion.json"));
  const at = (i) => Math.round((i * 48000 * fps.denominator) / fps.numerator);
  if (report.audio) {
    assert.ok(at(report.audio.frames) <= report.audio.samples);
    assert.ok(
      report.audio.frames === durationFrames ||
        at(report.audio.frames + 1) > report.audio.samples,
    );
  }
  assert.equal(
    report.projectFrames,
    Math.ceil(
      (((positions[end] ?? positions.at(-1) + 1) - positions[start]) *
        1001 *
        fps.numerator) /
        (30000 * fps.denominator),
    ),
  );
  assert.equal(report.firstFrame, start);
  assert.equal(report.frames, end - start);
  assert.equal(report.sourceFrames, positions.length);
  assert.equal(report.uniqueImages, report.frames);
  const path = join(out, report.asset.path);
  const index = parseVideoIndex(await readJson(path));
  assert.equal(index.inputSha256, report.inputSha256);
  assert.equal(index.endPts, report.endPts);
  assert.equal(index.firstFrame, start);
  const toFrame = (pts) =>
    (pts * index.timeBase.numerator * 30000) /
    (1001 * index.timeBase.denominator);
  assert.equal(toFrame(index.endPts), positions[end] ?? positions[end - 1] + 1);
  for (const [i, frame] of index.frames.entries()) {
    const original = positions[i + start];
    assert.equal(toFrame(frame.pts), original);
    const decoded = rgbFromPng(await readFile(join(out, frame.path)));
    assert.ok(
      decoded.equals(
        raw.subarray((i + start) * stride, (i + start + 1) * stride),
      ),
      "decoded RGB " + i,
    );
    assert.ok(
      Math.abs(decoded[0] - (20 + 11 * original)) <= 4,
      "source ordinal " + original,
    );
  }
  const manifest = await readJson(join(out, "assets/manifest.json"));
  for (const asset of manifest.assets) {
    assert.equal(sha(await readFile(join(out, asset.path))), asset.sha256);
    assert.equal(asset.source, options.source);
    assert.ok(asset.license.startsWith("MIT"));
  }
  if (report.audio) {
    const wav = readWave(await readFile(join(out, index.audio.path)));
    const at = audioAt(positions[start]);
    assert.equal(
      wav.samples,
      audioAt(positions[end] ?? positions[end - 1] + 1) - at,
    );
    assert.equal(wav.samples, report.audio.samples);
    const sound = await ffmpeg(
      "-i",
      input,
      "-map",
      "0:a:0",
      "-ac",
      "2",
      "-ar",
      "48000",
      "-c:a",
      "pcm_s16le",
      "-f",
      "s16le",
      "pipe:1",
    );
    let peak = 0;
    for (let n = 0; n < wav.samples; n++) {
      const sample = wav.read(n, 0) * 32768;
      peak = Math.max(peak, Math.abs(sample));
      assert.ok(
        Math.abs(sample - sound.readInt16LE((at + n) * 4)) <= 1,
        "PCM at " + n,
      );
    }
    assert.ok(peak > 1700);
  }
  return { index, raw };
}

test(
  "CFR with B frames and GOPs, trimmed audio, local license, VP9, deduplication and failure cleanup",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-video-cfr-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const src = join(root, "start.zim"),
      out = join(root, "cut.zim");
    await initProject(src, "page");
    const { baseSha256 } = await readProgramSource(src);
    const input = await movie(root, "constant");
    const preview = await client.call("video_info", {
      input,
      output: "overview.png",
    });
    assert.ok(!preview.isError, preview.content[0].text);
    const info = preview.structuredContent;
    assert.equal(info.sourceFrames, 20);
    assert.equal(info.sourceWidth, width);
    assert.equal(info.sourceHeight, height);
    assert.equal(info.inputSha256, sha(await readFile(input)));
    assert.deepEqual(
      info.samples.map((item) => item.frame),
      [0, 2, 5, 7, 10, 12, 14, 17, 19],
    );
    assert.equal(sha(await readFile(info.sheet)), info.sheetSha256);
    assert.equal(preview.content[1].type, "image");
    assert.equal(
      sha(Buffer.from(preview.content[1].data, "base64")),
      info.sheetSha256,
    );
    const notice = join(root, "credits.txt");
    await writeFile(notice, "Frame ramp test. MIT.\n");
    const report = await client.run("video_import", {
      ...options,
      project: src,
      destination: out,
      input,
      start: 3,
      end: 20,
      audio: true,
      baseSha256,
      inputSha256: info.inputSha256,
      licenseFile: notice,
    });
    assert.equal(baseSha256, report.baseSha256);
    await checkIndex(input, out, report, sequence, 3, 20);
    assert.deepEqual(
      await readFile(join(out, "assets/clip/LICENSE.txt")),
      await readFile(notice),
    );
    assert.equal((await readProgramSource(src)).baseSha256, baseSha256);
    assert.notEqual((await readProgramSource(out)).baseSha256, baseSha256);
    const webm = join(root, "silent.webm");
    await ffmpeg(
      "-loop",
      "1",
      "-framerate",
      "25",
      "-i",
      join(root, file(4)),
      "-an",
      "-frames:v",
      "6",
      "-c:v",
      "libvpx-vp9",
      "-pix_fmt",
      "yuv420p",
      "-lossless",
      "1",
      webm,
    );
    const saved = join(root, "small.zim");
    const still = await importVideo(src, webm, saved, {
      ...options,
      start: 2,
      end: 6,
      width: 48,
      ffmpeg: process.env.ZIMOTION_FFMPEG,
    });
    assert.equal(still.codec, "vp9");
    assert.equal(still.width, 48);
    assert.equal(still.height, 32);
    assert.equal(still.frames, 4);
    assert.equal(still.uniqueImages, 1);
    assert.equal(still.audio, undefined);
    const index = parseVideoIndex(
      await readJson(join(saved, still.asset.path)),
    );
    assert.equal(new Set(index.frames.map((frame) => frame.path)).size, 1);
    const conf = { ffmpeg: process.env.ZIMOTION_FFMPEG };
    await assert.rejects(inspectVideo(webm, info.sheet, conf), {
      code: "EEXIST",
    });
    assert.equal(sha(await readFile(info.sheet)), info.sheetSha256);
    const before = await readdir(root);
    for (const frames of [[-1], [1, 1], [], [6]])
      await assert.rejects(
        inspectVideo(webm, join(root, "bad.png"), { ...conf, frames }),
        { code: "VIDEO_IMPORT" },
      );
    const next = join(root, "failed.zim");
    for (const patch of [
      { audio: true },
      { width: 0 },
      { width: 8193 },
      { start: 4, end: 4 },
      { end: 7 },
      { audio: 42 },
    ])
      await assert.rejects(
        importVideo(src, webm, next, {
          ...options,
          ...patch,
          ffmpeg: process.env.ZIMOTION_FFMPEG,
        }),
        { code: "VIDEO_IMPORT" },
      );
    await assert.rejects(importVideo(out, webm, next, options), {
      code: "VIDEO_IMPORT",
    });
    await assert.rejects(
      importVideo(src, webm, out, {
        ...options,
        ffmpeg: process.env.ZIMOTION_FFMPEG,
      }),
    );
    assert.deepEqual(await readdir(root), before);
    assert.deepEqual(
      await readFile(join(out, "assets/clip/LICENSE.txt")),
      await readFile(notice),
    );
  },
);
const manifest = {
  schemaVersion: 2,
  width: 192,
  height: 128,
  durationFrames: 17,
  fps: { numerator: 30000, denominator: 1001 },
  scenes: [
    { id: "a", kind: "typescript", entry: "scenes/main.js", durationFrames: 8 },
    { id: "b", kind: "html", entry: "scenes/main.html", durationFrames: 9 },
  ],
  shots: [
    { id: "one", scene: "a", sourceStartFrame: 0, startFrame: 0, endFrame: 8 },
    { id: "two", scene: "b", sourceStartFrame: 0, startFrame: 8, endFrame: 17 },
  ],
  outputs: [
    { id: "film", kind: "video", width: 192, height: 128, frame: 3 },
    { id: "poster", kind: "image", width: 321, height: 137, frame: 8 },
  ],
};
const imports = `import {loadVideo,paintVideo} from "/@zimotion/v1/video.js";
const clip=loadVideo("assets/clip/video.json");`;
const draw = `
const source=await clip;
if(!Object.isFrozen(source.index))throw new Error("Mutable video clock");
const sample=await paintVideo(c,source,f,{x:0,y:0,width:c.canvas.width,height:c.canvas.height},{reverse});
if(!sample || sample.pts!==source.index.frames[sample.index]?.pts)throw new Error("Missing or mismatched video sample");
const still=await source.frame(3);
if(still.sourceFrame!==4)throw new Error("Wrong source offset");
c.drawImage(still.image,0,0,20,20);
c.fillStyle="rgb("+[sample.sourceFrame,0,0].join(",")+")";
c.fillRect(20,0,20,20);
`;
const ts = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
${imports}
export default defineCanvas(async(c,f)=>{const reverse=false;${draw}});`;
const html = `<!doctype html><body style="margin:0"><canvas></canvas><script type="module">
${imports}
const target=document.querySelector("canvas"),c=target.getContext("2d");
target.width=innerWidth;target.height=innerHeight;
window.zimotion.onFrame(async f=>{const reverse=true;${draw}});
</script>`;
const ordinalAt = (n) =>
  selected.findLastIndex((k) => k <= (n < 8 ? n + 1 : 17 - (n - 8)));
test(
  "VFR video across TypeScript, HTML, poster crops, both seek directions and parallel render after the source project moves",
  { timeout: 140000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-video-vfr-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const src = join(root, "base.zim"),
      out = join(root, "portable.zim");
    await initProject(src, "program");
    const input = await movie(root, "variable");
    const contact = await cli(
      "video-info",
      input,
      join(root, "contact.png"),
      "--frame",
      "10",
      "--frame",
      "0",
      "--frame",
      "3",
    );
    assert.deepEqual(
      contact.samples.map(({ frame }) => frame),
      [0, 3, 10],
    );
    assert.equal(contact.sourceFrames, 12);
    assert.equal(contact.firstPts, 0);
    const grid = PNG.sync.read(await readFile(contact.sheet));
    assert.ok(grid.height > 0 && grid.width > 0);
    for (const { frame, pts } of contact.samples)
      assert.equal(
        (pts * contact.timeBase.numerator * 30000) /
          (1001 * contact.timeBase.denominator),
        selected[frame],
      );
    const report = await cli(
      "video-import",
      src,
      input,
      out,
      "--input-sha256",
      contact.inputSha256,
      "--source",
      options.source,
      "--license",
      options.license,
      "--id",
      options.id,
      "--audio",
      "--start",
      "1",
      "--end",
      "11",
    );
    const { raw, index } = await checkIndex(
      input,
      out,
      report,
      selected,
      1,
      11,
    );
    await rm(input);
    const { modules } = getSceneSdk(["video"]);
    for (const name of ["video", "layout", "media", "clock"])
      assert.ok(modules.find((item) => item.name === name).declaration.length);
    const program = {
      ...manifest,
      audio: [
        {
          id: "sync",
          startFrame: 0,
          endFrame: 17,
          source: { kind: "wav", path: index.audio.path },
          gain: 1,
        },
      ],
    };
    const list = await readJson(join(out, "assets/manifest.json"));
    const padding = Buffer.alloc(4194304, 29);
    list.assets.push({
      path: "assets/pad.bin",
      id: "large",
      sha256: sha(padding),
      mimeType: "application/octet-stream",
      source: "unit test",
      license: "MIT",
    });
    for (const [name, content] of [
      ["zimotion.json", JSON.stringify(program)],
      ["scenes/main.ts", ts],
      ["scenes/main.html", html],
      ["assets/pad.bin", padding],
      ["assets/manifest.json", JSON.stringify(list)],
    ])
      await writeFile(join(out, name), content);
    const project = join(root, "moved.zim");
    await rename(out, project);
    const opt = { variant: "film" },
      snap = openProgram(project, opt);
    const renderer = await createBrowserRenderer(
      snap.project,
      snap.resources,
      browser,
    );
    const frames = new Map();
    function verifyPixel(png, n) {
      const { data, width: w, height: h } = PNG.sync.read(png);
      assert.equal(data[0], raw[4 * stride]);
      assert.equal(data[20 * 4], ordinalAt(n));
      assert.equal(
        data[4 * (w * h - 1)],
        raw[ordinalAt(n) * stride],
        "display frame " + n,
      );
    }
    try {
      for (const n of [
        8, 0, 16, 1, 12, 4, 8, 16, 10, 7, 0, 2, 3, 5, 6, 9, 11, 13, 14, 15,
      ]) {
        const png = await renderer.capture(n);
        verifyPixel(png, n);
        if (frames.has(n)) assert.ok(frames.get(n).equals(png), "repeat " + n);
        frames.set(n, png);
      }
    } finally {
      await renderer.close();
    }
    const still = await snapshotProject(
      project,
      join(root, "poster.png"),
      undefined,
      browser,
      { variant: "poster" },
    );
    const png = await readFile(still.path);
    assert.equal(PNG.sync.read(png).width, 321);
    verifyPixel(png, 8);
    const quality = await checkVisualQuality(
      project,
      join(root, "qc"),
      [0, 1, 7, 8, 10, 16],
      browser,
      { ...opt, verifySeek: true },
    );
    assert.ok(quality.seek.matched);
    const job = await startRenderJob(
      project,
      join(root, "render"),
      2,
      false,
      opt,
    );
    assert.equal(
      (await readJson(join(job.directory, "snapshot.json"))).storage,
      "sha256-v1",
    );
    await writeFile(join(project, index.frames[0].path), "damaged");
    assert.throws(() => openProgram(project, opt), { code: "ASSET_DIGEST" });
    await rm(project, { recursive: true, force: true });
    const done = await waitForJob(job.directory);
    assert.equal(done.phase, "succeeded", done.diagnostic);
    assert.equal(done.output.stream.nb_read_frames, 17);
    assert.equal(done.output.stream.audio.samples, audioAt(17));
    const film = await reference(done.output.video);
    const size = manifest.width * manifest.height * 3;
    assert.equal(film.length, size * 17);
    for (const [n, value] of frames) {
      assert.ok(
        (await readFile(join(done.output.frames, file(n)))).equals(value),
        "parallel frame " + n,
      );
      const center =
        film[
          n * size +
            3 * ((manifest.height / 2) * manifest.width + manifest.width / 2)
        ];
      assert.ok(
        Math.abs(center - raw[ordinalAt(n) * stride]) < 6,
        "encoded frame " + n,
      );
    }
  },
);
