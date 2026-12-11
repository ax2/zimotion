import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { test } from "node:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { createCover } from "../dist/packages/application/src/cover.js";
import { renderImage } from "../dist/packages/application/src/image.js";
import { browserOptions, loadDemo } from "../scripts/fixtures.mjs";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";

const exec = promisify(execFile);
const options = browserOptions();
async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-images-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test(
  "static PNG CLI captures just the requested project frame without FFmpeg",
  { timeout: 30000 },
  async (t) => {
    const root = await scratch(t),
      dir = join(root, "demo.zim");
    const entry = (name) =>
      fileURLToPath(new URL("../scripts/" + name, import.meta.url));
    await exec(process.execPath, [entry("export-demo.mjs"), "html", dir]);
    const info = await exec(
      process.execPath,
      [
        entry("image.mjs"),
        "project",
        dir,
        join(root, "frame.png"),
        "--frame",
        "12",
      ],
      { env: { ...process.env, ZIMOTION_FFMPEG: "missing-ffmpeg" } },
    );
    assert.equal(JSON.parse(info.stdout).frame, 12);
    const { project, resources } = await loadDemo("html");
    const renderer = await createBrowserRenderer(project, resources, options);
    try {
      assert.deepEqual(
        await readFile(join(root, "frame.png")),
        await renderer.capture(12),
      );
    } finally {
      await renderer.close();
    }
    await assert.rejects(
      () =>
        renderImage(
          { project, resources },
          join(root, "out.png"),
          project.durationFrames,
          options,
        ),
      /outside/,
    );
    assert.deepEqual((await readdir(root)).sort(), ["demo.zim", "frame.png"]);
  },
);

test(
  "cover styles, independent effects, square layout and seeded repeatability",
  { timeout: 60000 },
  async (t) => {
    const root = await scratch(t);
    const title = "山水 & <script> / 中文",
      subtitle = "设计与自然";
    async function draw(name, config) {
      const file = join(root, name + ".png"),
        cover = createCover({ title, subtitle, ...config });
      const info = await renderImage(cover, file, 0, options);
      const png = await readFile(file);
      assert.equal(png.readUInt32BE(16), info.width);
      assert.equal(png.readUInt32BE(20), info.height);
      assert.equal(info.width, config.format === "square" ? 1080 : 1880);
      assert.equal(info.height, config.format === "square" ? 1080 : 800);
      return createHash("sha256").update(png).digest("hex");
    }
    const hashes = new Set();
    for (const style of ["editorial", "ink", "blueprint"])
      hashes.add(await draw(style, { style }));
    for (const effect of ["grain", "glow", "halftone"])
      hashes.add(await draw(effect, { style: "editorial", effect }));
    assert.equal(hashes.size, 6);
    const ink = {
      style: "ink",
      format: "square",
      effect: "grain",
      seed: "lake",
    };
    const first = await draw("square", ink);
    assert.equal(await draw("repeat", ink), first);
    assert.notEqual(await draw("other", { ...ink, seed: "forest" }), first);
    await assert.rejects(
      () => draw("square", ink),
      (error) => error.code === "EEXIST",
    );
    assert.equal(
      createHash("sha256")
        .update(await readFile(join(root, "square.png")))
        .digest("hex"),
      first,
    );
    assert.throws(() => createCover({ title: "  " }), /title/);
    assert.throws(() => createCover({ title, style: "unknown" }), /style/);
    const tooLong = createCover({ title: "山水之间".repeat(250) });
    await assert.rejects(
      () => renderImage(tooLong, join(root, "overflow.png"), 0, options),
      /text exceeds/,
    );
    assert.ok(!(await readdir(root)).includes("overflow.png"));
  },
);
