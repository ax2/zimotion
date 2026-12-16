import { writeInspection } from "./review-desk.js";
import { compareAudio } from "./audio-review.js";
import {
  reviewedSnapshot,
  reviewLayout,
  reviewPlan,
  spread,
  type ReviewSamplingOptions,
} from "./review-sampling.js";
import { comparisonSheet } from "./thumbnail.js";
import { changeImage } from "./pixel-difference.js";
import { PNG } from "pngjs";
import { captionCoverage } from "./caption-review.js";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject } from "./files.js";

import type { ProjectSnapshot } from "./project.js";
import { previewSnapshot } from "./preview.js";
import type { BrowserOptions } from "./preview.js";

export interface ReviewOptions extends ReviewSamplingOptions {
  readonly revisionSha256?: string;
  /** Compare pre-encode PCM separately from visible changes. */
  readonly audio?: boolean;
}

interface FrameImage {
  readonly image: string;
  readonly sha256: string;
}
async function readFrame(run: string, ref: FrameImage) {
  const bytes = await readFile(join(run, ref.image));
  if (createHash("sha256").update(bytes).digest("hex") !== ref.sha256)
    throw new Error("A preview changed during comparison: " + ref.image);
  return PNG.sync.read(bytes);
}

async function inspectChange(
  run: string,
  frame: number,
  a: FrameImage,
  b: FrameImage,
) {
  if (a.sha256 === b.sha256) return;
  const { image, metrics } = changeImage(
    await readFrame(run, a),
    await readFrame(run, b),
  );
  if (!metrics.changedPixels) return;
  const delta = "delta-" + String(frame).padStart(6, "0") + ".png";
  const bytes = PNG.sync.write(image);
  await writeFile(join(run, delta), bytes, { flag: "wx" });
  return {
    ...metrics,
    image: delta,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
export async function reviewProject(
  directory: string,
  revision: string,
  output: string,
  shot: string,
  extraFrames: readonly number[] = [],
  browser: BrowserOptions = {},
  options: ReviewOptions = {},
) {
  const {
    snapshot: original,
    baseSha256,
    inputsSha256,
  } = await reviewedSnapshot(directory, options, options.baseSha256);
  const {
    snapshot: revised,
    baseSha256: revisionSha256,
    inputsSha256: revisionInputsSha256,
  } = await reviewedSnapshot(
    revision,
    options,
    options.revisionSha256,
    "revisionSha256",
  );
  const model = reviewLayout(original);
  if (JSON.stringify(model) !== JSON.stringify(reviewLayout(revised)))
    throw new AuthoringError(
      "REVIEW_LAYOUT",
      revision,
      "Project layouts differ",
      "Match dimensions, frame rate, shot IDs and frame ranges before reviewing.",
    );
  if (!model.shots.some((item) => item.id === shot))
    throw new AuthoringError(
      "REVIEW_SHOT",
      shot,
      "Unknown target shot",
      "Use a shot ID from inspect.",
    );
  const { frames, coverage, sampling } = reviewPlan(
    model,
    extraFrames,
    options,
    [original.project, revised.project],
    shot,
  );
  const captions = {
    before: captionCoverage(original.project, frames),
    after: captionCoverage(revised.project, frames),
  };
  for (const source of [directory, revision])
    assertOutputOutsideProject(source, output);
  const audio = options.audio
    ? compareAudio(original, revised, shot, options)
    : undefined;
  const parent = resolve(output);
  await mkdir(parent, { recursive: true });
  const run = await mkdtemp(join(parent, "review-"));
  try {
    async function capture(snapshot: ProjectSnapshot, source: string) {
      const images = new Map<number, FrameImage>();
      const preview = await previewSnapshot(
        snapshot,
        source,
        run,
        { frames, browser },
        (frame, path, png) => {
          images.set(frame, {
            image: relative(run, path).split(sep).join("/"),
            sha256: createHash("sha256").update(png).digest("hex"),
          });
        },
      );
      return { ...preview, images };
    }
    const before = await capture(original, directory);
    const after = await capture(revised, revision);
    const samples = [];
    for (const frame of frames) {
      const a = before.images.get(frame)!;
      const b = after.images.get(frame)!;
      const owner = model.shots.find(
        (item) => frame >= item.startFrame && frame < item.endFrame,
      )!;
      const delta = await inspectChange(run, frame, a, b);
      samples.push({
        frame,
        shot: owner.id,
        changed: !!delta,
        encodedChanged: a.sha256 !== b.sha256,
        delta,
        before: a,
        after: b,
      });
    }
    const changed = samples.filter((item) => item.changed);
    const targetFrames = changed
      .filter((item) => item.shot === shot)
      .map((item) => item.frame);
    const unexpectedFrames = changed
      .filter((item) => item.shot !== shot)
      .map((item) => item.frame);
    const verdict = unexpectedFrames.length
      ? "unexpected_changes"
      : targetFrames.length
        ? "target_only"
        : "no_visible_change";
    const changes = samples.flatMap((s) =>
      s.delta ? [{ frame: s.frame, shot: s.shot, ...s.delta }] : [],
    );
    const surprises = spread(unexpectedFrames, 8);
    const sheetFrames = changes.length
      ? [...surprises, ...spread(targetFrames, 8 - surprises.length)].sort(
          (a, b) => a - b,
        )
      : spread(frames, 3);
    const view = comparisonSheet(model.width, model.height, sheetFrames);
    for (const n of sheetFrames) {
      const sample = samples.find((s) => s.frame === n)!;
      const a = await readFrame(run, sample.before);
      const b = await readFrame(run, sample.after);
      const mask = sample.delta
        ? await readFrame(run, sample.delta)
        : changeImage(a, b).image;
      view.add(
        n,
        a,
        b,
        mask,
        sample.shot !== shot && sample.changed,
        sample.delta?.bounds,
      );
    }
    const sheet = join(run, "comparison.png");
    await writeFile(sheet, view.png(), { flag: "wx" });
    const summary = {
      schemaVersion: 1 as const,
      shot,
      verdict,
      baseSha256,
      revisionSha256,
      inputsSha256,
      revisionInputsSha256,
      sampling,
      ...(audio && { audio }),
      changes,
      sheetFrames,
      targetFrames,
      unexpectedFrames,
      frames,
      chromium: before.chromium,
      ...(coverage && {
        composites: { before: coverage[0]!, after: coverage[1]! },
      }),
      ...((captions.before.length || captions.after.length) && { captions }),
    };
    const report = join(run, "review.json");
    await writeFile(
      report,
      JSON.stringify(
        {
          ...summary,
          ...model,
          samples,
          sheet: "comparison.png",
          viewer: "review.html",
        },
        null,
        2,
      ) + "\n",
    );
    const inspection = await writeInspection(run, report, {
      kind: "review",
      fps: model.fps,
      width: model.width,
      height: model.height,
      durationFrames: model.durationFrames,
      subject: shot,
      gaps: sampling.gaps,
      samples: samples.map((s) => ({
        frame: s.frame,
        shot: s.shot,
        image: s.after.image,
        before: s.before.image,
        ...(s.delta && {
          delta: {
            image: s.delta.image,
            changedRatio: s.delta.changedRatio,
            maxChannelDelta: s.delta.maxChannelDelta,
            ...(s.delta.bounds && { bounds: s.delta.bounds }),
          },
        }),
      })),
      warnings: [],
      ...(audio && { audio }),
    });
    return {
      ...summary,
      ...inspection,
      report,
      sheet,
      before: before.page,
      after: after.page,
    };
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
