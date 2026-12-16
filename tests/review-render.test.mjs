import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  mkdtemp,
  rename,
  rm,
  mkdir,
  readFile,
  writeFile,
  readdir,
} from "node:fs/promises";
import { PNG } from "pngjs";
import {
  checkVisualQuality,
  readProgramSource,
  reviewProject,
} from "../dist/packages/application/src/v1.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";

const cli = fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url));
const ref = (id, startFrame, endFrame) => ({
  id,
  scene: id,
  sourceStartFrame: 0,
  startFrame,
  endFrame,
});
const fixture = async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-check-frames-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const version of ["a", "b"]) {
    const dir = join(root, version);
    await mkdir(dir);
    await writeFile(
      join(dir, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 160,
        height: 90,
        fps: { numerator: 24, denominator: 1 },
        durationFrames: 12,
        scenes: [
          { id: "first", kind: "html", durationFrames: 6, entry: "title.html" },
          {
            id: "last",
            kind: "typescript",
            durationFrames: 6,
            entry: "closing.js",
          },
        ],
        shots: [ref("first", 0, 6), ref("last", 6, 12)],
        inputs: { wide: false, secret: "do-not-share" },
        outputs: [
          { id: "panel", kind: "image", frame: 8, width: 300, height: 100 },
        ],
      }),
    );
    await writeFile(
      join(dir, "title.html"),
      `<!doctype html><body style="margin:0"><canvas width="160" height="90"></canvas><script>
 const c=document.querySelector("canvas").getContext("2d");
 window.zimotion.onFrame(({frame})=>{
   c.fillStyle="#07090f";c.fillRect(0,0,160,90);
   c.fillStyle=${JSON.stringify(version)}==="b"&&frame===2?"#a05235":"#a05234";
   c.fillRect(155,84,1,1)
 });
</script>`,
    );
    await writeFile(
      join(dir, "closing.ts"),
      `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((g,f)=>{
 g.fillStyle="#e2d3b5";g.fillRect(0,0,innerWidth,innerHeight);
 g.fillStyle="#151a2f";g.fillRect(31,17,f.inputs!.wide?34:17,9);
 if(${version === "b"} && f.frame>=1 && f.frame<=3){
 g.fillStyle="white";g.fillRect(31,17,f.inputs!.wide?34:17,9);
 }
});`,
    );
  }
  return {
    root,
    a: join(root, "a"),
    b: join(root, "b"),
    out: join(root, "checks"),
  };
};

