import { createHash } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { PNG } from "pngjs";
import { openProject } from "./project.js";
import { previewSnapshot } from "./preview.js";
import type { BrowserOptions } from "./preview.js";
import { reviewFrames, reviewLayout } from "./review.js";

const thresholds = { blackMax: 8, whiteMin: 247, coverage: 0.995 } as const;

function measure(png: Buffer) {
  const { data, width, height } = PNG.sync.read(png);
  const pixels = width * height;
  let dark = 0,
    light = 0,
    transparent = 0;
  const first = data.readUInt32LE(0);
  let solid = true;
  for (let i = 0; i < data.length; i += 4) {
    if (solid && data.readUInt32LE(i) !== first) solid = false;
    if (data[i + 3] === 0) {
      transparent++;
      continue;
    }
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!;
    if (Math.max(r, g, b) <= thresholds.blackMax) dark++;
    if (Math.min(r, g, b) >= thresholds.whiteMin) light++;
  }
  return {
    rgbaSha256: createHash("sha256").update(data).digest("hex"),
    darkRatio: dark / pixels,
    lightRatio: light / pixels,
    transparentRatio: transparent / pixels,
    solid,
  };
}

function blankSignal(metrics: ReturnType<typeof measure>) {
  if (metrics.transparentRatio >= thresholds.coverage) return "transparent";
  if (metrics.darkRatio >= thresholds.coverage) return "near_black";
  if (metrics.lightRatio >= thresholds.coverage) return "near_white";
  if (metrics.solid) return "solid_color";
  return undefined;
}

export async function checkVisualQuality(
  directory: string,
  output: string,
  extraFrames: readonly number[] = [],
  browser: BrowserOptions = {},
) {
  const snapshot = openProject(directory);
  const model = reviewLayout(snapshot);
  const frames = reviewFrames(model.shots, extraFrames);
  const samples: {
    shot: string;
    frame: number;
    image: string;
    metrics: ReturnType<typeof measure>;
  }[] = [];
  const warnings: {
    shot: string;
    frame: number;
    code: NonNullable<ReturnType<typeof blankSignal>> | "repeated_sample";
    previousFrame?: number;
  }[] = [];
  const preview = await previewSnapshot(
    snapshot,
    directory,
    output,
    { frames, browser },
    (frame, path, png) => {
      const shot = model.shots.find(
        (item) => frame >= item.startFrame && frame < item.endFrame,
      )!.id;
      const metrics = measure(png);
      const code = blankSignal(metrics);
      if (code) warnings.push({ shot, frame, code });
      const previous = samples.at(-1);
      if (
        previous?.shot === shot &&
        previous.metrics.rgbaSha256 === metrics.rgbaSha256
      ) {
        warnings.push({
          shot,
          frame,
          code: "repeated_sample",
          previousFrame: previous.frame,
        });
      }
      samples.push({
        shot,
        frame,
        image: basename(dirname(path)) + "/" + basename(path),
        metrics,
      });
    },
  );
  const run = dirname(preview.page);
  const report = join(run, "quality.json");
  const summary = {
    schemaVersion: 1 as const,
    frames,
    chromium: preview.chromium,
    warnings,
  };
  try {
    await writeFile(
      report,
      JSON.stringify({ ...summary, ...model, thresholds, samples }, null, 2) +
        "\n",
      { flag: "wx" },
    );
    return { ...summary, report, page: preview.page };
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
