import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { connect } from "./mcp-client.mjs";
import { waitForJob } from "../dist/packages/application/src/v1.js";
const exec = promisify(execFile);
const sha = async (p) =>
  createHash("sha256")
    .update(await readFile(p))
    .digest("hex");
const cli = async (...args) =>
  JSON.parse(
    (
      await exec(process.execPath, ["scripts/zimotion.mjs", ...args], {
        windowsHide: true,
      })
    ).stdout,
  );
const data = { title: "程序创作", accent: "#22aaff", energy: 0.6 };

test(
  "a finished movie links exact held frames and half-second lead-ins on the offline production page",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zm-holds-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const dir = join(root, "test.zim");
    await cli("init", dir, "--template", "program");
    const manifest = join(dir, "zimotion.json");
    const source = JSON.parse(await readFile(manifest, "utf8"));
    source.durationFrames =
      source.shots[0].endFrame =
      source.scenes[0].durationFrames =
        36;
    source.fps = { numerator: 24000, denominator: 1001 };
    source.outputs = [
      { id: "custom", kind: "video", width: 216, height: 144, frame: 20 },
    ];
    await writeFile(manifest, JSON.stringify(source));
    await writeFile(
      join(dir, "scenes", "main.ts"),
      `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((ctx, {frame:f}) => {
  const channel = f>=16 && f<24 ? 190 : f>=28 && f<34 ? 220 : f * 3;
  ctx.fillStyle = "rgb(0, "+channel+", 50)";
  ctx.fillRect(0,0,216,144);
});`,
    );
    const result = await cli(
      "produce",
      dir,
      join(root, "movies"),
      "--render",
      "--workers",
      "2",
      "--wait",
    );
    const job = result.outputs[0].job;
    const summary = job.output.frameSequence;
    assert.equal(summary.heldFrames, 14);
    assert.equal(summary.holdCount, 2);
    assert.deepEqual(
      summary.longestHolds.map((h) => [h.startFrame, h.endFrame]),
      [
        [16, 24],
        [28, 34],
      ],
    );
    const html = await readFile(result.page, "utf8");
    assert.doesNotMatch(html, /<script/iu);
    assert.ok(!html.includes(root));
    const href = (file) =>
      relative(result.directory, file).split(sep).join("/");
    assert.ok(html.includes(href(job.output.video) + "#t=0.167"));
    assert.ok(html.includes(href(job.output.video) + "#t=0.668"));
    assert.ok(html.includes(href(join(job.output.frames, "000016.png"))));
    assert.match(html, /#16–23/u);
    assert.match(html, /#28–33/u);
  },
);

test(
  "a custom TypeScript program and HTML project both support named outputs, inline overrides, local data and real jobs",
  { timeout: 175000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-production-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const file = join(root, "data.json");
    await writeFile(file, JSON.stringify(data));
    for (const template of ["program", "page"]) {
      const { directory: project } = await client.run("init", {
        template,
        directory: template + ".zim",
      });
      const manifest = join(project, "zimotion.json");
      const source = JSON.parse(await readFile(manifest, "utf8"));
      source.durationFrames = 8;
      source.shots[0].endFrame = source.scenes[0].durationFrames = 8;
      source.fps = { numerator: 24000, denominator: 1001 };
      source.outputs = [
        { id: "badge", kind: "image", width: 511, height: 389, frame: 5 },
        { id: "reel", kind: "video", width: 290, height: 476, frame: 4 },
      ];
      await writeFile(manifest, JSON.stringify(source));
      const before = await sha(manifest);
      const response = await client.call("produce", {
        project,
        output: "proofs",
        data,
        checkProofs: template === "program",
        render: true,
        ...(template === "program" && { crf: 18 }),
        workers: 2,
      });
      assert.ok(!response.isError, response.content[0].text);
      const { outputs, sheet, report } = response.structuredContent;
      assert.equal(response.content[1].data, await readFile(sheet, "base64"));
      const [badge, reel] = outputs;
      for (const proof of outputs) {
        if (template === "page") {
          assert.ok(!("quality" in proof));
          continue;
        }
        const { quality } = proof;
        const report = JSON.parse(await readFile(quality.report, "utf8"));
        assert.deepEqual(report.frames, [proof.frame]);
        assert.equal(report.selected.id, proof.id);
        assert.equal(await sha(quality.report), quality.reportSha256);
        assert.equal(
          await sha(proof.path),
          await sha(join(dirname(quality.report), report.samples[0].image)),
        );
      }
      assert.equal(badge.frame, 5);
      assert.equal(badge.width, 511);
      assert.equal(badge.job, undefined);
      assert.equal(reel.frame, 4);
      assert.ok(reel.job.directory);
      const job = await waitForJob(reel.job.directory);
      assert.equal(job.phase, "succeeded", job.diagnostic);
      assert.equal(job.crf, template === "program" ? 18 : undefined);
      assert.equal(reel.job.crf, job.crf);
      assert.equal(job.output.stream.nb_read_frames, 8);
      assert.equal(job.output.stream.avg_frame_rate, "24000/1001");
      assert.equal(job.output.frameSequence.holdThresholdFrames, 5);
      assert.equal(job.output.stream.width, 290);
      assert.equal(
        await sha(reel.path),
        await sha(join(job.output.frames, "000004.png")),
      );
      assert.deepEqual(
        JSON.parse(await readFile(report, "utf8")).outputs,
        outputs,
      );
      const pack = {
        project,
        report,
        data,
        destination: template + "-delivery",
      };
      if (badge.quality) {
        const reportSha256 = await sha(report);
        assert.equal(reportSha256, response.structuredContent.reportSha256);
        assert.equal(await sha(job.output.video), job.output.videoSha256);
        assert.equal(job.output.proofSha256, reel.quality.imageSha256);
        const delivered = await client.run("handoff", {
          ...pack,
          reportSha256,
        });
        assert.deepEqual((await readdir(delivered.directory)).sort(), [
          "badge.png",
          "handoff.json",
          "index.html",
          "reel.mp4",
          "reel.png",
        ]);
        assert.equal(await sha(delivered.report), delivered.reportSha256);
        const originalReceipt = await readFile(delivered.report, "utf8");
        const receipt = JSON.parse(originalReceipt);
        const { files } = receipt;
        assert.equal(receipt.outputs[0].crf, undefined);
        assert.equal(receipt.outputs[1].crf, 18);
        assert.match(await readFile(delivered.page, "utf8"), /CRF 18/);
        const checked = await client.run("verify_handoff", {
          directory: delivered.directory,
          reportSha256: delivered.reportSha256,
        });
        assert.equal(checked.pinned, true);
        assert.equal(checked.files, files.length);
        assert.equal(
          checked.bytes,
          files.reduce((n, f) => n + f.bytes, 0),
        );
        for (const item of files)
          assert.equal(
            await sha(join(delivered.directory, item.path)),
            item.sha256,
          );
        const text =
          (await readFile(delivered.page, "utf8")) +
          (await readFile(delivered.report, "utf8"));
        assert.ok(
          !text.includes("程序创作") &&
            !text.includes("job-") &&
            !text.includes("production-"),
        );
        assert.ok(text.includes('src="reel.mp4"'));
        for (const [index, crf] of [
          [0, 18],
          [1, 52],
          [1, "18"],
        ]) {
          const invalid = structuredClone(receipt);
          invalid.outputs[index].crf = crf;
          await writeFile(delivered.report, JSON.stringify(invalid));
          const bad = await client.call("verify_handoff", {
            directory: delivered.directory,
          });
          assert.equal(bad.structuredContent.code, "HANDOFF_INTEGRITY");
        }
        await writeFile(delivered.report, originalReceipt);
        const receiptBytes = await readFile(report, "utf8");
        const wrong = JSON.parse(receiptBytes);
        wrong.outputs[1].job.crf = 17;
        await writeFile(report, JSON.stringify(wrong));
        const inconsistent = await client.call("handoff", {
          ...pack,
          destination: "wrong-crf",
        });
        assert.equal(inconsistent.structuredContent.code, "HANDOFF_INVALID");
        await writeFile(report, receiptBytes);
        const damaged = await readFile(job.output.video);
        damaged[damaged.length - 1] ^= 1;
        await writeFile(job.output.video, damaged);
        const unsafe = await client.call("handoff", {
          ...pack,
          destination: "changed-video",
        });
        assert.equal(unsafe.structuredContent.code, "HANDOFF_INVALID");
        assert.ok(!(await readdir(root)).includes("changed-video"));
      } else {
        const unverified = await client.call("handoff", pack);
        assert.equal(unverified.structuredContent.code, "HANDOFF_INVALID");
      }
      const shot = await cli(
        "snapshot",
        project,
        join(root, template + ".png"),
        "--variant",
        "badge",
        "--data",
        file,
      );
      assert.equal(shot.frame, 5);
      assert.equal(await sha(shot.path), await sha(badge.path));
      const defaults = await client.run("snapshot", {
        project,
        output: template + "-default.png",
        variant: "badge",
      });
      assert.notEqual(await sha(defaults.path), await sha(badge.path));
      const quality = await client.run("quality", {
        project,
        output: "quality",
        data: "data.json",
        variant: "badge",
      });
      assert.deepEqual(quality.frames, [5]);
      assert.deepEqual(quality.warnings, []);
      if (badge.quality) {
        assert.deepEqual(badge.quality.warningCodes, []);
        const report = JSON.parse(await readFile(badge.quality.report, "utf8"));
        assert.equal(report.inputsSha256, quality.inputsSha256);
        assert.equal(report.baseSha256, quality.baseSha256);
      }
      const preview = await client.run("preview", {
        project,
        output: "preview",
        data,
        variant: "badge",
      });
      assert.deepEqual(preview.frames, [5]);
      assert.equal(
        (await client.run("inspect", { project, variant: "reel" })).frame,
        4,
      );
      const bad = await client.call("render", {
        project,
        variant: "badge",
        output: "jobs",
      });
      assert.equal(bad.isError, true);
      assert.equal(await sha(manifest), before);
    }
  },
);

test(
  "one checked production isolates square clipping, supports direct feedback and discards a failed run",
  { timeout: 100000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zm-proofs-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const { directory: project } = await client.run("init", {
      directory: "custom.zim",
      template: "program",
    });
    const manifest = join(project, "zimotion.json");
    const config = JSON.parse(await readFile(manifest, "utf8"));
    config.inputs = { message: "A", broken: false };
    config.outputs = [
      { id: "wide", kind: "image", width: 376, height: 160, frame: 4 },
      { id: "square", kind: "image", width: 240, height: 240, frame: 7 },
    ];
    await writeFile(manifest, JSON.stringify(config));
    await writeFile(
      join(project, "scenes/main.ts"),
      `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{view,inputs,frame,output})=>{
 if(frame!==output?.frame)throw new Error("Render only the named proof");
 const square=view.width===view.height;
 if(square&&inputs?.broken)throw new Error("failed square");
 c.fillStyle="#162d48";c.fillRect(0,0,view.width,view.height);
 c.fillStyle="#fcbd61";c.font="bold 32px sans-serif";
 c.fillText(String(inputs?.message),28,square?7:60);
});`,
    );
    const path = join(root, "overrides.json");
    const inputs = { message: "READY" };
    await writeFile(path, JSON.stringify(inputs));
    const { baseSha256 } = await client.run("source", { project });
    const result = await cli(
      "produce",
      project,
      join(root, "production"),
      "--data",
      path,
      "--base-sha256",
      baseSha256,
      "--check-proofs",
    );
    const [wide, square] = result.outputs;
    assert.deepEqual(wide.quality.warningCodes, []);
    assert.ok(square.quality.warningCodes.includes("text_clipped"));
    const gallery = await readFile(result.page, "utf8");
    assert.ok(!gallery.includes("READY"));
    for (const proof of [wide, square]) {
      assert.ok(
        gallery.includes(
          relative(result.directory, proof.quality.viewer).split(sep).join("/"),
        ),
      );
      assert.match(
        await readFile(proof.quality.viewer, "utf8"),
        /<!doctype html>/iu,
      );
    }
    const args = {
      project,
      report: square.quality.report,
      data: inputs,
      frames: [7],
      instruction: "Check the headline.",
      output: "sample.png",
    };
    const evidence = await client.run("evidence", args);
    assert.equal(evidence.reportSha256, square.quality.reportSha256);
    assert.ok(evidence.samples[0].warnings.includes("text_clipped"));
    const response = await client.call("evidence", {
      ...args,
      output: "other.png",
      data: { message: "WRONG" },
    });
    assert.ok(response.isError);
    const notes = {
      schemaVersion: 1,
      reportSha256: evidence.reportSha256,
      entries: [
        {
          frame: 7,
          shot: evidence.samples[0].shot,
          decision: "revise",
          text: "Lower the text for square only.",
        },
      ],
    };
    const feedback = await client.run("context", {
      project,
      report: args.report,
      notes,
      files: ["scenes/main.ts"],
      modules: ["canvas"],
      instruction: args.instruction,
      data: inputs,
    });
    assert.deepEqual(feedback.request.input.review, {
      width: 240,
      height: 240,
      variant: "square",
      entries: notes.entries,
    });
    const handoff = join(root, "editable");
    await writeFile(join(project, "private.txt"), "DO NOT EXPORT");
    const portable = await cli(
      "handoff",
      project,
      result.report,
      handoff,
      "--data",
      path,
      "--editable",
      "--report-sha256",
      result.reportSha256,
    );
    const moved = join(root, "移去 复查");
    await rename(handoff, moved);
    const verified = await cli(
      "verify-handoff",
      moved,
      "--report-sha256",
      portable.reportSha256,
    );
    assert.equal(verified.pinned, true);
    assert.ok(verified.files >= 6);
    const inputsFile = join(moved, "inputs.json");
    assert.deepEqual(JSON.parse(await readFile(inputsFile, "utf8")), {
      ...config.inputs,
      ...inputs,
    });
    assert.ok(
      !(await readdir(join(moved, "project.zim"))).includes("private.txt"),
    );
    const replay = await cli(
      "snapshot",
      join(moved, "project.zim"),
      join(root, "verified.png"),
      "--variant",
      "square",
      "--data",
      inputsFile,
    );
    assert.equal(await sha(replay.path), await sha(square.path));
    const pack = {
      project,
      report: result.report,
      data: inputs,
      destination: handoff,
    };
    for (const overrides of [
      { reportSha256: "a".repeat(64) },
      { data: { message: "OTHER" } },
      { captions: ["unknown"] },
    ]) {
      const rejected = await client.call("handoff", { ...pack, ...overrides });
      assert.equal(rejected.structuredContent.code, "HANDOFF_INVALID");
    }
    const damaged = await readFile(square.path);
    damaged[damaged.length - 1] ^= 1;
    await writeFile(square.path, damaged);
    const corrupted = await client.call("handoff", pack);
    assert.equal(corrupted.structuredContent.code, "HANDOFF_INVALID");
    assert.ok(!(await readdir(root)).includes("editable"));
    const failure = await client.call("produce", {
      project,
      output: "failed",
      data: { broken: true },
      checkProofs: true,
      baseSha256,
    });
    assert.equal(failure.isError, true);
    assert.deepEqual(await readdir(join(root, "failed")), []);
    assert.equal(
      (await client.run("source", { project })).baseSha256,
      baseSha256,
    );
  },
);

test(
  "agent replaces drawing code once; all sizes recompose and retain their original data",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-agent-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const original = await client.run("init", {
      directory: "source.zim",
      template: "program",
    });
    const path = "scenes/main.ts";
    const baseline = await client.run("source", {
      project: original.directory,
      file: path,
    });
    const spec = structuredClone(baseline.project);
    assert.match(baseline.text, /defineCanvas/u);
    spec.inputs = { ratio: 0.25 };
    spec.outputs = [
      { id: "column", kind: "image", width: 101, height: 305, frame: 77 },
      { id: "row", kind: "image", width: 307, height: 104, frame: 30 },
    ];
    const code = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{inputs,view,output,frame})=>{
  if(!Object.isFrozen(inputs)||!Object.isFrozen(output)||output?.frame!==frame)throw new Error("unexpected output");
  const {width:w,height:h}=view;
  c.fillStyle="#122334";c.fillRect(0,0,w,h);
  c.fillStyle=h>w?"#22aa88":"#aa5544";c.fillRect(0,0,w*Number(inputs?.ratio),h);
});`;
    const changes = {
      schemaVersion: 1,
      baseSha256: baseline.baseSha256,
      files: [
        { path: "zimotion.json", text: JSON.stringify(spec) },
        { path, text: code },
      ],
    };
    const draft = await client.run("revise", {
      project: original.directory,
      destination: "draft.zim",
      changes,
    });
    const project = draft.directory;
    const out = join(root, "proofs");
    const first = await cli(
      "produce",
      project,
      out,
      "--variant",
      "row",
      "--variant",
      "column",
    );
    assert.deepEqual(
      first.outputs.map((o) => o.id),
      ["row", "column"],
    );
    for (const [i, { path }] of first.outputs.entries()) {
      const { width, data } = PNG.sync.read(await readFile(path));
      assert.equal(data.readUInt32BE(0), i === 0 ? 0xaa5544ff : 0x22aa88ff);
      assert.equal(data.readUInt32BE(Math.floor(width * 0.4) * 4), 0x122334ff);
    }
    const current = await client.run("source", { project, file: path });
    assert.equal(current.text, code);
    const updated = await client.run("revise", {
      project,
      destination: "revised.zim",
      changes: {
        schemaVersion: 1,
        baseSha256: current.baseSha256,
        files: [
          {
            path,
            text: code.replace(
              "w*Number(inputs?.ratio)",
              "w*(1-Number(inputs?.ratio))",
            ),
          },
        ],
      },
    });
    assert.equal(
      (await client.run("source", { project: original.directory })).baseSha256,
      baseline.baseSha256,
    );
    const next = await client.run("produce", {
      project: updated.directory,
      output: out,
    });
    for (const output of next.outputs) {
      const { width, data } = PNG.sync.read(await readFile(output.path));
      assert.notEqual(
        data.readUInt32BE(Math.floor(width * 0.4) * 4),
        0x122334ff,
      );
      assert.notEqual(
        await sha(output.path),
        await sha(first.outputs.find((o) => o.id === output.id).path),
      );
    }
  },
);

test(
  "quality can verify reverse frame access and keeps the conflicting pixels for diagnosis",
  { timeout: 60000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-seek-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const { directory } = await client.run("init", {
      template: "html",
      directory: "counter.zim",
    });
    const path = join(directory, "scenes", "rings.html");
    const args = {
      project: "counter.zim",
      output: "quality",
      verifySeek: true,
      verifyCaptions: true,
    };
    const ok = await client.run("quality", args);
    assert.deepEqual(ok.captionChecks, []);
    assert.deepEqual(ok.seek.frames, [...ok.frames].reverse());
    assert.equal(ok.seek.matched, true);
    const scene = await client.run("source", {
      project: "counter.zim",
      file: "scenes/rings.html",
    });
    const conflict =
      '<!doctype html><body><script>let visits=0;window.zimotion.onFrame(({frame})=>{document.body.style.background="rgb("+frame+", "+(++visits*22)+", 200)"})</script>';
    const changed = await client.run("revise", {
      project: directory,
      destination: "conflict.zim",
      changes: {
        schemaVersion: 1,
        baseSha256: scene.baseSha256,
        files: [{ path: "scenes/rings.html", text: conflict }],
      },
    });
    const bad = await cli(
      "quality",
      changed.directory,
      join(root, "inconsistent"),
      "--verify-seek",
    );
    assert.equal("captionChecks" in bad, false);
    assert.equal(bad.seek.matched, false);
    const differences = bad.warnings.filter((w) => w.code === "seek_mismatch");
    assert.deepEqual(
      differences.map((w) => w.frame),
      [23, 0],
    );
    assert.equal(differences[0].maxChannelDelta, 44);
    for (const warning of differences) {
      const read = (name) => sha(join(bad.report, "..", name));
      assert.ok(warning.changedPixels > 0);
      assert.notEqual(await read(warning.forward), await read(warning.reverse));
    }
    assert.equal(await readFile(path, "utf8"), scene.text);
  },
);
