import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { connect } from "./mcp-client.mjs";
import { readWave } from "../dist/packages/core/src/index.js";
import {
  importAsset,
  initProject,
  readProgramSource,
  reviseProgram,
  mixProject,
} from "../dist/packages/application/src/v1.js";
const exec = promisify(execFile);
const cli = async (...args) =>
  JSON.parse(
    (
      await exec(process.execPath, ["scripts/zimotion.mjs", ...args], {
        windowsHide: true,
      })
    ).stdout,
  );

test(
  "a newly imported still, font and JSON drive real cover recomposition through CLI, MCP and the scene SDK",
  { timeout: 110000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-media-client-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    const picture = new PNG({ width: 80, height: 20 });
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 80; x++) {
        const p = (y * 80 + x) * 4;
        picture.data[p + (x >= 40 ? 2 : 0)] = 255;
        picture.data[p + 3] = 255;
      }
    await writeFile(join(root, "plate.png"), PNG.sync.write(picture));
    await writeFile(join(root, "position.json"), JSON.stringify({ align: 1 }));
    await copyFile(
      "examples/m1/echo.zim/assets/echo.woff2",
      join(root, "type.woff2"),
    );
    await copyFile(
      "examples/m1/echo.zim/assets/OFL.txt",
      join(root, "OFL.txt"),
    );
    await client.run("init", { directory: "from.zim", template: "program" });
    const a = await client.run("asset", {
      project: "from.zim",
      input: "plate.png",
      destination: "image.zim",
      id: "panel",
      license: "MIT",
      source: "Test image",
    });
    const b = await cli(
      "asset",
      a.directory,
      join(root, "type.woff2"),
      join(root, "font.zim"),
      "--id",
      "test-face",
      "--source",
      "Noto Sans SC subset from Echo",
      "--license",
      "OFL-1.1",
      "--license-file",
      join(root, "OFL.txt"),
    );
    const p = await client.run("asset", {
      project: b.directory,
      input: "position.json",
      destination: "data.zim",
      id: "position",
      source: "test data",
      license: "MIT",
    });
    const edit = await client.run("source", { project: p.directory });
    assert.equal(edit.assets.length, 3);
    const outputs = [
      { id: "badge", width: 150, height: 150, frame: 1, kind: "image" },
      { id: "banner", width: 400, height: 100, frame: 1, kind: "image" },
    ];
    const program = { ...edit.project, outputs };
    const code = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
import {loadImage,loadFont,paintImage} from "/@zimotion/v1/media.js";
import config from "../assets/position.json" with {type:"json"};
const ready=Promise.all([loadImage("assets/panel.png"),loadFont("assets/test-face/test-face.woff2","Echo")]);
export default defineCanvas(async(c,{view})=>{
 const [picture,font]=await ready;
 if(!document.fonts.has(font) || font.status!=="loaded") throw new Error("font not ready");
 c.fillStyle="#123456";c.fillRect(0,0,view.width,view.height);
 const rect={x:10,y:10,width:view.width-20,height:view.height-20};
 paintImage(c,picture,rect,{alignX:config.align});
 c.font="22px Echo";c.fillStyle="#ffffff";c.fillText("回",22,44);
});`;
    const revised = await client.run("revise", {
      project: p.directory,
      destination: "final.zim",
      changes: {
        schemaVersion: 1,
        baseSha256: edit.baseSha256,
        files: [
          { path: "zimotion.json", text: JSON.stringify(program) },
          { path: "scenes/main.ts", text: code },
        ],
      },
    });
    const { directory } = await client.run("export", {
      project: revised.directory,
      destination: "moved.zim",
    });
    await rm(revised.directory, { recursive: true });
    const {
      outputs: [badge, banner],
    } = await client.run("produce", { project: directory, output: "art" });
    const pixel = (img, x, y) => {
      const p = (y * img.width + x) * 4;
      return [...img.data.subarray(p, p + 3)];
    };
    const narrow = PNG.sync.read(await readFile(badge.path)),
      wide = PNG.sync.read(await readFile(banner.path));
    assert.deepEqual(pixel(narrow, 40, 80), [0, 0, 255]);
    assert.deepEqual(pixel(wide, 40, 70), [255, 0, 0]);
    assert.deepEqual(pixel(wide, 360, 70), [0, 0, 255]);
    assert.deepEqual(pixel(narrow, 5, 60), [18, 52, 86]);
    assert.ok(narrow.data.some((x, i) => i % 4 === 1 && x > 180));
    assert.ok(
      (await readFile(join(directory, "assets/test-face/LICENSE.txt"))).equals(
        await readFile(join(root, "OFL.txt")),
      ),
    );
  },
);

test(
  "explicit conversion normalizes local audio for the declared mix, preserving raw and PCM digests",
  { timeout: 80000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-convert-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const source = join(root, "empty.zim");
    await initProject(source, "page");
    const ffmpeg = process.env.ZIMOTION_FFMPEG || "ffmpeg";
    const opts = {
      source: "Synthetic signal",
      id: "voice",
      license: "MIT",
      convert: true,
      ffmpeg,
    };
    for (const format of ["wav", "flac", "mp3"]) {
      const input = join(root, "voice." + format);
      await exec(
        ffmpeg,
        [
          "-nostdin",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:sample_rate=44100:duration=0.5",
          "-ar",
          "44100",
          "-ac",
          "1",
          input,
        ],
        { windowsHide: true },
      );
      const dest = join(root, format + ".zim");
      if (format === "wav")
        await assert.rejects(
          importAsset(source, input, dest, { ...opts, convert: false }),
          /48000/,
        );
      const added = await cli(
        "asset",
        source,
        input,
        dest,
        "--id",
        "voice",
        "--source",
        opts.source,
        "--license",
        opts.license,
        "--convert",
      );
      assert.equal(added.asset.mimeType, "audio/wav");
      assert.notEqual(added.inputSha256, added.asset.sha256);
      const normalized = await readFile(join(dest, added.asset.path));
      const parsed = readWave(normalized);
      assert.equal(parsed.channels, 2);
      assert.equal(added.audio.frames, 15);
      assert.equal(added.audio.samples, parsed.samples);
      assert.equal(added.audio.sampleRate, 48000);
      assert.ok(Math.abs(parsed.samples - 24000) < 1800);
      const { project, baseSha256 } = await readProgramSource(dest);
      const audio = [
        {
          id: "voice",
          startFrame: 0,
          endFrame: 15,
          source: { kind: "wav", path: added.asset.path },
        },
      ];
      const ready = await reviseProgram(
        dest,
        {
          schemaVersion: 1,
          baseSha256,
          files: [
            {
              path: "zimotion.json",
              text: JSON.stringify({ ...project, audio }),
            },
          ],
        },
        join(root, format + "-ready.zim"),
      );
      const mix = await mixProject(
        ready.directory,
        join(root, format + "-mix.wav"),
        { end: 15 },
      );
      const result = readWave(await readFile(mix.path));
      for (const i of [1, 1032, 19500, 23999])
        assert.equal(result.read(i, 0), parsed.read(i, 0));
    }
    const broken = join(root, "broken.mp3");
    await writeFile(broken, "not an audio container");
    await assert.rejects(
      importAsset(source, broken, join(root, "failed.zim"), opts),
    );
    await assert.rejects(readFile(join(root, "failed.zim", "zimotion.json")), {
      code: "ENOENT",
    });
  },
);
