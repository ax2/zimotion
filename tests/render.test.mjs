import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { installBridge } from "../dist/packages/browser/src/bridge.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { encodeMp4 } from "../dist/packages/browser/src/encoder.js";
import { frameRandom } from "../dist/packages/core/src/clock.js";
import { browserOptions, loadDemo } from "../scripts/fixtures.mjs";

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

test(
  "HTML and TypeScript frames survive random seeks and independent workers",
  { timeout: 60000 },
  async (t) => {
    const { project, resources } = await loadDemo("mixed");
    const serial = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => serial.close());
    const parallel = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => parallel.close());

    const frames = [0, 9, 23, 24, 31, 47];
    const expected = new Map();
    for (const frame of frames)
      expected.set(frame, hash(await serial.capture(frame)));
    assert.equal(new Set(expected.values()).size, frames.length);

    for (const [left, right] of [
      [47, 9],
      [0, 31],
      [24, 23],
      [9, 24],
    ]) {
      const actual = await Promise.all([
        serial.capture(left),
        parallel.capture(right),
      ]);
      assert.deepEqual(actual.map(hash), [
        expected.get(left),
        expected.get(right),
      ]);
    }
  },
);

test(
  "the complete 1080p mixed sequence matches across browser workers",
  { timeout: 90000 },
  async (t) => {
    const { project, resources } = await loadDemo("mixed");
    project.width = 1920;
    project.height = 1080;
    const options = browserOptions();
    const serial = await createBrowserRenderer(project, resources, options);
    const expected = [];
    try {
      for (let frame = 0; frame < project.durationFrames; frame++) {
        expected.push(hash(await serial.capture(frame)));
      }
    } finally {
      await serial.close();
    }

    const first = await createBrowserRenderer(project, resources, options);
    t.after(() => first.close());
    const second = await createBrowserRenderer(project, resources, options);
    t.after(() => second.close());
    const midpoint = Math.floor(project.durationFrames / 2);
    const ranges = [
      [first, 0, midpoint],
      [second, midpoint, project.durationFrames],
    ];
    await Promise.all(
      ranges.map(async ([worker, start, end]) => {
        for (let frame = start; frame < end; frame++) {
          assert.equal(
            hash(await worker.capture(frame)),
            expected[frame],
            `frame ${frame}`,
          );
        }
      }),
    );
  },
);

test(
  "capture awaits frame updates and declared image decoding",
  { timeout: 30000 },
  async (t) => {
    const { project } = await loadDemo("html");
    const resources = new Map([
      [
        "/scenes/rings.html",
        {
          contentType: "text/html",
          body: `<img width="200" height="200"><script>
        window.zimotion.onFrame(async ({frame}) => {
          await Promise.resolve();
          document.querySelector('img').src = frame ? '/green.svg' : '/red.svg';
        });
      </script>`,
        },
      ],
      ...["green", "red"].map((color) => [
        `/${color}.svg`,
        {
          contentType: "image/svg+xml",
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${color}"/></svg>`,
        },
      ]),
    ]);
    const renderer = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => renderer.close());
    const first = hash(await renderer.capture(0));
    assert.notEqual(hash(await renderer.capture(1)), first);
    assert.equal(hash(await renderer.capture(0)), first);
  },
);

