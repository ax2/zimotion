import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions, loadDemo } from "../scripts/fixtures.mjs";
import { upgradeProject } from "../dist/packages/core/src/project.js";
import { openProject } from "../dist/packages/application/src/project.js";
import { fileURLToPath } from "node:url";
const run = promisify(execFile);
const base = fileURLToPath(new URL("../examples/m1/echo.zim", import.meta.url));
const ref = (id, scene, startFrame, endFrame, sourceStartFrame = 0) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame,
});

test(
  "upgraded v1 projects preserve PNGs around the cut and recover after a failed frame",
  { timeout: 30000 },
  async (t) => {
    const { project, resources } = await loadDemo("mixed");
    const v1 = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => v1.close());
    const v2 = await createBrowserRenderer(
      upgradeProject(project),
      resources,
      browserOptions(),
    );
    t.after(() => v2.close());
    for (const frame of [47, 23, 24, 0]) {
      const [before, after] = await Promise.all([
        v1.capture(frame),
        v2.capture(frame),
      ]);
      assert.deepEqual(before, after);
    }
    const damaged = new Map(resources);
    damaged.set("/scenes/rings.html", {
      contentType: "text/html",
      body: '<script>window.zimotion.onFrame(({frame})=>{if(frame===0)throw Error("missing artwork")})</script>',
    });
    const worker = await createBrowserRenderer(
      upgradeProject(project),
      damaged,
      browserOptions(),
    );
    t.after(() => worker.close());
    const original = await worker.capture(23);
    await assert.rejects(
      () => worker.capture(24),
      /rings.*source frame 0.*missing artwork/s,
    );
    assert.deepEqual(await worker.capture(23), original);
  },
);

test(
  "layer capture preserves transparency, order, nested clips, source time and independent workers",
  { timeout: 60000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-layer-pixels-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const project = {
      schemaVersion: 2,
      width: 16,
      height: 12,
      fps: { numerator: 30, denominator: 1 },
      durationFrames: 4,
      shots: [ref("a", "sheet", 0, 3), ref("b", "sheet", 3, 4, 1)],
      scenes: [
        {
          id: "sheet",
          kind: "group",
          durationFrames: 3,
          layers: [
            ref("paper", "red", 0, 3),
            {
              ...ref("overlay", "stack", 1, 3),
              clip: { left: 0.25, top: 0, right: 0.75, bottom: 1 },
            },
          ],
        },
        {
          id: "stack",
          kind: "group",
          durationFrames: 2,
          layers: [
            {
              ...ref("glyph", "glyph", 0, 2, 3),
              clip: { left: 0, top: 0.25, right: 1, bottom: 0.75 },
            },
          ],
        },
        { id: "red", kind: "html", durationFrames: 3, entry: "red.html" },
        {
          id: "glyph",
          kind: "typescript",
          durationFrames: 5,
          entry: "glyph.js",
        },
      ],
    };
    await writeFile(join(root, "zimotion.json"), JSON.stringify(project));
    await writeFile(
      join(root, "red.html"),
      '<body style="background:#e61e28">',
    );
    await writeFile(
      join(root, "glyph.ts"),
      'import {defineScene} from "/@zimotion/v1/scene.js";const mark=document.body.appendChild(document.createElement("div"));export default defineScene(({frame})=>{mark.style.cssText="width:50vw;height:100vh;background:"+(frame===3?"#1e3cc8":"#28d23c")});',
    );
    const snapshot = openProject(root);
    const create = () =>
      createBrowserRenderer(
        snapshot.project,
        snapshot.resources,
        browserOptions(),
      );
    const left = await create();
    t.after(() => left.close());
    const right = await create();
    t.after(() => right.close());
    for (const frame of [2, 0, 3, 1, 2]) {
      const [png, other] = await Promise.all([
        left.capture(frame),
        right.capture(frame),
      ]);
      assert.deepEqual(png, other);
      const source = join(root, "pixel.png");
      await writeFile(source, png);
      const { stdout: rgb } = await run(
        process.env.ZIMOTION_FFMPEG || "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          source,
          "-frames:v",
          "1",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "pipe:1",
        ],
        { encoding: "buffer", windowsHide: true },
      );
      assert.equal(rgb.length, 16 * 12 * 3);
      for (let y = 0; y < 12; y++)
        for (let x = 0; x < 16; x++) {
          const i = (16 * y + x) * 3;
          const ink = frame !== 0 && x >= 4 && x < 8 && y >= 3 && y < 9;
          assert.deepEqual(
            [...rgb.subarray(i, i + 3)],
            ink ? (frame === 2 ? [40, 210, 60] : [30, 60, 200]) : [230, 30, 40],
            "frame " + frame + " pixel " + x + "," + y,
          );
        }
    }
  },
);

