import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  cp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { browserOptions } from "../scripts/fixtures.mjs";
import { connect } from "./mcp-client.mjs";

const exec = promisify(execFile);
async function cli(...args) {
  const { stdout } = await exec(
    process.execPath,
    ["scripts/zimotion.mjs", ...args],
    { windowsHide: true },
  );
  return JSON.parse(stdout);
}
async function sha(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}
const literal = '</script><img src="https://example.invalid/item">$&';
const choices = {
  schemaVersion: 1,
  choices: [
    { label: "原始值", inputs: {} },
    {
      label: literal,
      inputs: { length: 11, caption: literal.repeat(5), enabled: true },
    },
    { label: "same pixels", inputs: { caption: "Other" } },
  ],
};
const outputs = [
  { id: "tile", kind: "image", width: 209, height: 147, frame: 4 },
  { id: "story", kind: "video", width: 192, height: 256, frame: 3 },
];
const draw = `
if (Number(inputs?.length)<0) throw new Error("length must be positive");
c.fillStyle="#000";
c.fillRect(0,0,w,h);
c.fillStyle="#fff";
c.fillRect(0,0,frame+Number(inputs?.length),h);
`;
const ts = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{frame,inputs,view:{width:w,height:h}})=>{${draw}});
`;
const html = `<!doctype html><body style="margin:0"><canvas></canvas><script>
const node=document.querySelector("canvas"), c=node.getContext("2d");
const w=node.width=innerWidth,h=node.height=innerHeight;
window.zimotion.onFrame(({frame,inputs})=>{${draw}});
</script>`;
async function setup(t, template) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-explore-"));
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  const project = join(root, "自定义.zim");
  await client.run("init", { template, directory: project });
  const file = join(project, "zimotion.json");
  const model = JSON.parse(await readFile(file, "utf8"));
  model.durationFrames =
    model.shots[0].endFrame =
    model.scenes[0].durationFrames =
      8;
  model.inputs = { length: 5, caption: "", enabled: false };
  model.outputs = outputs;
  await writeFile(file, JSON.stringify(model));
  const isPage = template === "page";
  await writeFile(
    join(project, "scenes", isPage ? "main.html" : "main.ts"),
    isPage ? html : ts,
  );
  const { baseSha256 } = await client.run("source", { project });
  return { root, client, project, baseSha256 };
}

test(
  "MCP and CLI align every variant and frame, then replay selected inputs as an identical PNG and pre-encode video frames",
  { timeout: 150000 },
  async (t) => {
    const { root, client, project, baseSha256 } = await setup(t, "program");
    const args = {
      project,
      choices,
      baseSha256,
      frames: [4, 3, 4],
      output: "results",
    };
    const response = await client.call("explore", args);
    assert.ok(!response.isError, response.content[0].text);
    const result = response.structuredContent;
    const { sheet, samples, choices: items, report } = result;
    assert.equal(result.baseSha256, baseSha256);
    assert.equal(response.content[1].data, await readFile(sheet, "base64"));
    assert.deepEqual(JSON.parse(await readFile(report, "utf8")), result);
    assert.equal(samples.length, 12);
    assert.deepEqual(items[0].inputs, {
      length: 5,
      caption: "",
      enabled: false,
    });
    assert.deepEqual(
      JSON.parse(await readFile(items[1].data, "utf8")),
      items[1].inputs,
    );
    for (const [i, s] of samples.entries()) {
      assert.equal(s.id, outputs[Math.floor(i / 6)].id);
      assert.equal(s.frame, i % 6 < 3 ? 3 : 4);
      assert.equal(s.number, i + 1);
      assert.equal(s.choice, (i % 3) + 1);
      assert.equal(s.changedPixels, i % 3 === 1 ? 6 * s.height : 0);
      assert.equal(s.maxChannelDelta, i % 3 === 1 ? 255 : 0);
      assert.equal(s.sha256, await sha(s.path));
    }
    const first = await cli(
      "snapshot",
      project,
      join(root, "frame.png"),
      "--variant",
      "tile",
      "--frame",
      "3",
      "--data",
      items[1].data,
      "--base-sha256",
      baseSha256,
    );
    assert.equal(await sha(first.path), samples[1].sha256);
    const production = await cli(
      "produce",
      project,
      join(root, "production"),
      "--data",
      items[1].data,
      "--base-sha256",
      baseSha256,
      "--render",
      "--wait",
      "--workers",
      "2",
    );
    const [still, film] = production.outputs;
    assert.equal(await sha(still.path), samples[4].sha256);
    assert.equal(await sha(film.path), samples[7].sha256);
    assert.equal(film.job.phase, "succeeded");
    assert.equal(film.job.output.stream.nb_read_frames, 8);
    for (const i of [7, 10]) {
      const sample = samples[i];
      assert.equal(
        await sha(
          join(
            film.job.output.frames,
            String(sample.frame).padStart(6, "0") + ".png",
          ),
        ),
        sample.sha256,
      );
    }
    assert.equal(
      (await client.run("source", { project })).baseSha256,
      baseSha256,
    );
    await inspectPage(t, root, result);
  },
);

test(
  "HTML comparison reads CLI and workspace choice files, uses per-output defaults, and discards failed runs",
  { timeout: 90000 },
  async (t) => {
    const { root, client, project, baseSha256 } = await setup(t, "page");
    const file = join(root, "选择.json");
    const two = { ...choices, choices: choices.choices.slice(0, 2) };
    await writeFile(file, JSON.stringify(two));
    const before = await cli(
      "explore",
      project,
      file,
      join(root, "compare"),
      "--variant",
      "story",
      "--variant",
      "tile",
      "--base-sha256",
      baseSha256,
    );
    assert.deepEqual(
      before.samples.map((s) => [s.id, s.frame]),
      [
        ["story", 3],
        ["story", 3],
        ["tile", 4],
        ["tile", 4],
      ],
    );
    const args = {
      project,
      choices: "选择.json",
      output: "compare",
      variants: ["tile"],
      frames: [4, 0],
    };
    const second = await client.run("explore", args);
    assert.deepEqual(
      second.samples.map((s) => s.frame),
      [0, 0, 4, 4],
    );
    assert.equal(second.samples[3].sha256, before.samples[3].sha256);
    const outside = await client.call("explore", {
      ...args,
      choices: "../private.json",
    });
    assert.equal(outside.isError, true);
    const fail = await client.call("explore", {
      ...args,
      choices: {
        ...two,
        choices: [two.choices[0], { label: "invalid", inputs: { length: -1 } }],
      },
    });
    assert.equal(fail.isError, true);
    assert.equal(fail.structuredContent.code, "FRAME_CAPTURE");
    assert.deepEqual(
      (await readdir(join(root, "compare"))).sort(),
      [basename(before.directory), basename(second.directory)].sort(),
    );
    assert.equal(await sha(before.samples[3].path), before.samples[3].sha256);
  },
);

async function inspectPage(t, root, result) {
  const moved = join(root, "移动 100% #1");
  await cp(result.directory, moved, { recursive: true });
  const options = browserOptions();
  const browser = await chromium.launch(
    options.executablePath ? options : { channel: "chromium" },
  );
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [],
    network = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route(/^https?:/u, (r) => {
    network.push(r.request().url());
    return r.abort();
  });
  await page.goto(pathToFileURL(join(moved, "index.html")).href);
  assert.equal(await page.title(), "方案对比 · ZiMotion");
  assert.equal(await page.locator("#b-caption").textContent(), literal);
  assert.equal(await page.locator("img").count(), 5);
  assert.equal(await page.locator("#changes bdi").count(), 6);
  const divider = page.locator("#divider");
  const rect = await divider.boundingBox();
  await page.mouse.click(
    rect.x + rect.width * 0.25,
    rect.y + rect.height * 0.5,
  );
  assert.equal(await divider.inputValue(), "25");
  await divider.press("ArrowRight");
  assert.equal(await divider.inputValue(), "26");
  assert.equal(await divider.getAttribute("aria-valuetext"), "A 26%");
  await page.click("#rail button:nth-child(3)");
  assert.equal(await page.locator("#percent").textContent(), "0%");
  await page.selectOption("#a", "2");
  assert.equal(await page.locator("#percent").textContent(), "文件不同");
  await page.click("#swap");
  assert.equal(await page.inputValue("#b"), "2");
  await page.selectOption("#variant", "story");
  await page.click("#frames button:last-child");
  assert.equal(
    await page.locator("#original").getAttribute("href"),
    "proof-11.png",
  );
  await page.click("[data-mode=pair]");
  assert.equal(await page.locator("#comparison .picture:visible").count(), 2);
  assert.equal(await divider.isVisible(), false);
  await page.click("[data-mode=single]");
  assert.equal(await page.locator("#comparison .picture:visible").count(), 1);
  assert.equal(await page.locator("#b-image").isVisible(), true);
  await page.click("summary");
  assert.match(
    await page.locator("#reproduce").textContent(),
    /--frame 4 --data inputs-02.json --variant story/,
  );
  assert.ok(
    (await page.locator("#command").textContent()).endsWith(
      result.baseSha256 + " --render --wait",
    ),
  );
  const pending = page.waitForEvent("download");
  await page.click("#save");
  const download = await pending;
  assert.equal(download.suggestedFilename(), "inputs-02.json");
  assert.equal(
    await sha(await download.path()),
    await sha(result.choices[1].data),
  );
  for (const width of [320, 390, 844, 1024, 1400]) {
    await page.setViewportSize({ width, height: 820 });
    for (const mode of ["wipe", "pair", "single"]) {
      await page.click("[data-mode=" + mode + "]");
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
  }
  await page.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  assert.equal(await page.locator("#missing").isVisible(), false);
  assert.deepEqual(errors, []);
  assert.deepEqual(network, []);
}
