import { writeInspection } from "./review-desk.js";
import { checkAudio, type AudioWarning } from "./audio-review.js";
import { motionReview, type MotionWarning } from "./motion-review.js";
import { difference } from "./pixel-difference.js";
export { difference } from "./pixel-difference.js";
import { outsideClip } from "../../browser/src/composite-text.js";
import { captionCoverage, captionProbes } from "./caption-review.js";
import {
  frameTextOverlap,
  overlapThresholds,
  type TextOverlap,
} from "./text-overlap.js";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  reportBounds,
  type MeasuredText,
  type TextBounds,
  type TextObserver,
} from "../../browser/src/text-bounds.js";
import { PNG } from "pngjs";
import { contactSheet } from "./thumbnail.js";
import {
  frameColors,
  suggestFrames,
  type FrameCandidate,
} from "./suggested-frames.js";

import { captureFrames, previewSnapshot } from "./preview.js";
import type { BrowserOptions } from "./preview.js";
import {
  reviewedSnapshot,
  reviewLayout,
  reviewPlan,
  type ReviewSamplingOptions,
} from "./review-sampling.js";

const thresholds = {
  blackMax: 8,
  whiteMin: 247,
  coverage: 0.995,
  safeInset: 0.05,
  minFontFraction: 0.025,
  textOverlap: overlapThresholds,
} as const;

