import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  writeFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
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

test(
  "review distinguishes unchanged, targeted and unexpected sampled PNG changes",
  { timeout: 150000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-review-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const args = {
      project: "a",
      revision: "b",
      output: "review",
      shot: "rings",
      frames: [25, 25, 24],
    };
    await client.run("init", { directory: "a" });
    await client.run("init", { directory: "b" });
    const review = (patch = {}) => client.run("review", { ...args, ...patch });
    const unchanged = await review();
    assert.equal(unchanged.verdict, "no_visible_change");
    assert.deepEqual(unchanged.frames, [0, 12, 23, 24, 25, 36, 47]);
    const html = join(root, "b", "scenes", "rings.html");
    await writeFile(
      html,
      (await readFile(html, "utf8")) + "<style>body{opacity:0.4}</style>",
    );
    const result = await review();
    assert.equal(result.verdict, "target_only");
    assert.deepEqual(result.targetFrames, [24, 25, 36, 47]);
    const report = JSON.parse(await readFile(result.report, "utf8"));
    const change = report.samples.find((item) => item.frame === 25);
    assert.equal(change.shot, "rings");
    const image = (side) =>
      readFile(join(dirname(result.report), change[side].image));
    assert.notDeepEqual(await image("before"), await image("after"));
    const outside = await review({ shot: "seek" });
    assert.equal(outside.verdict, "unexpected_changes");
    assert.deepEqual(outside.unexpectedFrames, result.targetFrames);
    const invalid = await client.call("review", { ...args, shot: "missing" });
    assert.equal(invalid.structuredContent.code, "REVIEW_SHOT");
    await client.run("init", { directory: "other", template: "html" });
    const mismatch = await client.call("review", {
      ...args,
      revision: "other",
    });
    assert.equal(mismatch.structuredContent.code, "REVIEW_LAYOUT");
  },
);

test(
  "quality reports blank and repeated samples with real PNG evidence",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-quality-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const { directory } = await client.run("init", {
      directory: "demo",
      template: "html",
    });
    const args = { project: "demo", output: "quality", frames: [2, 1, 2] };
    const normal = await client.run("quality", args);
    assert.deepEqual(normal.warnings, []);
    await writeFile(
      join(directory, "scenes", "rings.html"),
      `<!doctype html><body><script>
 window.zimotion.onFrame(({frame})=>{
 document.body.style.background=frame===0?"#080808":frame===1?"#f7f7f7":frame===2?"red":"linear-gradient(90deg,red,blue)";
 });
 </script></body>`,
    );
    const result = await client.run("quality", args);
    assert.deepEqual(result.frames, [0, 1, 2, 12, 23]);
    assert.deepEqual(
      result.warnings.map((w) => [w.frame, w.code]),
      [
        [0, "near_black"],
        [1, "near_white"],
        [2, "solid_color"],
        [23, "repeated_sample"],
      ],
    );
    assert.equal(result.warnings[3].previousFrame, 12);
    const report = JSON.parse(await readFile(result.report, "utf8"));
    assert.deepEqual(report.warnings, result.warnings);
    assert.equal(report.samples[0].metrics.darkRatio, 1);
    assert.equal(report.samples[1].metrics.lightRatio, 1);
    for (const sample of report.samples) {
      assert.equal(sample.shot, "rings");
      assert.ok(
        (await stat(join(dirname(result.report), sample.image))).size > 0,
      );
    }
  },
);

test(
  "HTML quality locates clipped, unsafe and small text without changing pixels",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-text-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const { directory } = await client.run("init", {
      directory: "demo",
      template: "html",
    });
    await writeFile(
      join(directory, "scenes", "rings.html"),
      `<!doctype html><meta charset="utf-8">
 <style>body{margin:0;background:#bbccee}p{position:absolute;left:100px;top:80px;margin:0;font:24px sans-serif;white-space:nowrap}
 .cut{width:32px;overflow:hidden}.edge{left:4px; font-size:8px}</style>
 <p id="copy">一行中文长标题</p><p style="opacity:0;left:-80px;font-size:4px">隐藏</p>
 <script>window.zimotion.onFrame(({frame})=>{
 document.getElementById('copy').className=frame===0?'cut':frame===12?'edge':'';
 });</script>`,
    );
    const args = { project: "demo", output: "quality" };
    const result = await client.run("quality", args);
    assert.deepEqual(
      result.warnings.map((w) => [w.frame, w.code]),
      [
        [0, "text_clipped"],
        [12, "text_unsafe"],
        [12, "text_small"],
      ],
    );
    assert.equal(result.warnings[0].layer, "rings");
    assert.equal(result.warnings[0].example.clip.right, 132);
    assert.equal(result.warnings[2].example.fontSize, 8);
    const report = JSON.parse(await readFile(result.report, "utf8"));
    assert.deepEqual(
      report.textLayers.map((l) => l.lines),
      [1, 1, 1],
    );
    const ref = await client.run("preview", { ...args, frames: result.frames });
    for (const sample of report.samples) {
      const read = (page) => readFile(join(dirname(page), sample.image));
      assert.deepEqual(await read(result.page), await read(ref.page));
    }
  },
);

test(
  "quality maps Canvas ink through drawing transforms and CSS scaling without changing captured pixels",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-canvas-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const { directory } = await client.run("init", {
      directory: "demo",
      template: "html",
    });
    await writeFile(
      join(directory, "scenes", "rings.html"),
      `<!doctype html><body style="margin:0;background:#aaccee">
 <canvas width="1280" height="720" style="width:640px;height:360px"></canvas>
 <script>
 const ctx=document.querySelector("canvas").getContext("2d");
 const hidden=document.createElement("canvas").getContext("2d");
 window.zimotion.onFrame(({frame})=>{
 hidden.fillText("offscreen",-50,1);
 ctx.setTransform(2,0,0,2,0,0);
 ctx.clearRect(0,0,640,360);
 ctx.font="24px sans-serif";
 if(frame===0)ctx.fillText("Clipped",-20,80);
 else if(frame===12){
 ctx.translate(10,90);
 ctx.rotate(Math.PI/2);
 ctx.font="8px sans-serif";
 ctx.strokeText("small",0,0);
 }else{
 ctx.textAlign="center";
 ctx.fillText("A long centered label constrained to a narrow space",540,100,100);
 }
 });
 </script></body>`,
    );
    const args = { project: "demo", output: "checks" };
    const quality = await client.run("quality", args);
    const refs = await client.run("preview", {
      ...args,
      frames: quality.frames,
    });
    const report = JSON.parse(await readFile(quality.report, "utf8"));
    assert.deepEqual(
      report.textLayers.map((item) => item.canvasLines),
      [1, 1, 1],
    );
    assert.deepEqual(
      quality.warnings.map((w) => [w.frame, w.code]),
      [
        [0, "text_clipped"],
        [12, "text_unsafe"],
        [12, "text_small"],
      ],
    );
    assert.equal(quality.warnings[0].example.source, "canvas");
    assert.equal(quality.warnings[2].example.fontSize, 8);
    for (const sample of report.samples) {
      const png = (page) => readFile(join(dirname(page), sample.image));
      assert.deepEqual(await png(quality.page), await png(refs.page));
    }
  },
);
