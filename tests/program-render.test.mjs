import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
        render: true,
        workers: 2,
      });
      assert.ok(!response.isError, response.content[0].text);
      const { outputs, sheet, report } = response.structuredContent;
      assert.equal(response.content[1].data, await readFile(sheet, "base64"));
      const [badge, reel] = outputs;
      assert.equal(badge.frame, 5);
      assert.equal(badge.width, 511);
      assert.equal(badge.job, undefined);
      assert.equal(reel.frame, 4);
      assert.ok(reel.job.directory);
      const job = await waitForJob(reel.job.directory);
      assert.equal(job.phase, "succeeded", job.diagnostic);
      assert.equal(job.output.stream.nb_read_frames, 8);
      assert.equal(job.output.stream.avg_frame_rate, "24000/1001");
      assert.equal(job.output.stream.width, 290);
      assert.equal(
        await sha(reel.path),
        await sha(join(job.output.frames, "000004.png")),
      );
      assert.deepEqual(
        JSON.parse(await readFile(report, "utf8")).outputs,
        outputs,
      );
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
    };
    const ok = await client.run("quality", args);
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