function measure({ data, width, height }: PNG) {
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

type TextCode =
  | "text_clipped"
  | "text_revealing"
  | "text_unsafe"
  | "text_small"
  | "text_scan_limit";
interface TextWarning {
  shot: string;
  frame: number;
  layer: string;
  code: TextCode;
  example?: TextBounds;
}

export interface QualityOptions extends ReviewSamplingOptions {
  readonly verifySeek?: boolean;
  /** Compare sampled pixels with one scene caption track changed at a time. */
  readonly verifyCaptions?: boolean;
  /** Inspect only consecutive frames of the same shot. */
  readonly motion?: boolean;
  /** Measure pre-encode PCM over the range or the entire timeline. */
  readonly audio?: boolean;
}
interface SeekWarning {
  shot: string;
  frame: number;
  code: "seek_mismatch";
  forward: string;
  reverse: string;
  reverseSha256: string;
  changedPixels: number;
  maxChannelDelta: number;
}

export async function checkVisualQuality(
  directory: string,
  output: string,
  extraFrames: readonly number[] = [],
  browser: BrowserOptions = {},
  options: QualityOptions = {},
) {
  const source = await reviewedSnapshot(directory, options, options.baseSha256);
  return inspectSnapshot(
    source,
    directory,
    output,
    extraFrames,
    browser,
    options,
  );
}

type Reviewed = Awaited<ReturnType<typeof reviewedSnapshot>>;

// Capture once. Production publishes exactly these bytes and keeps the
// matching full quality report available for evidence and offline feedback.
export async function inspectProof(
  source: Reviewed,
  directory: string,
  output: string,
  frame: number,
  browser: BrowserOptions = {},
) {
  let image: Buffer | undefined;
  const result = await inspectSnapshot(
    source,
    directory,
    output,
    [],
    browser,
    { start: frame, end: frame + 1 },
    (png) => {
      image = png;
    },
  );
  if (!image || result.frames.length !== 1 || result.frames[0] !== frame)
    throw new Error("Expected the declared proof frame");
  const { report, reportSha256, viewer, warnings } = result;
  return {
    image,
    quality: {
      imageSha256: createHash("sha256").update(image).digest("hex"),
      report,
      reportSha256,
      viewer,
      warningCodes: [...new Set(warnings.map((w) => w.code))],
    },
  };
}

async function inspectSnapshot(
  { snapshot, baseSha256, inputsSha256 }: Reviewed,
  directory: string,
  output: string,
  extraFrames: readonly number[],
  browser: BrowserOptions,
  options: QualityOptions,
  onCapture?: (png: Buffer) => void,
) {
  const model = reviewLayout(snapshot);
  const { frames, coverage, sampling } = reviewPlan(
    model,
    extraFrames,
    options,
    [snapshot.project],
  );
  const motion = options.motion
    ? motionReview(
        model.fps,
        model.selected?.kind === "image" && sampling.mode !== "range",
      )
    : undefined;
  const audio = options.audio ? checkAudio(snapshot, options) : undefined;
  const captions = captionCoverage(snapshot.project, frames);
  const thumbnails = contactSheet(model.width, model.height, frames);
  const candidates: FrameCandidate[] = [];
  const samples: {
    shot: string;
    frame: number;
    image: string;
    metrics: ReturnType<typeof measure>;
  }[] = [];
  const warnings: (
    | MotionWarning
    | AudioWarning
    | TextWarning
    | { shot: string; frame: number; track: string; code: "caption_unchanged" }
    | (TextOverlap & { shot: string; frame: number })
    | SeekWarning
    | {
        shot: string;
        frame: number;
        code: NonNullable<ReturnType<typeof blankSignal>> | "repeated_sample";
        previousFrame?: number;
      }
  )[] = [];
  const textLayers: {
    frame: number;
    layer: string;
    lines: number;
    canvasLines: number;
    truncated: boolean;
  }[] = [];
  let overlap = frameTextOverlap();
  const observeText: TextObserver = (frame, layer, { lines, truncated }) => {
    const shot = model.shots.find(
      (item) => frame >= item.startFrame && frame < item.endFrame,
    )!.id;
    const scan = overlap.add(layer, lines);
    textLayers.push({
      frame,
      layer,
      lines: lines.length,
      canvasLines: lines.filter((line) => line.source === "canvas").length,
      truncated: truncated || scan.truncated,
    });
    const { width, height } = model;
    const warn = (code: TextCode, example: MeasuredText | undefined) => {
      if (example)
        warnings.push({
          shot,
          frame,
          layer,
          code,
          example: reportBounds(example),
        });
    };
    const clipped = (line: TextBounds) =>
      line.clipped || outsideClip(line, line.clip);
    const inset = thresholds.safeInset;
    warn("text_clipped", lines.find(clipped));
    warn(
      "text_revealing",
      lines.find((line) => line.revealing),
    );
    warn(
      "text_unsafe",
      lines.find(
        (line) =>
          !clipped(line) &&
          (line.left < width * inset ||
            line.right > width * (1 - inset) ||
            line.top < height * inset ||
            line.bottom > height * (1 - inset)),
      ),
    );
    warn(
      "text_small",
      lines.find(
        (line) =>
          line.fontSize < Math.min(width, height) * thresholds.minFontFraction,
      ),
    );
    if (truncated || scan.truncated)
      warnings.push({ shot, frame, layer, code: "text_scan_limit" });
  };
  const preview = await previewSnapshot(
    snapshot,
    directory,
    output,
    { frames, browser },
    (frame, path, png) => {
      onCapture?.(png);
      const shot = model.shots.find(
        (item) => frame >= item.startFrame && frame < item.endFrame,
      )!.id;
      const conflict = overlap.result();
      if (conflict) warnings.push({ frame, shot, ...conflict });
      overlap = frameTextOverlap();
      const source = PNG.sync.read(png);
      const metrics = measure(source);
      candidates.push({
        frame,
        shot,
        digest: metrics.rgbaSha256,
        colors: frameColors(source),
      });
      motion?.add({
        frame,
        shot,
        digest: metrics.rgbaSha256,
        data: source.data,
      });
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
      thumbnails.add(
        frame,
        source,
        warnings.some((item) => item.frame === frame),
      );
      samples.push({
        shot,
        frame,
        image: basename(dirname(path)) + "/" + basename(path),
        metrics,
      });
    },
    observeText,
  );
  const run = dirname(preview.page);
  const report = join(run, "quality.json");
  const sheet = join(run, "contact-sheet.png");
  try {
    const movement = motion?.finish();
    for (const note of [
      ...(movement?.warnings ?? []),
      ...(audio?.warnings ?? []),
    ]) {
      warnings.push(note);
      if (frames.includes(note.frame)) thumbnails.mark(note.frame);
    }
    const reverseFrames = options.verifySeek
      ? [...frames].reverse()
      : undefined;
    if (reverseFrames) {
      await captureFrames(
        snapshot,
        reverseFrames,
        browser,
        async (frame, png) => {
          const sample = samples.find((s) => s.frame === frame)!;
          const decoded = PNG.sync.read(png);
          const hash = createHash("sha256").update(decoded.data).digest("hex");
          if (hash === sample.metrics.rgbaSha256) return;
          const original = PNG.sync.read(
            await readFile(join(run, sample.image)),
          );
          const reverse = "reverse-" + String(frame).padStart(6, "0") + ".png";
          await writeFile(join(run, reverse), png, { flag: "wx" });
          warnings.push({
            code: "seek_mismatch",
            frame,
            shot: sample.shot,
            forward: sample.image,
            reverse,
            reverseSha256: hash,
            ...difference(original.data, decoded.data),
          });
          thumbnails.add(frame, original, true);
        },
        () => {},
      );
    }
    const captionChecks: {
      track: string;
      frames: number[];
      unchangedFrames: number[];
    }[] = [];
    if (options.verifyCaptions && model.selected?.kind !== "image") {
      for (const probe of captionProbes(snapshot.project, frames)) {
        const unchangedFrames: number[] = [];
        await captureFrames(
          { ...snapshot, project: probe.project },
          probe.frames,
          browser,
          async (frame, png) => {
            const sample = samples.find((s) => s.frame === frame)!;
            const hash = createHash("sha256")
              .update(PNG.sync.read(png).data)
              .digest("hex");
            if (hash !== sample.metrics.rgbaSha256) return;
            unchangedFrames.push(frame);
            warnings.push({
              code: "caption_unchanged",
              track: probe.track,
              frame,
              shot: sample.shot,
            });
            thumbnails.mark(frame);
          },
          () => {},
        );
        captionChecks.push({
          track: probe.track,
          frames: probe.frames,
          unchangedFrames,
        });
      }
    }
    const summary = {
      schemaVersion: 1 as const,
      frames,
      suggestedFrames: suggestFrames(candidates, warnings),
      chromium: preview.chromium,
      baseSha256,
      inputsSha256,
      sampling,
      ...(movement && { motion: movement }),
      ...(audio && { audio }),
      ...(coverage && { composites: coverage[0]! }),
      ...(captions.length > 0 && { captions }),
      ...(options.verifyCaptions && { captionChecks }),
      warnings,
      ...(reverseFrames && {
        seek: {
          frames: reverseFrames,
          matched: !warnings.some((w) => w.code === "seek_mismatch"),
        },
      }),
    };
    await writeFile(sheet, thumbnails.png(), { flag: "wx" });
    await writeFile(
      report,
      JSON.stringify(
        {
          ...summary,
          ...model,
          thresholds,
          samples,
          textLayers,
          sheet: basename(sheet),
          viewer: "quality.html",
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    const view = await writeInspection(run, report, {
      kind: "quality",
      fps: model.fps,
      width: model.width,
      height: model.height,
      durationFrames: model.durationFrames,
      subject: model.selected?.id ?? samples[0]!.shot,
      gaps: sampling.gaps,
      suggestedFrames: summary.suggestedFrames,
      samples: samples.map(({ frame, shot, image }) => ({
        frame,
        shot,
        image,
      })),
      warnings: warnings.map((w) => ({
        frame: w.frame,
        shot: w.shot,
        code: w.code,
        ...("layer" in w && { layer: w.layer }),
        ...(w.code === "caption_unchanged" && { track: w.track }),
        ...(w.code === "text_overlap" && {
          overlap: {
            otherLayer: w.otherLayer,
            first: w.example,
            second: w.other,
          },
        }),
        ...("endFrame" in w &&
          w.endFrame !== undefined && { endFrame: w.endFrame }),
      })),
      ...(movement && {
        motion: { pairs: movement.pairs, peaks: movement.peaks },
      }),
      ...(audio && { audio }),
    });
    return { ...summary, report, sheet, page: preview.page, ...view };
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
