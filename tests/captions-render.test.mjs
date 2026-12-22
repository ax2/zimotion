import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { browserOptions } from "../scripts/fixtures.mjs";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import {
  checkVisualQuality,
  initProject,
  openProgram,
  prepareVisualEvidence,
  reviewProject,
  snapshotProject,
  startRenderJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";
const exec = promisify(execFile);
async function cli(...args) {
  const { stdout } = await exec(
    process.execPath,
    ["scripts/zimotion.mjs", ...args],
    { windowsHide: true },
  );
  return JSON.parse(stdout);
}
const program = {
  schemaVersion: 2,
  width: 480,
  height: 270,
  durationFrames: 18,
  fps: { numerator: 30000, denominator: 1001 },
  scenes: [
    {
      id: "a",
      kind: "typescript",
      entry: "scenes/main.js",
      durationFrames: 12,
    },
    { id: "b", kind: "html", entry: "scenes/main.html", durationFrames: 10 },
  ],
  shots: [
    { id: "one", scene: "a", sourceStartFrame: 4, startFrame: 0, endFrame: 8 },
    { id: "two", scene: "b", sourceStartFrame: 0, startFrame: 8, endFrame: 18 },
  ],
  outputs: [
    { id: "film", kind: "video", width: 480, height: 270, frame: 9 },
    { id: "poster", kind: "image", width: 241, height: 421, frame: 9 },
  ],
  audio: [
    {
      id: "beat",
      startFrame: 2,
      endFrame: 14,
      source: { kind: "tone", frequency: 660 },
      gain: 0.3,
      fadeOutFrames: 2,
    },
  ],
};
const drawing = `
if(!captions || !audio || audio.globalFrame!==captions.globalFrame ||
  !Object.isFrozen(captions) || !Object.isFrozen(captions.cues)) throw new Error("Missing clock");
const title=captions.cues.find(item=>item.track==="title"),scene=captions.cues.find(item=>item.track==="pulse");
if(title && (!Object.isFrozen(title) || !Object.isFrozen(title.word))) throw new Error("Mutable caption");
if(Boolean(title)!==Boolean(audio.cues.length)) throw new Error("Audio boundary mismatch");
c.fillStyle="#244065";
c.fillRect(0,0,c.canvas.width,c.canvas.height);
c.fillStyle="rgb("+[frame*10, title?.word ? (title.word.index+1)*40:0, scene?255:0].join(",")+")";
c.fillRect(0,0,20,20);
`;
const ts = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{frame,captions,audio})=>{${drawing}});`;
const html = `<!doctype html><body style="margin:0"><canvas></canvas><script>
const target=document.querySelector("canvas"),c=target.getContext("2d");
target.width=innerWidth;target.height=innerHeight;
window.zimotion.onFrame(({frame,captions,audio})=>{${drawing}});
</script>`;
const vtt =
  "WEBVTT\n\n00:00.067 --> 00:00.467\n开场，<00:00.200>跟随<00:00.367>光线。\n";
const srt = "1\n00:00:00,167 --> 00:00:00,400\nSignal.\n";
const file = (n) => String(n).padStart(6, "0") + ".png";
const browser = browserOptions();

test(
  "TS and HTML see the same immutable word, audio and caption times; automatic overlay, local previews and film agree",
  { timeout: 130000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-timed-"));
    const src = join(root, "src.zim"),
      one = join(root, "one.zim"),
      project = join(root, "both.zim");
    t.after(() => rm(root, { force: true, recursive: true }));
    await initProject(src, "program");
    for (const [name, content] of [
      ["zimotion.json", JSON.stringify(program)],
      ["scenes/main.ts", ts],
      ["scenes/main.html", html],
    ])
      await writeFile(join(src, name), content);
    const a = join(root, "a.vtt"),
      b = join(root, "b.srt");
    await writeFile(a, vtt);
    await writeFile(b, srt);
    const imported = await cli(
      "caption-import",
      src,
      a,
      one,
      "--id",
      "title",
      "--language",
      "zh",
    );
    assert.equal(imported.track.cues, 1);
    const second = await cli(
      "caption-import",
      one,
      b,
      project,
      "--id",
      "pulse",
      "--mode",
      "scene",
    );
    assert.equal(second.track.startFrame, 5);
    const saved = await cli(
      "caption-export",
      project,
      join(root, "out.vtt"),
      "--id",
      "title",
    );
    assert.equal(saved.wordTimingsOmitted, 0);
    assert.match(
      await readFile(saved.path, "utf8"),
      /跟随<00:00:00\.367>光线。/u,
    );
    const opts = { variant: "film", verifySeek: true, verifyCaptions: true };
    const quality = await checkVisualQuality(
      project,
      join(root, "qc"),
      [],
      browser,
      opts,
    );
    assert.ok(quality.seek.matched);
    assert.equal(quality.captions[0].sampledWords, 3);
    assert.equal(quality.captions[1].sampled, 1);
    // Both scenes react to the pulse's presence but disregard its text.
    // The visible overlay must not hide this signal.
    const pulse = quality.frames.filter((n) => n >= 5 && n < 12);
    assert.ok(pulse.includes(5) && pulse.includes(8));
    assert.deepEqual(quality.captionChecks, [
      { track: "pulse", frames: pulse, unchangedFrames: pulse },
    ]);
    assert.deepEqual(
      quality.warnings
        .filter((w) => w.code === "caption_unchanged")
        .map((w) => [w.frame, w.track]),
      pulse.map((f) => [f, "pulse"]),
    );
    const packet = await prepareVisualEvidence(
      project,
      quality.report,
      join(root, "pulse.png"),
      {
        instruction: "Check the drawing.",
        frames: [8],
      },
    );
    assert.match(packet.request.instructions, /caption_unchanged/);
    assert.ok(packet.samples[0].warnings.includes("caption_unchanged"));
    const untouched = await prepareVisualEvidence(
      project,
      quality.report,
      join(root, "opening.png"),
      {
        instruction: "Check the opening.",
        frames: [0],
      },
    );
    assert.doesNotMatch(untouched.request.instructions, /caption_unchanged/);
    const report = JSON.parse(await readFile(quality.report));
    assert.ok(
      report.textLayers.some(
        (text) =>
          text.layer === "$captions" && text.frame === 8 && text.lines === 1,
      ),
    );
    assert.equal(
      report.warnings.some((w) => w.code.startsWith("text_")),
      false,
    );
    const result = await reviewProject(
      one,
      project,
      join(root, "changes"),
      "one",
      [],
      browser,
      { variant: "film" },
    );
    assert.equal(result.verdict, "unexpected_changes");
    assert.ok(
      result.targetFrames.includes(5) && result.unexpectedFrames.includes(8),
    );
    assert.ok(
      result.targetFrames.every((n) => n >= 5) &&
        result.unexpectedFrames.every((n) => n < 12),
    );
    const still = await checkVisualQuality(
      project,
      join(root, "qc"),
      [],
      browser,
      { variant: "poster", verifyCaptions: true },
    );
    assert.deepEqual(still.frames, [9]);
    assert.deepEqual(still.captionChecks, []);
    assert.equal(still.captions[0].sampledWords, 1);
    const inspection = await chromium.launch(
      browser.executablePath ? browser : { channel: "chromium" },
    );
    try {
      const page = await inspection.newPage();
      await page.goto(pathToFileURL(quality.page).href);
      const index = quality.frames.indexOf(8);
      await page.locator("#gallery button").nth(index).click();
      assert.equal(await page.locator("#tracks li").count(), 2);
      assert.equal(await page.locator("#tracks mark").textContent(), "跟随");
      await page.locator("#gallery button").first().click();
      assert.equal(await page.locator("#tracks").textContent(), "当前帧无字幕");
      await page.goto(pathToFileURL(quality.viewer).href);
      assert.ok(
        (await page.locator("body").innerText()).includes(
          "替换字幕后画面未变 · pulse",
        ),
      );
    } finally {
      await inspection.close();
    }
    const snapshot = openProgram(project, { variant: "film" });
    const renderer = await createBrowserRenderer(
      snapshot.project,
      snapshot.resources,
      browser,
    );
    const samples = new Map();
    try {
      for (const frame of [
        8, 0, 2, 3, 5, 4, 6, 7, 1, 8, 9, 10, 11, 12, 13, 16, 15, 14, 17,
      ]) {
        const png = await renderer.capture(frame);
        if (samples.has(frame)) assert.ok(png.equals(samples.get(frame)));
        samples.set(frame, png);
        const { width, height, data } = PNG.sync.read(png);
        const local = frame < 8 ? frame + 4 : frame - 8;
        const expected =
          frame < 2 || frame >= 14 ? 0 : frame < 6 ? 40 : frame < 11 ? 80 : 120;
        assert.deepEqual(
          [...data.subarray(0, 4)],
          [local * 10, expected, frame >= 5 && frame < 12 ? 255 : 0, 255],
        );
        let bright = 0;
        for (
          let i = 4 * width * Math.floor(height / 2);
          i < data.length;
          i += 4
        )
          if (data[i] > 168) bright++;
        assert.equal(bright > 20, expected > 0, "overlay at " + frame);
      }
    } finally {
      await renderer.close();
    }
    const job = await startRenderJob(project, join(root, "jobs"), 2, false, {
      variant: "film",
    });
    await rm(project, { recursive: true, force: true });
    const finished = await waitForJob(job.directory);
    assert.equal(finished.phase, "succeeded", finished.diagnostic);
    assert.equal(finished.output.stream.nb_read_frames, 18);
    assert.equal(finished.output.stream.audio.samples, 28829);
    const picture = (
      await exec(
        process.env.ZIMOTION_FFMPEG || "ffmpeg",
        [
          "-v",
          "error",
          "-xerror",
          "-i",
          finished.output.video,
          "-map",
          "0:v:0",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "pipe:1",
        ],
        { encoding: "buffer", maxBuffer: 9 * 1024 * 1024, windowsHide: true },
      )
    ).stdout;
    const stride = program.width * program.height * 3;
    assert.equal(picture.length, stride * 18);
    for (let n = 0; n < 18; n++) {
      const raw = picture.subarray(n * stride, (n + 1) * stride);
      const encodedWord = raw[(8 * program.width + 8) * 3 + 1];
      const expected = n < 2 || n >= 14 ? 0 : n < 6 ? 40 : n < 11 ? 80 : 120;
      assert.ok(Math.abs(encodedWord - expected) < 15, "encoded word " + n);
      let ink = 0;
      for (let i = stride / 2; i < stride; i += 3) if (raw[i] > 168) ink++;
      assert.equal(ink > 20, n >= 2 && n < 14, "encoded overlay " + n);
    }
    for (const [frame, png] of samples)
      assert.ok(
        (await readFile(join(finished.output.frames, file(frame)))).equals(png),
        "Worker mismatch at " + frame,
      );
  },
);

test(
  "canvas layout balances text, preserves grapheme clusters, measures without drawing, and rejects an overflowing overlay",
  { timeout: 45000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-type-"));
    t.after(() => rm(root, { force: true, recursive: true }));
    const src = join(root, "type.zim");
    await initProject(src, "program");
    const manifest = join(src, "zimotion.json");
    const base = JSON.parse(await readFile(manifest));
    const project = { ...base, width: 480, height: 360 };
    await writeFile(manifest, JSON.stringify(project));
    await writeFile(
      join(src, "scenes/main.ts"),
      `import {defineCanvas,fitText,measureTextBlock,paintCaptions} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{view})=>{
   c.fillStyle="#16343c"; c.fillRect(0,0,view.width,view.height);
   c.font="15px monospace";c.textAlign="right";c.textBaseline="middle";c.fillStyle="#ff3344";
   const state=()=>[c.font,c.textAlign,c.textBaseline,c.fillStyle].join("|");
   const before=state();
   const untouched=()=>c.getImageData(0,0,480,360).data.every((n,i)=>n===[22,52,60,255][i%4]);
   const box={x:40,y:20,width:220,height:150};
   const style={min:21,max:21,lineHeight:1.5,family:"monospace"};
   const copy="AAAA BBBB CCCC DDD";
   const first=measureTextBlock(c,copy,{...box,width:195},style);
   const balanced=measureTextBlock(c,copy,{...box,width:195},{...style,wrap:"balanced"});
   const gap=(result:typeof first)=>Math.abs(result.lines[0]!.value.length-result.lines[1]!.value.length);
   if(first.lines.length!==2||balanced.lines.length!==2 || gap(first)<=gap(balanced))throw new Error("Unbalanced: "+JSON.stringify({first,balanced}));
   const forced=measureTextBlock(c,"Hi!\\n再见。",box,style);
   if(forced.lines.length!==2 || forced.lines[1]?.value!=="再见。")throw new Error("Hard break changed");
   const word=measureTextBlock(c,"á".repeat(22),{...box,width:90},{...style,wrap:"balanced"});
   if(word.lines.some(item=>item.value.length%2)||word.lines.map(line=>line.value).join("")!=="á".repeat(22))
     throw new Error("Grapheme split");
   const title="沿着光，走进《星河》。";
   const result=measureTextBlock(c,title,{...box,width:130},{...style,wrap:"balanced"});
   if(result.lines.some(line=>/^[，、》。]/u.test(line.value)||line.value.endsWith("《")))throw new Error("Punctuation drift "+JSON.stringify(result));
   if(!untouched()||state()!==before)throw new Error("Measuring changed the drawing");
   const actual=fitText(c,copy,{...box,width:195},{...style,wrap:"balanced"});
   if(untouched()||JSON.stringify(actual)!==JSON.stringify(balanced)||state()!==before)throw new Error("Measurement and paint disagree");
   const lines=paintCaptions(c,[{text:"早上好。"}, {text:"Good morning."}],{color:"#96ffcc",max:18});
   if(lines.length!==2 || state()!==before||lines.some(line=>line.left<24||line.right>456||line.bottom>342))
     throw new Error("Bad multilingual caption bounds");
});`,
    );
    const image = await snapshotProject(
      src,
      join(root, "text.png"),
      0,
      browser,
    );
    const pixels = PNG.sync.read(await readFile(image.path));
    assert.equal(pixels.width, 480);
    let ink = 0;
    for (
      let i = pixels.width * pixels.height * 2;
      i < pixels.data.length;
      i += 4
    )
      if (pixels.data[i + 1] > 128 && pixels.data[i + 1] > pixels.data[i] + 38)
        ink++;
    assert.ok(ink > 20);
    await writeFile(
      manifest,
      JSON.stringify({
        ...project,
        captions: [
          {
            id: "a",
            mode: "overlay",
            cues: [
              {
                text: "ABCDEFG ".repeat(400).trim(),
                startFrame: 0,
                endFrame: 1,
              },
            ],
          },
        ],
      }),
    );
    const path = join(root, "failed.png");
    await assert.rejects(
      snapshotProject(src, path, 0, browser),
      /does not fit/,
    );
    await assert.rejects(readFile(path), { code: "ENOENT" });
  },
);
