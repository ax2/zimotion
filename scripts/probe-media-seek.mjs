// M0 experiment on a generated, trusted fixture outside the formal frame bridge.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { browserOptions } from "./fixtures.mjs";

const root = "output/media-seek";
await mkdir(root, { recursive: true });
const directory = await mkdtemp(join(root, "probe-"));
const filename = join(directory, "gray-ramp.mp4");
const ffmpeg = process.env.ZIMOTION_FFMPEG || "ffmpeg";
const width = 64;
const height = 64;
const fps = { numerator: 30000, denominator: 1001 };
const count = 16;
const pixels = width * height;
const gray = Buffer.alloc(pixels * count);
for (let frame = 0; frame < count; frame++) {
  gray.fill(20 + frame * 14, frame * pixels, (frame + 1) * pixels);
}
const run = (args, input) =>
  execFileSync(ffmpeg, ["-v", "error", ...args], {
    input,
    timeout: 30000,
    windowsHide: true,
  });
run(
  [
    "-f",
    "rawvideo",
    "-pixel_format",
    "gray",
    "-video_size",
    `${width}x${height}`,
    "-framerate",
    `${fps.numerator}/${fps.denominator}`,
    "-i",
    "pipe:0",
    "-an",
    "-c:v",
    "libx264",
    "-g",
    "8",
    "-pix_fmt",
    "yuv420p",
    filename,
  ],
  gray,
);
const rgb = run([
  "-i",
  filename,
  "-f",
  "rawvideo",
  "-pix_fmt",
  "rgb24",
  "pipe:1",
]);
if (rgb.length !== pixels * 3 * count)
  throw new Error("Unexpected reference frame count");
const reference = Array.from({ length: count }, (_, i) => rgb[i * pixels * 3]);
if (reference.some((v, i) => i > 0 && v - reference[i - 1] < 8))
  throw new Error("Decoded fixture levels cannot distinguish adjacent frames");
const video = await readFile(filename);
const options = browserOptions();
const browser = await chromium.launch(
  options.executablePath ? options : { channel: "chromium" },
);
const order = [
  15, 0, 8, 7, 1, 14, 2, 13, 3, 12, 4, 11, 5, 10, 6, 9, 0, 15, 8, 8,
];
const report = {
  chromium: browser.version(),
  node: process.version,
  platform: process.platform,
  fps,
  ffmpeg: run(["-version"]).toString().split(/\r?\n/u)[0],
  sha256: createHash("sha256").update(video).digest("hex"),
  reference,
  samples: [],
};
try {
  const page = await browser.newPage();
  await page.setContent(
    '<video muted preload="auto"></video><canvas width="1" height="1"></canvas>',
  );
  await page.evaluate(async (base64) => {
    const media = document.querySelector("video");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Media load timed out")),
        10000,
      );
      media.onloadeddata = () => {
        clearTimeout(timeout);
        resolve();
      };
      media.onerror = () => {
        clearTimeout(timeout);
        reject(new Error(media.error.message));
      };
      media.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    });
  }, video.toString("base64"));
  for (const offset of [0, 0.5]) {
    for (const target of order) {
      const time = ((target + offset) * fps.denominator) / fps.numerator;
      const level = await page.evaluate(async (seconds) => {
        const media = document.querySelector("video");
        // A repeated target already has decoded data; no new seek event is required.
        if (Math.abs(media.currentTime - seconds) > 0.000001) {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(new Error("Media seek timed out")),
              10000,
            );
            media.onseeked = () => {
              clearTimeout(timeout);
              resolve();
            };
            media.currentTime = seconds;
          });
        }
        const context = document
          .querySelector("canvas")
          .getContext("2d", { willReadFrequently: true });
        context.drawImage(media, 0, 0, 1, 1);
        return context.getImageData(0, 0, 1, 1).data[0];
      }, time);
      const deltas = reference.map((value) => Math.abs(value - level));
      const decoded = deltas.indexOf(Math.min(...deltas));
      report.samples.push({
        offset,
        target,
        decoded,
        level,
        delta: deltas[target],
      });
    }
  }
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await writeFile(
    join(directory, "report.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
}
console.log(directory);
if (report.error) console.error(report.error);
for (const offset of [0, 0.5]) {
  const samples = report.samples.filter((sample) => sample.offset === offset);
  console.log(
    JSON.stringify({
      offset,
      samples: samples.length,
      wrongFrame: samples.filter((sample) => sample.target !== sample.decoded)
        .length,
      maxLevelError: samples.length
        ? Math.max(...samples.map((sample) => sample.delta))
        : null,
    }),
  );
}
