import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { promisify } from "node:util";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const source = fileURLToPath(
  new URL("../examples/m1/signal.zim", import.meta.url),
);
const run = promisify(execFile);

test(
  "signal promo cuts at six exact intervals and a chip edit leaves other shots identical",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-signal-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const projectDir = join(root, "signal.zim");
    await cp(source, projectDir, { recursive: true });
    const original = openProject(projectDir);
    const cuts = [0, 120, 270, 450, 660, 810, 900];
    assert.equal(original.project.durationFrames, 900);
    assert.deepEqual(original.project.fps, { numerator: 30, denominator: 1 });
    assert.deepEqual(
      original.project.shots.map((s) => [s.id, s.startFrame, s.endFrame]),
      ["origin", "globe", "chip", "metrics", "pulse", "brand"].map((id, i) => [
        id,
        cuts[i],
        cuts[i + 1],
      ]),
    );
    const chip = join(projectDir, "scenes/chip.ts");
    const code = await readFile(chip, "utf8");
    await writeFile(
      chip,
      code
        .replace('name: "PNG 帧"', 'name: "PNG 输出"')
        .replace("#ad5337", "#257c77"),
    );
    const changed = openProject(projectDir);
    for (const [width, height] of [
      [640, 360],
      [360, 640],
    ]) {
      const worker = await createBrowserRenderer(
        { ...original.project, width, height },
        original.resources,
        browserOptions(),
      );
      const keyframes = [77, 192, 380, 585, 742, 868];
      const baseline = new Map();
      try {
        const brandFirstSeek = await worker.capture(811);
        await worker.capture(810);
        assert.deepEqual(await worker.capture(811), brandFirstSeek);
        for (const frame of [
          899,
          119,
          450,
          810,
          270,
          660,
          269,
          449,
          659,
          809,
          0,
          120,
          ...keyframes,
        ]) {
          const png = await worker.capture(frame);
          assert.equal(png.readUInt32BE(16), width);
          assert.equal(png.readUInt32BE(20), height);
          if (keyframes.includes(frame)) baseline.set(frame, png);
        }
        assert.deepEqual(await worker.capture(77), baseline.get(77));
        const later = await worker.capture(207);
        const crop = width > height ? "230:230:345:77" : "256:256:52:286";
        const globePixels = async (png) => {
          const file = join(root, "globe.png");
          await writeFile(file, png);
          const { stdout } = await run(
            process.env.ZIMOTION_FFMPEG || "ffmpeg",
            [
              "-v",
              "error",
              "-i",
              file,
              "-vf",
              "crop=" + crop,
              "-frames:v",
              "1",
              "-pix_fmt",
              "rgb24",
              "-f",
              "rawvideo",
              "pipe:1",
            ],
            { encoding: "buffer", windowsHide: true },
          );
          assert.ok(stdout.length >= 230 * 230 * 3);
          return stdout;
        };
        assert.notDeepEqual(
          await globePixels(later),
          await globePixels(baseline.get(192)),
        );
        assert.deepEqual(await worker.capture(192), baseline.get(192));
        await assert.rejects(() => worker.capture(900), /outside/);
      } finally {
        await worker.close();
      }
      const reloaded = await createBrowserRenderer(
        { ...changed.project, width, height },
        changed.resources,
        browserOptions(),
      );
      try {
        for (const frame of [...keyframes].reverse()) {
          const png = await reloaded.capture(frame);
          if (frame === 380) assert.notDeepEqual(png, baseline.get(frame));
          else assert.deepEqual(png, baseline.get(frame));
        }
      } finally {
        await reloaded.close();
      }
    }
  },
);