for (const asset of [
  {
    name: "font",
    path: "/Ahem.ttf",
    contentType: "font/ttf",
    body: () => readFile(new URL("./fixtures/Ahem.ttf", import.meta.url)),
    html: `<style>
      @font-face { font-family: Ahem; src: url('/Ahem.ttf'); font-display: swap }
      body { margin: 0; font: 32px/1 serif }
      body.loaded { font-family: Ahem, serif }
      </style><span>ABC</span><script>
      window.zimotion.onFrame(() => document.body.classList.add('loaded'));
      </script>`,
    isReady: () => Array.from(document.fonts)[0].status === "loaded",
  },
  {
    name: "image",
    path: "/square.svg",
    contentType: "image/svg+xml",
    body: () =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="red"/></svg>',
    html: `<img width="64" height="64"><script>
      window.zimotion.onFrame(() => document.images[0].src = '/square.svg');
      </script>`,
    isReady: () => document.images[0].naturalWidth === 64,
  },
]) {
  test(
    `frame bridge waits for a delayed ${asset.name}`,
    { timeout: 30000 },
    async (t) => {
      const options = browserOptions();
      const browser = await chromium.launch(
        options.executablePath ? options : { channel: "chromium" },
      );
      t.after(() => browser.close());
      const page = await browser.newPage({
        viewport: { width: 160, height: 100 },
      });
      const gate = Promise.withResolvers();
      await page.addInitScript({
        content: `(${installBridge.toString()})(${frameRandom.toString()});`,
      });
      await page.route("**/*", async (route) => {
        const url = route.request().url();
        if (url === "http://zimotion.invalid/fixture") {
          await route.fulfill({
            contentType: "text/html",
            body: "<!doctype html>" + asset.html,
          });
        } else if (url === "http://zimotion.invalid" + asset.path) {
          await gate.promise;
          await route.fulfill({
            contentType: asset.contentType,
            body: await asset.body(),
          });
        } else {
          await route.abort();
        }
      });
      await page.goto("http://zimotion.invalid/fixture");
      const fallback = hash(await page.screenshot());
      const request = page.waitForRequest(
        "http://zimotion.invalid" + asset.path,
        {
          timeout: 10000,
        },
      );
      let completed = false;
      const frame = page
        .evaluate(() =>
          window.zimotion.setFrame({
            frame: 0,
            fpsNumerator: 30,
            fpsDenominator: 1,
            timeSeconds: 0,
            durationFrames: 1,
          }),
        )
        .then(() => {
          completed = true;
        });
      try {
        await request;
        assert.equal(await page.evaluate(asset.isReady), false);
        assert.equal(completed, false);
      } finally {
        gate.resolve();
        await frame;
      }
      assert.equal(await page.evaluate(asset.isReady), true);
      assert.notEqual(hash(await page.screenshot()), fallback);
    },
  );
}

test(
  "capture reports uncontrolled animation, undeclared resources and wall-clock usage",
  { timeout: 45000 },
  async () => {
    const { project } = await loadDemo("html");
    for (const [body, diagnostic] of [
      [
        "<style>body {animation:x 1s infinite} @keyframes x {to {opacity:0}}</style>",
        /Uncontrolled CSS/,
      ],
      ['<img src="/missing.svg">', /Unavailable scene resource/],
      [
        "<video></video>",
        /Video and audio elements are outside the M0 frame bridge/,
      ],
      [
        "<audio></audio>",
        /Video and audio elements are outside the M0 frame bridge/,
      ],
      ["<script>Date.now()</script>", /Date\.now\(\) is unavailable/],
    ]) {
      const resources = new Map([
        ["/scenes/rings.html", { contentType: "text/html", body }],
      ]);
      const renderer = await createBrowserRenderer(
        project,
        resources,
        browserOptions(),
      );
      try {
        await assert.rejects(() => renderer.capture(0), diagnostic);
      } finally {
        await renderer.close();
      }
    }
  },
);

test(
  "FFmpeg encodes and verifies fractional rate, frame count and dimensions",
  {
    timeout: 60000,
  },
  async (t) => {
    const { project, resources } = await loadDemo("html");
    project.durationFrames = 3;
    project.scenes[0].endFrame = 3;
    project.fps = { numerator: 30000, denominator: 1001 };
    const directory = await mkdtemp(join(tmpdir(), "zimotion-test-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const frames = join(directory, "frames");
    await mkdir(frames);

    const renderer = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    try {
      for (let frame = 0; frame < 3; frame++) {
        await writeFile(
          join(frames, `00000${frame}.png`),
          await renderer.capture(frame),
        );
      }
    } finally {
      await renderer.close();
    }
    const stream = await encodeMp4(
      project,
      frames,
      join(directory, "test.mp4"),
      process.env.ZIMOTION_FFMPEG,
    );
    assert.equal(stream.avg_frame_rate, "30000/1001");
    assert.equal(Number(stream.nb_read_frames), 3);
    project.durationFrames = project.scenes[0].endFrame = 4;
    await assert.rejects(() =>
      encodeMp4(
        project,
        frames,
        join(directory, "missing.mp4"),
        process.env.ZIMOTION_FFMPEG,
      ),
    );
    assert.deepEqual((await readdir(directory)).sort(), ["frames", "test.mp4"]);
  },
);