test(
  "SDK, CLI and MCP isolate a one-channel single-pixel edit, identify the shot and preserve evidence after moving",
  { timeout: 240000 },
  async (t) => {
    const { root, a, b, out } = await fixture(t);
    const { baseSha256 } = await readProgramSource(a),
      { baseSha256: revisionSha256 } = await readProgramSource(b);
    const browser = browserOptions();
    const opts = { baseSha256, revisionSha256 };
    await assert.rejects(
      reviewProject(a, b, out, "last", [], browser, {
        ...opts,
        revisionSha256: baseSha256,
      }),
      { code: "SOURCE_STALE", location: "revisionSha256" },
    );
    await assert.rejects(
      checkVisualQuality(a, out, [], browser, { baseSha256: revisionSha256 }),
      { code: "SOURCE_STALE", location: "baseSha256" },
    );
    await assert.rejects(
      checkVisualQuality(a, out, [4], browser, { start: 1, end: 2 }),
      { code: "REVIEW_RANGE" },
    );
    assert.deepEqual((await readdir(root)).sort(), ["a", "b"]);
    const args = {
      ...opts,
      project: "a",
      revision: "b",
      output: "checks",
      shot: "last",
      start: 0,
      end: 12,
    };
    const client = await connect(root);
    try {
      const result = await client.call("review", args);
      assert.ok(!result.isError, result.content[0].text);
      const audit = result.structuredContent;
      assert.equal(audit.baseSha256, baseSha256);
      assert.equal(audit.revisionSha256, revisionSha256);
      assert.equal(audit.verdict, "unexpected_changes");
      assert.equal(audit.sampling.fullTimeline, true);
      assert.equal(audit.inputsSha256, audit.revisionInputsSha256);
      assert.deepEqual(audit.targetFrames, [7, 8, 9]);
      assert.deepEqual(audit.unexpectedFrames, [2]);
      assert.deepEqual(audit.sheetFrames, [2, 7, 8, 9]);
      assert.equal(
        result.content[1].data,
        await readFile(audit.sheet, "base64"),
      );
      assert.equal(result.content[1].mimeType, "image/png");
      const [tiny, solid] = audit.changes;
      assert.equal(tiny.changedPixels, 1);
      assert.equal(tiny.maxChannelDelta, 1);
      assert.deepEqual(tiny.bounds, { x: 155, y: 84, width: 1, height: 1 });
      assert.deepEqual(solid.bounds, { x: 31, y: 17, width: 17, height: 9 });
      assert.equal(solid.changedPixels, 153);
      const moved = join(root, "已复核");
      await rename(dirname(audit.report), moved);
      const json = await readFile(join(moved, "review.json"), "utf8");
      assert.ok(!json.includes("do-not-share"));
      const report = JSON.parse(json);
      assert.deepEqual(report.changes, audit.changes);
      for (const row of report.samples) {
        for (const file of [row.before, row.after, row.delta].filter(Boolean)) {
          const png = PNG.sync.read(await readFile(join(moved, file.image)));
          assert.deepEqual([png.width, png.height], [160, 90]);
          if (file === row.delta)
            assert.equal(
              png.data[(file.bounds.y * 160 + file.bounds.x) * 4],
              255,
            );
        }
      }
      assert.ok((await readFile(join(moved, report.sheet))).length > 0);
      const range = await client.run("quality", {
        project: "b",
        output: "checks",
        baseSha256: revisionSha256,
        start: 6,
        end: 9,
        verifySeek: true,
      });
      assert.deepEqual(range.frames, [6, 7, 8]);
      assert.equal(range.sampling.complete, true);
      assert.equal(range.sampling.fullTimeline, false);
      assert.equal(range.seek.matched, true);
      assert.equal(range.sampling.firstUnseenShot.id, "first");
      assert.equal(
        (await client.call("review", { ...args, end: 13 })).isError,
        true,
      );
      assert.equal(
        (
          await client.call("quality", {
            project: "a",
            output: "checks",
            start: 4,
          })
        ).isError,
        true,
      );
    } finally {
      await client.close();
    }
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        cli,
        "review",
        "a",
        "b",
        "checks",
        "--shot",
        "last",
        "--base-sha256",
        baseSha256,
        "--revision-sha256",
        revisionSha256,
        "--start",
        "6",
        "--end",
        "11",
      ],
      { cwd: root },
    );
    const r = JSON.parse(stdout);
    assert.equal(r.verdict, "target_only");
    assert.deepEqual(r.frames, [6, 7, 8, 9, 10]);
    assert.deepEqual(r.sampling.gaps, [
      { startFrame: 0, endFrame: 6 },
      { startFrame: 11, endFrame: 12 },
    ]);
    const panel = await reviewProject(a, b, out, "last", [], browser, {
      ...opts,
      variant: "panel",
      inputs: { wide: true },
    });
    assert.deepEqual(panel.frames, [8]);
    assert.equal(panel.changes[0].bounds.width, 34);
    assert.notEqual(panel.inputsSha256, r.inputsSha256);
    assert.ok(panel.sampling.complete && !panel.sampling.fullTimeline);
    const same = await reviewProject(a, a, out, "last", [], browser, {
      start: 2,
      end: 3,
    });
    assert.deepEqual(same.changes, []);
    assert.deepEqual(same.sheetFrames, [2]);
    assert.ok((await readFile(same.sheet)).length > 0);
  },
);
