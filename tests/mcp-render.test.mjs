import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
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
import fixture from "../examples/m2/afterlight-plan.json" with { type: "json" };
import {
  buildCreativeProject,
  editCreativePlan,
  planToFile,
  readCreativeJson,
  cancelJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";

async function terminal(client, directory, timeout = 90000) {
  const deadline = Date.now() + timeout;
  do {
    const status = await client.run("jobs", { action: "status", directory });
    if (!["queued", "rendering", "encoding"].includes(status.phase))
      return status;
    await setTimeout(100);
  } while (Date.now() < deadline);
  assert.fail("Timed out waiting for render job");
}

test(
  "compare-frames checks short-lived changes in real jobs through MCP and the offline CLI after relocation",
  { timeout: 100000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-region-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const project = await mkdtemp(join(root, "original-"));
    await writeFile(
      join(project, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 1,
        width: 91,
        height: 55,
        durationFrames: 7,
        fps: { numerator: 24000, denominator: 1001 },
        scenes: [
          {
            id: "take",
            entry: "paint.html",
            kind: "html",
            startFrame: 0,
            endFrame: 7,
          },
        ],
      }),
    );
    const paths = [],
      pins = [];
    for (const workers of [1, 2]) {
      await writeFile(
        join(project, "paint.html"),
        `<!doctype html>
        <body style="margin:0"><canvas width="91" height="55"></canvas>
        <script>
        const ctx=document.querySelector("canvas").getContext("2d");
        window.zimotion.onFrame(({frame})=>{
          ctx.fillStyle="#203040";ctx.fillRect(0,0,91,55);
          if(${workers}===2){
            ctx.fillStyle="#a04020";ctx.fillRect(frame,4,4,5);
            if(frame===4||frame===5)ctx.fillRect(23,41,4,2);
          }
        });
        </script>`,
      );
      const p = await client.run("render", {
        project,
        output: "jobs",
        workers,
        framesOnly: true,
      });
      const done = await terminal(client, p.directory);
      assert.equal(done.phase, "succeeded", done.diagnostic);
      const path = join(root, "saved-" + workers);
      await rename(p.directory, path);
      paths.push(path);
      pins.push(done.output.frameSequence.sha256);
    }
    await rm(join(project, "paint.html"));
    const [directory, revision] = paths;
    const args = {
      directory,
      revision,
      output: "analysis",
      beforeSha256: pins[0],
      afterSha256: pins[1],
    };
    assert.ok((await client.call("compare_frames", { ...args, x: 0 })).isError);
    const request = await client.call("compare_frames", {
      ...args,
      x: 25,
      y: 40,
      width: 60,
      height: 7,
      proof: true,
    });
    assert.ok(!request.isError, request.content[0].text);
    assert.equal(request.content.length, 1);
    const ticket = request.structuredContent;
    const done = await terminal(client, ticket.directory);
    assert.equal(done.phase, "succeeded", done.diagnostic);
    assert.equal(done.output.differentFiles, 7);
    assert.equal(done.output.full.changedFrames, 7);
    assert.equal(done.output.region.changedPixels, 8);
    assert.equal(done.output.proof.frame, 4);
    assert.deepEqual(done.output.proof.crop, {
      x: 25,
      y: 40,
      width: 14,
      height: 7,
    });
    assert.ok((await stat(done.output.proof.path)).size > 100);
    assert.deepEqual(done.output.region.peak, {
      frame: 4,
      changedPixels: 4,
      bounds: { x: 25, y: 41, width: 2, height: 2 },
    });
    assert.deepEqual(done.output.region.ranges, [
      { startFrame: 4, endFrame: 6 },
    ]);
    const cli = fileURLToPath(
      new URL("../scripts/zimotion.mjs", import.meta.url),
    );
    const run = async (...argv) =>
      JSON.parse(
        (
          await promisify(execFile)(process.execPath, [cli, ...argv], {
            windowsHide: true,
          })
        ).stdout,
      );
    const check = await run(
      "compare-frames",
      directory,
      revision,
      join(root, "cli"),
      "--x",
      "25",
      "--y",
      "40",
      "--width",
      "60",
      "--height",
      "7",
      "--proof",
      "--wait",
    );
    assert.deepEqual(check.output, {
      ...done.output,
      proof: { ...done.output.proof, path: check.output.proof.path },
    });
    assert.deepEqual(await run("jobs", "status", check.directory), check);
    assert.ok(
      (
        await client.call("jobs", {
          directory: ticket.directory,
          action: "resume",
        })
      ).isError,
    );
  },
);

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
    const cover = await client.call("cover", {
      title: "光的余响",
      style: "ink",
      format: "square",
      effect: "glow",
      output: "cover.png",
    });
    assert.equal(cover.structuredContent.width, 1080);
    assert.deepEqual(
      Buffer.from(cover.content[1].data, "base64"),
      await readFile(cover.structuredContent.path),
    );
    const job = await client.run("render", {
      project,
      output: "jobs",
      workers: 2,
      crf: 18,
    });
    directory = job.directory;
    assert.equal(job.crf, 18);
    assert.equal(job.phase, "rendering");
    assert.equal(job.output, undefined);
    await client.run("jobs", { action: "cancel", directory });
    assert.equal((await terminal(client, directory)).phase, "cancelled");
    await client.close();
    await rename(project, join(root, "moved.zim"));
    client = await connect(root, "legacy");
    const resumed = await client.run("jobs", { action: "resume", directory });
    assert.equal(resumed.id, job.id);
    assert.equal(resumed.attempt, 2);
    const result = await terminal(client, directory);
    assert.equal(result.phase, "succeeded", result.diagnostic);
    assert.equal(result.output.stream.nb_read_frames, 48);
    assert.equal(result.crf, 18);
    assert.match(result.output.frameSequence.sha256, /^[0-9a-f]{64}$/u);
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
    const sample = await client.call("quality", args);
    const normal = sample.structuredContent;
    assert.deepEqual(normal.warnings, []);
    assert.equal(sample.content[1].type, "image");
    assert.equal(
      sample.content[1].data,
      await readFile(normal.sheet, "base64"),
    );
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
    assert.deepEqual(result.suggestedFrames, report.suggestedFrames);
    assert.deepEqual(
      result.suggestedFrames.map((s) => [s.frame, s.reason]),
      [
        [0, "signal"],
        [1, "signal"],
        [2, "signal"],
        [23, "last"],
      ],
    );
    assert.deepEqual(result.suggestedFrames.at(-1).codes, ["repeated_sample"]);
    assert.ok(!("colors" in report.samples[0]));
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
 <style>body{margin:0;overflow:hidden;background:#bbccee}p{position:absolute;left:100px;top:80px;margin:0;font:24px sans-serif;white-space:nowrap}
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

test(
  "provider and MCP exchange plans, edit the same shot and reproduce reviewed frames in the final video job",
  { timeout: 660000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-parity-"));
    const client = await connect(root);
    let job;
    t.after(async () => {
      await client.close();
      if (job) {
        cancelJob(job.directory);
        await waitForJob(job.directory, AbortSignal.timeout(15000));
      }
      await rm(root, { recursive: true, force: true });
    });
    const planned = join(root, "internal.json");
    await planToFile(fixture.request, planned, {
      async generateOutline(request) {
        assert.deepEqual(request, fixture.request);
        return fixture.outline;
      },
    });
    const external = join(root, "external.json");
    await writeFile(external, JSON.stringify(fixture));
    const base = await client.run("build", {
      plan: external,
      destination: "base.zim",
    });
    const change = {
      shot: "shot-2",
      title: "折叠的光",
      caption: "光在雾中留下折痕",
    };
    const agent = await client.run("edit", {
      plan: planned,
      output: "agent.json",
      ...change,
    });
    const sdk = await editCreativePlan(
      await readCreativeJson(external),
      join(root, "sdk.json"),
      change,
    );
    assert.deepEqual(
      await readCreativeJson(agent.path),
      await readCreativeJson(sdk.path),
    );
    const revised = await client.run("build", {
      plan: sdk.path,
      destination: "revised.zim",
    });
    const reference = await buildCreativeProject(
      await readCreativeJson(agent.path),
      join(root, "reference.zim"),
    );
    assert.deepEqual(revised.files, reference.files);
    for (const file of reference.files)
      assert.deepEqual(
        await readFile(join(reference.directory, file)),
        await readFile(join(revised.directory, file)),
        file,
      );
    const diff = await client.run("review", {
      project: base.directory,
      revision: reference.directory,
      output: "review",
      shot: change.shot,
      frames: [132],
    });
    assert.equal(diff.verdict, "target_only");
    assert.ok(diff.targetFrames.includes(132));
    const { samples } = JSON.parse(await readFile(diff.report, "utf8"));
    assert.deepEqual(
      samples.map((s) => s.frame),
      [0, 45, 89, 90, 132, 135, 179, 180, 240, 299],
    );
    job = await client.run("render", {
      project: revised.directory,
      output: "jobs",
      workers: 2,
    });
    const result = await terminal(client, job.directory, 600000);
    assert.equal(result.phase, "succeeded", result.diagnostic);
    assert.equal(result.output.stream.nb_read_frames, 300);
    assert.ok((await stat(result.output.video)).size > 0);
    for (const sample of samples) {
      const file = String(sample.frame).padStart(6, "0") + ".png";
      assert.deepEqual(
        await readFile(join(result.output.frames, file)),
        await readFile(join(dirname(diff.report), sample.after.image)),
        file,
      );
    }
  },
);
