import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const run = promisify(execFile);
const root = fileURLToPath(
  new URL("../examples/m3/refraction.zim", import.meta.url),
);

test(
  "Refraction renders detailed WebGL frames after random seeks in video and cover layouts",
  { timeout: 120000 },
  async (t) => {
    const scratch = await mkdtemp(join(tmpdir(), "zimotion-refraction-"));
    t.after(() => rm(scratch, { recursive: true, force: true }));
    const { project, resources } = openProject(root);
    assert.deepEqual(
      project.shots.map(({ startFrame, endFrame }) => [startFrame, endFrame]),
      [
        [0, 120],
        [120, 270],
        [270, 435],
        [435, 570],
        [570, 720],
      ],
    );
    for (const [width, height] of [
      [640, 360],
      [360, 640],
      [470, 200],
      [360, 360],
    ]) {
      const renderer = await createBrowserRenderer(
        { ...project, width, height },
        resources,
        browserOptions(),
      );
      try {
        const key = await renderer.capture(492);
        for (const frame of [684, 0, 200, 375, 519, 570, 119]) {
          const png = await renderer.capture(frame);
          assert.equal(png.readUInt32BE(16), width);
          assert.equal(png.readUInt32BE(20), height);
          assert.notDeepEqual(png, key);
        }
        assert.deepEqual(await renderer.capture(492), key);
        const image = join(scratch, "signature.png");
        await writeFile(image, await renderer.capture(684));
        const { stdout } = await run(
          process.env.ZIMOTION_FFMPEG || "ffmpeg",
          [
            "-v",
            "error",
            "-i",
            image,
            "-frames:v",
            "1",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "pipe:1",
          ],
          {
            encoding: "buffer",
            maxBuffer: width * height * 4,
            windowsHide: true,
          },
        );
        let warm = 0,
          cool = 0,
          bright = 0;
        for (let i = 0; i < stdout.length; i += 3) {
          const r = stdout[i],
            g = stdout[i + 1],
            b = stdout[i + 2];
          if (r > 151 && r > b + 39 && g > 65) warm++;
          if (b > 95 && b > r + 27 && g > r + 25) cool++;
          if (r > 190 && g > 165 && b > 137) bright++;
        }
        assert.ok(
          warm > 100 && cool > 100 && bright > 100,
          "expected gold, glass and signature pixels",
        );
      } finally {
        await renderer.close();
      }
    }
  },
);
