import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const run = promisify(execFile);
const source = fileURLToPath(
  new URL("../examples/m1/tranquility.zim", import.meta.url),
);

test(
  "the archive renders both layouts by frame, caption out-points and edited map coordinates",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-tranquility-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const projectDir = join(root, "archive.zim");
    await cp(source, projectDir, { recursive: true });
    const read = async (name) =>
      JSON.parse(await readFile(join(projectDir, name), "utf8"));
    const facts = await read("assets/record.json");
    assert.deepEqual(facts.site, {
      lat: 0.67416,
      lon: 23.47314,
      datum: "ME/PA DE421",
    });
    assert.deepEqual(
      facts.events.map((e) => e.utc),
      [
        "1969-07-16T13:32:00Z",
        "1969-07-19T17:27:00Z",
        "1969-07-20T20:17:00Z",
        "1969-07-21T02:56:00Z",
        "1969-07-24T16:50:00Z",
      ],
    );
    assert.equal(facts.figure.sourcePage, 60);
    assert.equal(facts.figure.scaleM, 10);
    const original = openProject(projectDir);
    const cutPoints = [0, 150, 390, 630, 900, 1170, 1350];
    assert.equal(original.project.durationFrames, 1350);
    assert.deepEqual(
      original.project.shots.map((s) => s.startFrame),
      cutPoints.slice(0, -1),
    );
    assert.deepEqual(
      original.project.shots.map((s) => s.endFrame),
      cutPoints.slice(1),
    );
    let previous = 0;
    for (const cue of facts.cues) {
      assert.ok(cue.startFrame >= previous && cue.startFrame < cue.endFrame);
      assert.ok(
        cutPoints.some(
          (f, i) => f <= cue.startFrame && cue.endFrame <= cutPoints[i + 1],
        ),
      );
      previous = cue.endFrame;
    }

    const path = join(root, "frame.png");
    async function pixels(image, width, height) {
      await writeFile(path, image);
      const { stdout } = await run(
        process.env.ZIMOTION_FFMPEG || "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          path,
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
          maxBuffer: 4 * width * height,
          windowsHide: true,
        },
      );
      assert.equal(stdout.length, 3 * width * height);
      return (x, y) => [
        ...stdout.subarray(3 * (y * width + x), 3 * (y * width + x) + 3),
      ];
    }
    const gold = [255, 198, 116];
    // The fixture uses the held end of the zoom, so geometry comes directly from the final atlas extent.
    const marker = (lon) => [
      Math.floor((462 + ((lon - 23.3 + 18) * 762) / 36) / 2),
      Math.floor((133 + 442 / 2 + ((1.5 - facts.site.lat) * 762) / 36) / 2),
    ];
    const seek = async ({ project, resources }, width, height) =>
      createBrowserRenderer(
        { ...project, width, height },
        resources,
        browserOptions(),
      );
    for (const [w, h] of [
      [640, 360],
      [360, 640],
    ]) {
      const worker = await seek(original, w, h);
      try {
        const map = await worker.capture(380);
        const opener = await worker.capture(105);
        for (const i of [
          1349, 0, 1170, 629, 149, 630, 150, 899, 900, 1169, 390, 389, 510, 509,
        ]) {
          const image = await worker.capture(i);
          assert.equal(image.readUInt32BE(16), w);
          assert.equal(image.readUInt32BE(20), h);
        }
        assert.deepEqual(await worker.capture(380), map);
        assert.deepEqual(await worker.capture(105), opener);
        const subtitle = (await pixels(await worker.capture(140), w, h))(
          35,
          h - 31,
        );
        const clear = (await pixels(await worker.capture(141), w, h))(
          35,
          h - 31,
        );
        assert.deepEqual(subtitle, [6, 18, 22]);
        assert.deepEqual(clear, [13, 21, 26]);
        if (w > h)
          assert.deepEqual(
            (await pixels(map, w, h))(...marker(facts.site.lon)),
            gold,
          );
      } finally {
        await worker.close();
      }
    }
    facts.site.lon += 7;
    facts.cues[0].text = "复核样片位置";
    const body = JSON.stringify(facts);
    await writeFile(join(projectDir, "assets/record.json"), body);
    assert.throws(() => openProject(projectDir), /SHA-256 mismatch/);
    const manifest = await read("assets/manifest.json");
    manifest.assets.find((asset) => asset.id === "facts").sha256 = createHash(
      "sha256",
    )
      .update(body)
      .digest("hex");
    await writeFile(
      join(projectDir, "assets/manifest.json"),
      JSON.stringify(manifest),
    );
    const edited = await seek(openProject(projectDir), 640, 360);
    try {
      const pixel = await pixels(await edited.capture(380), 640, 360);
      assert.deepEqual(pixel(...marker(facts.site.lon)), gold);
      assert.notDeepEqual(pixel(...marker(facts.site.lon - 7)), gold);
    } finally {
      await edited.close();
    }
  },
);