test(
  "the Echo showcase renders five shots in both layouts and isolates a shot edit",
  { timeout: 90000 },
  async (t) => {
    const { project, resources } = openProject(base);
    const frames = [
      0, 89, 90, 150, 209, 210, 270, 329, 330, 390, 401, 402, 479, 480, 599,
    ];
    for (const [width, height] of [
      [640, 360],
      [360, 640],
    ]) {
      const renderer = await createBrowserRenderer(
        { ...project, width, height },
        resources,
        browserOptions(),
      );
      const images = new Map();
      try {
        for (const frame of frames)
          images.set(frame, await renderer.capture(frame));
        assert.equal(
          new Set(Array.from(images.values(), (b) => b.toString("base64")))
            .size,
          frames.length,
        );
        assert.deepEqual(await renderer.capture(90), images.get(90));
        for (const image of images.values()) {
          assert.equal(image.readUInt32BE(16), width);
          assert.equal(image.readUInt32BE(20), height);
        }
      } finally {
        await renderer.close();
      }
      const shots = project.shots.map((shot) =>
        shot.id === "weight" ? { ...shot, sourceStartFrame: 330 } : shot,
      );
      const edited = await createBrowserRenderer(
        { ...project, width, height, shots },
        resources,
        browserOptions(),
      );
      try {
        assert.deepEqual(await edited.capture(270), images.get(390));
        assert.deepEqual(await edited.capture(150), images.get(150));
        assert.deepEqual(await edited.capture(599), images.get(599));
      } finally {
        await edited.close();
      }
    }
  },
);

test("text bounds include TypeScript DOM and nested layer clipping at the requested source time", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-text-clip-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = {
    schemaVersion: 2,
    width: 640,
    height: 360,
    fps: { numerator: 30, denominator: 1 },
    durationFrames: 2,
    shots: [ref("intro", "sheet", 0, 2)],
    scenes: [
      {
        id: "sheet",
        kind: "group",
        durationFrames: 2,
        layers: [
          {
            ...ref("title", "words", 0, 2, 2),
            clip: { left: 0.25, right: 1, top: 0, bottom: 1 },
          },
        ],
      },
      { id: "words", kind: "typescript", durationFrames: 4, entry: "title.js" },
    ],
  };
  await writeFile(join(root, "zimotion.json"), JSON.stringify(project));
  await writeFile(
    join(root, "title.ts"),
    'import {defineScene} from "/@zimotion/v1/scene.js";const mark=document.body.appendChild(document.createElement("div"));document.body.style.background="#bbccee";mark.textContent="Title";export default defineScene(({frame})=>{mark.style.cssText="position:absolute;top:100px;font-size:24px;left:"+(frame===2?120:200)+"px"});',
  );
  const { checkVisualQuality } = await import(
    "../dist/packages/application/src/v1.js"
  );
  const output = await mkdtemp(join(tmpdir(), "zimotion-clip-review-"));
  t.after(() => rm(output, { recursive: true, force: true }));
  const result = await checkVisualQuality(root, output, [], browserOptions());

  assert.equal(result.warnings.length, 1);
  const warning = result.warnings[0];
  assert.equal(warning.code, "text_clipped");
  assert.equal(warning.layer, "intro/title");
  assert.equal(warning.frame, 0);
  assert.equal(warning.example.clip.left, 160);
});
