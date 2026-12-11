import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { promisify } from "node:util";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { inspectFrame } from "../dist/packages/application/src/v1.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const run = promisify(execFile);
const source = fileURLToPath(
  new URL("../examples/m1/last-light.zim", import.meta.url),
);

test(
  "Last Light keeps dialogue off the courier and shows a three-frame impact in both layouts",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-last-light-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { project, resources } = openProject(source);
    assert.equal(project.durationFrames, 900);
    assert.deepEqual(
      project.shots.map((s) => s.startFrame),
      [0, 120, 270, 450, 660, 810],
    );
    const info = inspectFrame(project, 370);
    assert.deepEqual(
      info.layers.map((l) => [l.path, l.frame]),
      [
        ["dialogue/ink", 370],
        ["dialogue/copy", 250],
      ],
    );
    const noCopy = project.scenes.map((scene) =>
      scene.id === "dialogue"
        ? { ...scene, layers: scene.layers.filter((l) => l.id !== "copy") }
        : scene,
    );

    for (const [width, height] of [
      [640, 360],
      [360, 640],
    ]) {
      const portrait = width < height;
      const options = browserOptions();
      const worker = await createBrowserRenderer(
        { ...project, width, height },
        resources,
        options,
      );
      const pngPath = join(root, "sample.png");
      async function decode(png) {
        await writeFile(pngPath, png);
        const { stdout } = await run(
          process.env.ZIMOTION_FFMPEG || "ffmpeg",
          [
            "-v",
            "error",
            "-i",
            pngPath,
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
          ],
          {
            encoding: "buffer",
            maxBuffer: width * height * 4,
            windowsHide: true,
          },
        );
        assert.equal(stdout.length, width * height * 3);
        return stdout;
      }
      const pixel = (rgb, x, y) => [
        ...rgb.subarray((y * width + x) * 3, (y * width + x) * 3 + 3),
      ];
      const frames = new Map();
      try {
        for (const frame of [
          899, 529, 269, 450, 119, 809, 370, 528, 527, 660, 759, 659, 270, 120,
          810, 530, 531, 449, 0,
        ]) {
          const png = await worker.capture(frame);
          assert.equal(png.readUInt32BE(16), width);
          assert.equal(png.readUInt32BE(20), height);
          if (
            (frame >= 527 && frame <= 531) ||
            frame === 370 ||
            frame === 759 ||
            frame === 269
          )
            frames.set(frame, png);
        }
        assert.deepEqual(await worker.capture(370), frames.get(370));
        assert.deepEqual(await worker.capture(529), frames.get(529));
        for (const frame of [527, 528, 529, 530, 531]) {
          const pixels = await decode(frames.get(frame));
          assert.equal(
            pixel(pixels, 37, 136).join(",") === "255,225,155",
            frame >= 528 && frame < 531,
            "impact color at frame " + frame,
          );
        }
        const panels = await decode(frames.get(759));
        assert.deepEqual(
          pixel(panels, portrait ? 100 : 279, portrait ? 234 : 75),
          [243, 229, 195],
        );
        assert.deepEqual(pixel(panels, 20, 100), [21, 40, 48]);
      } finally {
        await worker.close();
      }

      const clean = await createBrowserRenderer(
        { ...project, width, height, scenes: noCopy },
        resources,
        options,
      );
      try {
        const bitmap = await decode(frames.get(370));
        const plain = await decode(await clean.capture(370));
        const point = portrait ? [59, 91] : [75, 89];
        assert.deepEqual(pixel(bitmap, ...point), [255, 242, 209]);
        assert.notDeepEqual(pixel(plain, ...point), pixel(bitmap, ...point));
        const [left, top, right, bottom] = portrait
          ? [190, 312, 283, 433]
          : [405, 44, 555, 137];
        for (let y = top; y < bottom; y++) {
          assert.deepEqual(
            bitmap.subarray((width * y + left) * 3, (width * y + right) * 3),
            plain.subarray((width * y + left) * 3, (width * y + right) * 3),
            "dialogue overlaps protected face region",
          );
        }
      } finally {
        await clean.close();
      }
    }
  },
);
