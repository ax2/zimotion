import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildCreativeProject,
  createArtwork,
  createCover,
  editCreativePlan,
  openProgram,
  readCreativeJson,
  renderImage,
} from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
async function capture(directory, frames, variant = "landscape") {
  const { project, resources } = openProgram(directory, { variant });
  const renderer = await createBrowserRenderer(
    project,
    resources,
    browserOptions(),
  );
  try {
    const result = [];
    for (const frame of frames) result.push(sha(await renderer.capture(frame)));
    return result;
  } finally {
    await renderer.close();
  }
}

test(
  "one MCP brief produces matching editable posters, inline proofs and seekable dual-aspect programs",
  { timeout: 210_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-looks-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const copy = { title: "万物有声", subtitle: "夜间音乐会", seed: "concert" };
    const output = await client.call("create", { directory: "选稿", ...copy });
    assert.ok(!output.isError, output.content[0].text);
    const { page, looks } = output.structuredContent;
    assert.deepEqual(
      looks.map((look) => look.style),
      ["bloom", "tide"],
    );
    assert.equal(output.content.length, 3);
    const html = await readFile(page, "utf8");
    for (const [i, look] of looks.entries()) {
      assert.ok(html.includes(look.style + "/square.png"));
      assert.equal(output.content[i + 1].type, "image");
      assert.equal(
        output.content[i + 1].data,
        await readFile(look.preview, "base64"),
      );
      for (const format of ["wide", "square"]) {
        const png = await readFile(look[format]);
        assert.equal(png.readUInt32BE(16), format === "wide" ? 1880 : 1080);
        assert.equal(png.readUInt32BE(20), format === "wide" ? 800 : 1080);
      }
      const format = i ? "square" : "wide",
        path = join(root, look.style + ".png");
      await renderImage(
        createCover({ ...copy, style: look.style, format }),
        path,
        0,
        browserOptions(),
      );
      assert.equal(
        sha(await readFile(path)),
        sha(await readFile(look[format])),
      );
      const { project } = openProgram(look.project, { variant: "portrait" });
      assert.equal(project.width, 1080);
      assert.equal(project.height, 1920);
      assert.equal(project.durationFrames, 360);
      const [hold, peak, origin, repeat] = await capture(
        look.project,
        [330, 150, 0, 330],
      );
      assert.equal(hold, repeat);
      assert.equal(new Set([hold, peak, origin]).size, 3);
      assert.deepEqual(await capture(look.project, [0, 150, 330]), [
        origin,
        peak,
        hold,
      ]);
      assert.notEqual(
        (await capture(look.project, [330], "portrait"))[0],
        hold,
      );
      if (look.style === "tide") {
        const changed = await editCreativePlan(
          await readCreativeJson(look.plan),
          join(root, "edit.json"),
          { shot: "shot-2", title: "风起潮生" },
        );
        const revised = await buildCreativeProject(
          await readCreativeJson(changed.path),
          join(root, "changed.zim"),
        );
        const [a, b, c] = await capture(revised.directory, [0, 150, 330]);
        assert.equal(a, origin);
        assert.notEqual(b, peak);
        assert.equal(c, hold);
        const entry = join(revised.directory, "scenes/program.ts");
        await writeFile(
          entry,
          (await readFile(entry, "utf8")).replace("scale: 1,", "scale: 0.81,"),
        );
        assert.notEqual((await capture(revised.directory, [330]))[0], hold);
      }
    }
    assert.notEqual(
      sha(await readFile(looks[0].preview)),
      sha(await readFile(looks[1].preview)),
    );
  },
);

test(
  "failed creation cleans its private staging directory",
  { timeout: 40000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-incomplete-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await assert.rejects(
      createArtwork(
        join(root, "draft"),
        { title: "光", style: "tide" },
        { executablePath: join(root, "missing-browser") },
      ),
      /executable|launch/iu,
    );
    assert.deepEqual(await readdir(root), []);
  },
);
