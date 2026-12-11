import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openProject } from "../dist/packages/application/src/project.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions, loadDemo } from "../scripts/fixtures.mjs";

const exec = promisify(execFile);
const script = (name) =>
  fileURLToPath(new URL("../scripts/" + name, import.meta.url));
test(
  "exported mixed sources render after relocation and respond to TS and asset edits",
  { timeout: 120000 },
  async (t) => {
    const temp = await mkdtemp(join(tmpdir(), "zimotion portable "));
    t.after(() => rm(temp, { recursive: true, force: true }));
    const original = join(temp, "original.zim");
    const moved = join(temp, "作品.zim");
    const render = (project, output) =>
      exec(
        process.execPath,
        [script("render-demo.mjs"), "--project", project, output],
        { cwd: temp },
      );
    await exec(
      process.execPath,
      [script("export-demo.mjs"), "mixed", original],
      { cwd: temp },
    );
    await assert.rejects(
      () =>
        exec(process.execPath, [script("export-demo.mjs"), "mixed", original]),
      /exist/i,
    );
    await rename(original, moved);
    const seek = join(moved, "scenes", "seek.ts");
    await writeFile(
      seek,
      'import {shade} from "./palette.js";\n' +
        (await readFile(seek, "utf8")).replace('"#141022"', "shade"),
    );
    const palette = join(moved, "scenes", "palette.ts");
    await writeFile(palette, 'export const shade: string = "#141022";');
    const rings = join(moved, "scenes", "rings.html");
    await writeFile(
      rings,
      (await readFile(rings, "utf8")).replace(
        "<style>",
        '<link rel="stylesheet" href="../assets/颜色.css"><style>',
      ),
    );
    await mkdir(join(moved, "assets"));
    async function setStyle(css) {
      const path = "assets/颜色.css";
      await writeFile(join(moved, path), css);
      await writeFile(
        join(moved, "assets", "manifest.json"),
        JSON.stringify({
          schemaVersion: 1,
          assets: [
            {
              id: "colors",
              path,
              mimeType: "text/css",
              sha256: createHash("sha256").update(css).digest("hex"),
              source: "fixture",
              license: "MIT",
            },
          ],
        }),
      );
    }
    await setStyle("h1 { color: inherit }");
    const badOutput = join(moved, "nested", "output");
    await assert.rejects(
      () => render(moved, badOutput),
      /outside the source project/,
    );
    assert.ok(!(await readdir(moved)).includes("nested"));
    const output = join(temp, "results");
    const { stdout } = await render(moved, output);
    assert.match(stdout, /"nb_read_frames": 48/);
    const [run] = await readdir(output);
    assert.ok((await readFile(join(output, run, "render.mp4"))).length > 0);
    const png = (frame) =>
      readFile(
        join(output, run, "frames", String(frame).padStart(6, "0") + ".png"),
      );
    const legacy = await loadDemo("mixed");
    const reference = await createBrowserRenderer(
      legacy.project,
      legacy.resources,
      browserOptions(),
    );
    try {
      for (let frame = 0; frame < 48; frame++)
        assert.deepEqual(
          await png(frame),
          await reference.capture(frame),
          "frame " + frame,
        );
    } finally {
      await reference.close();
    }
    await writeFile(palette, 'export const shade: string = "#ee1122";');
    await setStyle("h1 { color: red }");
    const snapshot = openProject(moved);
    const revised = await createBrowserRenderer(
      snapshot.project,
      snapshot.resources,
      browserOptions(),
    );
    try {
      for (const frame of [24, 0])
        assert.ok(
          !(await revised.capture(frame)).equals(await png(frame)),
          "edited frame " + frame,
        );
    } finally {
      await revised.close();
    }
  },
);
