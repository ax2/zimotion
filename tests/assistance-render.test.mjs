import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import {
  compareProgramSources,
  initProject,
  draftProgram,
  readProgramSource,
  produceProject,
} from "../dist/packages/application/src/v1.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";

// Hand-authored proposals replayed at the provider boundary. Neither the
// engine nor the provider adapter contains knowledge of this drawing.
const drawing = `const marker=Number(inputs?.fraction);
const width=Math.round(w*marker*(frame+1)/8);
c.fillStyle="#172036";
c.fillRect(0,0,w,h);
c.fillStyle=mixColor("#fe4052","#fdca29",frame/7);
c.fillRect(0,0,width,h);
`;
const ts = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
import {mixColor} from "/@zimotion/v1/color.js";
export default defineCanvas((c,{inputs,frame,view:{width:w,height:h}})=>{
${drawing}});`;
const html = `<!doctype html><body style="margin:0"><canvas></canvas><script type="module">
import {mixColor} from "/@zimotion/v1/color.js";
const canvas=document.querySelector("canvas"),c=canvas.getContext("2d");
const w=canvas.width=innerWidth,h=canvas.height=innerHeight;
window.zimotion.onFrame(({frame,inputs})=>{
${drawing}});
</script>`;

test(
  "reviewed TS and HTML code proposals reach identical samples through the internal provider boundary and external MCP",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-assisted-pixels-"));
    const client = await connect(root);
    t.after(async () => {
      await client.close();
      await rm(root, { recursive: true, force: true });
    });
    let reference;
    for (const [kind, code, entry] of [
      ["program", ts, "scenes/main.ts"],
      ["page", html, "scenes/main.html"],
    ]) {
      const project = kind + ".zim";
      await client.run("init", { template: kind, directory: project });
      const task = {
        files: ["zimotion.json", entry],
        instruction: "把进度值映射成色带面积，保留用户自定义画幅",
        modules: ["canvas", "color"],
      };
      const packet = await client.run("context", { project, ...task });
      const manifest = JSON.parse(packet.request.input.files[0].text);
      manifest.durationFrames =
        manifest.scenes[0].durationFrames =
        manifest.shots[0].endFrame =
          8;
      manifest.width = 336;
      manifest.height = 192;
      manifest.inputs = { fraction: 0.75 };
      manifest.outputs = [
        { id: "column", kind: "image", width: 219, height: 273, frame: 7 },
        { id: "row", kind: "video", width: 336, height: 192, frame: 3 },
      ];
      const changes = {
        files: [
          { path: "zimotion.json", text: JSON.stringify(manifest) },
          { path: entry, text: code },
        ],
      };
      const repairOnce = kind === "program";
      let calls = 0;
      const internal = await draftProgram(
        join(root, project),
        join(root, kind + "-draft.zim"),
        { ...task, repairOnce },
        {
          async generateFiles(request) {
            calls++;
            if (request.input.repair) {
              assert.deepEqual(request.input.repair.issues, [
                { path: entry, line: 1, column: 7, code: 2322 },
              ]);
              return { files: [changes.files[1]] };
            }
            assert.deepEqual(request, packet.request);
            if (repairOnce)
              return {
                files: [
                  changes.files[0],
                  { path: entry, text: "const x:number='bad';\n" + code },
                ],
              };
            return changes;
          },
        },
      );
      assert.equal(calls, repairOnce ? 2 : 1);
      const external = await client.run("revise", {
        project,
        changes: {
          schemaVersion: 1,
          baseSha256: packet.baseSha256,
          ...changes,
        },
        destination: kind + "-external.zim",
      });
      assert.equal(internal.status, "needs-review");
      const approved = await readProgramSource(internal.directory, entry);
      assert.equal(approved.text, code);
      assert.deepEqual(approved.project, manifest);
      assert.equal(
        approved.baseSha256,
        (await client.run("source", { project: external.directory }))
          .baseSha256,
      );
      const proof = await client.run("produce", {
        project: external.directory,
        output: kind + "-proof",
      });
      const rendered = await produceProject(
        internal.directory,
        join(root, "jobs"),
        { render: true, workers: 2, wait: true, browser: browserOptions() },
      );
      const [image, film] = rendered.outputs;
      assert.equal(film.job.phase, "succeeded");
      assert.equal(film.job.output.stream.nb_read_frames, 8);
      const panel = await readFile(image.path);
      assert.ok(panel.equals(await readFile(proof.outputs[0].path)));
      assert.ok(
        (await readFile(film.path)).equals(
          await readFile(proof.outputs[1].path),
        ),
      );
      assert.ok(
        (await readFile(film.path)).equals(
          await readFile(join(film.job.output.frames, "000003.png")),
        ),
      );
      if (reference) assert.ok(reference.equals(panel));
      else reference = panel;
      const pixels = PNG.sync.read(panel);
      const index = Math.round(0.75 * 219);
      assert.deepEqual(
        Array.from(pixels.data.slice(4 * (index - 1), 4 * (index + 1))),
        [253, 202, 41, 255, 23, 32, 54, 255],
      );
      assert.equal(
        (await readProgramSource(join(root, project))).baseSha256,
        packet.baseSha256,
      );
    }
  },
);

test(
  "source comparisons remain inert and readable on phone and desktop, even with untrusted markup and bidi controls",
  { timeout: 40000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-source-page-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const a = join(root, "a"),
      b = join(root, "b");
    await initProject(a, "page");
    await initProject(b, "page");
    const entry = "scenes/main.html";
    const html = await readFile(join(a, entry), "utf8");
    const attack =
      '<script>document.title="unexpected"</script><img src="https://invalid.example/probe"><iframe></iframe>';
    await writeFile(
      join(b, entry),
      html.replace(
        "<style>",
        attack + "\n<!--" + "x".repeat(2048) + "\u202e\u200b-->\r\n<style>",
      ),
    );
    const { path } = await compareProgramSources(
      a,
      b,
      join(root, "comparison.html"),
    );
    const contents = await readFile(path, "utf8");
    assert.equal(contents.includes(attack), false);
    assert.match(contents, /U\+202E/);
    assert.match(contents, /U\+200B/);
    const options = browserOptions();
    const browser = await chromium.launch(
      options.executablePath ? options : { channel: "chromium" },
    );
    t.after(() => browser.close());
    const page = await browser.newPage();
    const requests = [];
    await page.route("**/*", (r) => {
      requests.push(r.request().url());
      return r.abort();
    });
    await page.setContent(contents);
    assert.equal(await page.title(), "源码对比 · ZiMotion");
    assert.equal(await page.locator("script,img,iframe,form").count(), 0);
    assert.ok(
      (await page.locator(".add code").allTextContents()).some((s) =>
        s.includes(attack),
      ),
    );
    await page.locator("details").evaluateAll((list) => {
      for (const el of list) el.open = true;
    });
    for (const width of [320, 390, 812, 1400]) {
      await page.setViewportSize({ width, height: 820 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
      assert.equal(
        await page.evaluate(
          () =>
            Array.from(document.querySelectorAll(".row, article, .sha")).filter(
              (el) => el.scrollWidth > el.clientWidth + 1,
            ).length,
        ),
        0,
      );
    }
    assert.deepEqual(requests, []);
  },
);
