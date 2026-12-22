import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  copyFile,
  readFile,
  mkdtemp,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { chromium } from "playwright";
import {
  narrateStory,
  produceProject,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import { story, speech, wave } from "./story-fixture.mjs";

const trial = fileURLToPath(
  new URL("../scripts/authoring-trial.mjs", import.meta.url),
);
const run = async (...args) => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    trial,
    ...args,
  ]);
  return JSON.parse(stdout);
};
test("blind review decodes real local media, switches on the same frame and saves resumable ratings", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zm-panel-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const settings = {
    width: 320,
    height: 180,
    fps: { numerator: 30000, denominator: 1001 },
  };
  const timed = await narrateStory(
    story,
    join(root, "program.zim"),
    speech,
    settings,
  );
  async function produce(project, title) {
    const { baseSha256 } = await readProgramSource(project.directory);
    const result = await produceProject(
      project.directory,
      join(root, "production"),
      {
        render: true,
        wait: true,
        workers: 1,
        browser: browserOptions(),
        variants: ["film"],
        inputs: { title },
        baseSha256,
      },
    );
    const job = result.outputs[0].job;
    assert.equal(job.phase, "succeeded");
    return {
      entry: {
        status: "complete",
        variant: "film",
        report: relative(root, result.report).replaceAll("\\", "/"),
      },
      video: job.output.video,
    };
  }
  const one = await produce(timed, "First"),
    two = await produce(timed, "Later");
  const source = "</script><script>window.leaked=true</script> <$&>";
  const item = {
    id: "privatecase",
    source,
    instruction: "Factual fidelity",
    entries: [one.entry, two.entry, { status: "reused", from: "privateafter" }],
  };
  const plan = {
    schemaVersion: 1,
    routes: ["privatebefore", "privateafter", "privatereview"],
    method: "private details",
    cases: [item],
  };
  const manifest = join(root, "plan.json");
  async function pack() {
    await writeFile(manifest, JSON.stringify(plan));
    return run("prepare", manifest, join(root, "panels"));
  }
  const report = await pack();
  assert.equal(report.cuts, 2);
  assert.equal(report.results[2].reused, 1);
  const audit = JSON.parse(await readFile(report.key, "utf8"));
  assert.equal(audit.records[0].evidence.video.avg_frame_rate, "30000/1001");
  const html = await readFile(report.index, "utf8");
  assert.doesNotMatch(
    html,
    /privateafter|privatecase|private details|production\.json|<script>window\.leaked/,
  );
  assert.deepEqual((await readdir(dirname(report.index))).sort(), [
    "1-A.mp4",
    "1-B.mp4",
    "index.html",
  ]);
  const browser = await chromium.launch(browserOptions());
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const errors = [],
      network = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if (!r.url().startsWith("file:")) network.push(r.url());
    });
    await page.goto(pathToFileURL(report.index).href);
    assert.equal(await page.textContent("#source"), source);
    assert.equal(await page.evaluate(() => window.leaked), undefined);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    const film = page.locator("#film");
    if (
      await film.evaluate(
        (v) => !!v.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
      )
    ) {
      await page.waitForFunction(
        () => document.querySelector("video").readyState >= 2,
      );
      await page.click("#advance");
      await page.waitForFunction(
        () => document.querySelector("video").currentTime > 0.03,
      );
      await page.click("#cuts button:nth-child(2)");
      await page.waitForFunction(() => {
        const v = document.querySelector("video");
        return (
          v.currentSrc.endsWith("/1-B.mp4") && v.readyState >= 2 && !v.seeking
        );
      });
      assert.equal(
        await film.evaluate((v) => Math.floor((v.currentTime * 30000) / 1001)),
        1,
      );
      await page.click("#previous");
      assert.equal(await page.inputValue("#position"), "0");
      await page.click("#back");
    }
    await page.click("fieldset:nth-child(2) button:nth-child(5)");
    await page.fill("#recall", "light");
    await page.click("#next");
    assert.equal(await page.inputValue("#recall"), "");
    await page.click("fieldset:nth-child(2) button:nth-child(3)");
    const pending = page.waitForEvent("download");
    await page.click("#download");
    const saved = join(root, "test-ballot.json");
    await (await pending).saveAs(saved);
    const result = await run("tally", report.key, saved);
    assert.equal(result.pairs[0].paired.visual.n, 1);
    assert.equal(result.pairs[0].paired.intent.n, 0);
    assert.equal(result.pairs[2].same, 1);
    await page.reload();
    await page.setInputFiles("#load", saved);
    await page.waitForFunction(
      () => document.querySelector("textarea").value === "light",
    );
    assert.equal(
      await page
        .locator("fieldset:nth-child(2) [aria-pressed=true]")
        .textContent(),
      "5",
    );
    await page.setInputFiles("#load", report.key);
    await page.waitForFunction(() =>
      document.getElementById("notice").textContent.includes("无法导入"),
    );
    assert.equal(await page.inputValue("#recall"), "light");
    assert.deepEqual(network, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  item.entries[1].sha256 = "0".repeat(64);
  await assert.rejects(pack(), /Selected video has changed/);
  delete item.entries[1].sha256;
  // Keep the original report and swap just its MP4 with a valid, equally long cut using different sound.
  const alternative = await narrateStory(
    story,
    join(root, "new.zim"),
    {
      ...speech,
      async speak({ index }) {
        return wave(6600 + index * 2100, 3800);
      },
    },
    settings,
  );
  const three = await produce(alternative, "Later");
  await copyFile(three.video, two.video);
  await assert.rejects(
    pack(),
    /matching video timing, dimensions and audio|Audio disagrees/,
  );
  await writeFile(two.video, Buffer.from("not a movie"));
  await assert.rejects(pack(), /privatecase/);
});
