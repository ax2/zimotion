import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { browserOptions } from "../scripts/fixtures.mjs";

const cli = fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url));
const exec = promisify(execFile);
test(
  "standalone CLI creates, checks, previews, snapshots, renders and hands off a mixed project",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-author-e2e-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const env = { ...process.env };
    for (const key of Object.keys(env))
      if (/API_KEY$|^ZIMOTION_AI_/iu.test(key)) delete env[key];
    const cliCall = (...args) =>
      exec(process.execPath, [cli, ...args], {
        cwd: root,
        env,
        windowsHide: true,
      });
    const run = async (...args) => JSON.parse((await cliCall(...args)).stdout);
    await run("init", "original");
    await run("export", "original", "交付 工程");
    await rename(join(root, "original"), join(root, "unavailable"));
    const project = "交付 工程";
    const report = await run(
      "check",
      project,
      "--frame",
      "24",
      "--frame",
      "23",
    );
    assert.deepEqual(report.sampledFrames, [23, 24]);
    const info = await run("inspect", project, "--frame", "24");
    assert.equal(info.layers[0].frame, 0);
    const preview = await run("preview", project, "review");
    assert.deepEqual(preview.frames, [0, 23, 24, 47]);
    const manifest = JSON.parse(await readFile(preview.manifest, "utf8"));
    const screenshot = await run(
      "snapshot",
      project,
      "cut.png",
      "--frame",
      "24",
    );
    const rendered = await run(
      "render",
      project,
      "jobs",
      "--workers",
      "2",
      "--wait",
    );
    assert.equal(rendered.phase, "succeeded");
    assert.equal(rendered.output.stream.nb_read_frames, 48);
    assert.ok((await readFile(rendered.output.video)).length > 0);
    for (const sample of manifest.frames) {
      const png = await readFile(
        new URL(sample.image, pathToFileURL(preview.page)),
      );
      const final = await readFile(
        join(
          rendered.output.frames,
          String(sample.frame).padStart(6, "0") + ".png",
        ),
      );
      assert.deepEqual(png, final);
      if (sample.frame === 24)
        assert.deepEqual(await readFile(screenshot.path), png);
    }
    const browser = await chromium.launch({
      ...browserOptions(),
      ...(!process.env.ZIMOTION_CHROMIUM && { channel: "chromium" }),
      args: ["--disable-gpu"],
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(pathToFileURL(preview.page).href);
      await page
        .getByRole("button", { name: "查看第 23 帧", exact: true })
        .click();
      assert.equal(
        await page.locator("#shot").textContent(),
        manifest.frames[1].shot,
      );
      await page.getByRole("button", { name: "下一帧", exact: true }).click();
      assert.equal(await page.locator("#shot").textContent(), info.shot);
      await page.locator("#screen").evaluate((img) => img.decode());
      assert.equal(
        await page.locator("#screen").evaluate((img) => img.naturalWidth),
        report.width,
      );
      assert.ok(
        await page
          .locator("#layers")
          .textContent()
          .then((s) => s.includes("源帧 0")),
      );
      assert.equal(await page.locator("#play").isVisible(), false);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      const file = join(root, project, "zimotion.json");
      const short = JSON.parse(await readFile(file, "utf8"));
      short.scenes = short.scenes.slice(0, 1);
      short.durationFrames = short.scenes[0].endFrame = 3;
      await writeFile(file, JSON.stringify(short));
      const all = await run("preview", project, "review", "--all");
      await page.goto(pathToFileURL(all.page).href);
      // A frame already in progress can have a timestamp before the click.
      assert.deepEqual(
        await page.evaluate(() => {
          const play = document.getElementById("play");
          const seek = document.getElementById("seek");
          const request = window.requestAnimationFrame;
          const cancel = window.cancelAnimationFrame;
          let tick;
          window.requestAnimationFrame = (callback) => {
            tick = callback;
            return 1;
          };
          window.cancelAnimationFrame = () => {
            tick = undefined;
          };
          try {
            return [0, 1].map((start) => {
              seek.value = String(start);
              seek.dispatchEvent(new Event("input"));
              const before = performance.now() - 1;
              play.click();
              tick(before);
              const first = Number(seek.value);
              tick(performance.now() + 1000);
              return [first, Number(seek.value), play.textContent];
            });
          } finally {
            window.requestAnimationFrame = request;
            window.cancelAnimationFrame = cancel;
            seek.value = "0";
            seek.dispatchEvent(new Event("input"));
          }
        }),
        [
          [0, 2, "播放"],
          [1, 2, "播放"],
        ],
      );
      await page.getByRole("button", { name: "播放", exact: true }).click();
      await page.waitForFunction(
        () => document.getElementById("seek").value === "2",
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
    const entry = join(root, project, "scenes", "seek.ts");
    await writeFile(
      entry,
      (await readFile(entry, "utf8")).replace(
        "const canvas =",
        'if (frame === 0) throw new Error("fixture frame failure"); const canvas =',
      ),
    );
    await assert.rejects(
      cliCall("preview", project, "failed-review"),
      (error) => {
        const d = JSON.parse(error.stderr);
        assert.equal(error.code, 1);
        assert.equal(d.code, "FRAME_CAPTURE");
        assert.match(d.location, /@ 0/);
        return true;
      },
    );
    assert.deepEqual(await readdir(join(root, "failed-review")), []);
  },
);
