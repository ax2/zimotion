import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { checkVisualQuality } from "../dist/packages/application/src/v1.js";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const base = fileURLToPath(
  new URL("../examples/m1/frame-study.zim", import.meta.url),
);
const run = promisify(execFile);

test(
  "frame study renders both layouts at random cuts and encodes changed medians as bar lengths",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-study-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const fixture = join(root, "edition.zim");
    await cp(base, fixture, { recursive: true });
    const dataPath = join(fixture, "assets/study.json"),
      manifestPath = join(fixture, "assets/manifest.json");
    const original = openProject(fixture),
      manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const input = JSON.parse(await readFile(dataPath, "utf8"));
    input.title = ["采帧实验", "复测"];
    input.source = "实验复测";
    input.timeUnit = "ms";
    for (const row of input.runs)
      if (row.height === 1080 && row.workers === 2) row.capture_ms = 4000;
    const bytes = JSON.stringify(input);
    await writeFile(dataPath, bytes);
    assert.throws(() => openProject(fixture), /SHA-256 mismatch/);
    manifest.assets.find((a) => a.path === "assets/study.json").sha256 =
      createHash("sha256").update(bytes).digest("hex");
    await writeFile(manifestPath, JSON.stringify(manifest));
    const edited = openProject(fixture);
    for (const [w, h] of [
      [640, 360],
      [360, 640],
    ]) {
      const portrait = w < h,
        left = portrait ? 158 : 237,
        right = portrait ? 562 : 1093;
      for (const [s, expected] of [
        [original, 6408.38],
        [edited, 4000],
      ]) {
        const worker = await createBrowserRenderer(
          { ...s.project, width: w, height: h },
          s.resources,
          browserOptions(),
        );
        try {
          const chart = await worker.capture(560);
          for (const f of [
            1349, 0, 1200, 149, 960, 359, 660, 150, 1199, 360, 959, 659,
          ]) {
            const png = await worker.capture(f);
            assert.equal(png.readUInt32BE(16), w);
            assert.equal(png.readUInt32BE(20), h);
          }
          assert.deepEqual(await worker.capture(560), chart);
          const path = join(root, "chart.png");
          await writeFile(path, chart);
          const { stdout: rgb } = await run(
            process.env.ZIMOTION_FFMPEG || "ffmpeg",
            [
              "-v",
              "error",
              "-i",
              path,
              "-frames:v",
              "1",
              "-f",
              "rawvideo",
              "-pix_fmt",
              "rgb24",
              "pipe:1",
            ],
            { encoding: "buffer", windowsHide: true, maxBuffer: 4 * w * h },
          );
          for (const [i, ms] of [
            2369.89,
            1588.28,
            8436.56,
            expected,
          ].entries()) {
            const y = Math.floor(
              (portrait ? 405 + 149 * i + 12 : 307 + 69 * i + 9) / 2,
            );
            const barColor = i % 2 ? [23, 107, 88] : [120, 146, 135];
            const end = Math.round((left + ((right - left) * ms) / 10000) / 2);
            const sample = (x) => [
              ...rgb.subarray((w * y + x) * 3, (w * y + x) * 3 + 3),
            ];
            assert.deepEqual(sample(end - 2), barColor, "inside bar " + i);
            assert.notDeepEqual(sample(end + 2), barColor, "beyond bar " + i);
          }
        } finally {
          await worker.close();
        }
      }
    }
  },
);

test(
  "frame study keeps sampled text readable in both layouts",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-layout-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const fixture = join(root, "portrait.zim");
    await cp(base, fixture, { recursive: true });
    const path = join(fixture, "zimotion.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    [manifest.width, manifest.height] = [manifest.height, manifest.width];
    await writeFile(path, JSON.stringify(manifest));
    for (const project of [base, fixture]) {
      const result = await checkVisualQuality(
        project,
        join(root, "review"),
        [],
        browserOptions(),
      );
      assert.equal(result.frames.length, 18);
      assert.deepEqual(
        result.warnings.filter((w) => w.code.startsWith("text_")),
        [],
      );
    }
  },
);
