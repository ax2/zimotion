import { compositeReviewFrames } from "./composite-review.js";
import { captionCoverage, captionReviewFrames } from "./caption-review.js";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject } from "./files.js";
import { activeOutput, openProgram } from "./project.js";
import type { ProgramOptions } from "../../core/src/outputs.js";
import type { ProjectSnapshot } from "./project.js";
import { previewSnapshot } from "./preview.js";
import type { BrowserOptions } from "./preview.js";

export function reviewLayout({ project }: ProjectSnapshot) {
  const { width, height, fps, durationFrames } = project;
  const selected = activeOutput(project);
  const shots = project.schemaVersion === 1 ? project.scenes : project.shots;
  return {
    ...(selected && { selected }),
    width,
    height,
    fps: { numerator: fps.numerator, denominator: fps.denominator },
    durationFrames,
    shots: shots.map(({ id, startFrame, endFrame }) => ({
      id,
      startFrame,
      endFrame,
    })),
  };
}

export function reviewFrames(
  shots: ReturnType<typeof reviewLayout>["shots"],
  extraFrames: readonly number[],
  selected?: ReturnType<typeof activeOutput>,
) {
  const defaults =
    selected?.kind === "image"
      ? [selected.frame]
      : shots.flatMap(({ startFrame, endFrame }) => [
          startFrame,
          startFrame + Math.floor((endFrame - startFrame) / 2),
          endFrame - 1,
        ]);
  const frames = [...new Set([...defaults, ...extraFrames])].sort(
    (a, b) => a - b,
  );
  if (frames.length > 48)
    throw new AuthoringError(
      "REVIEW_LIMIT",
      "frames",
      "Review exceeds 48 unique frames",
      "Reduce additional frames or review a shorter project.",
    );

  return frames;
}
export async function reviewProject(
  directory: string,
  revision: string,
  output: string,
  shot: string,
  extraFrames: readonly number[] = [],
  browser: BrowserOptions = {},
  options: ProgramOptions = {},
) {
  const original = openProgram(directory, options);
  const revised = openProgram(revision, options);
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
  const defaults = captionReviewFrames(
    reviewFrames(model.shots, extraFrames, model.selected),
    model.selected?.kind === "image",
    original.project,
    revised.project,
  );
  const { frames, coverage } = compositeReviewFrames(
    defaults,
    model.selected?.kind === "image",
    original.project,
    revised.project,
  );
  const captions = {
    before: captionCoverage(original.project, frames),
    after: captionCoverage(revised.project, frames),
  };
  for (const source of [directory, revision])
    assertOutputOutsideProject(source, output);
  const parent = resolve(output);
  await mkdir(parent, { recursive: true });
  const run = await mkdtemp(join(parent, "review-"));
  try {
    async function capture(snapshot: ProjectSnapshot, source: string) {
      const images = new Map<number, { image: string; sha256: string }>();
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
      samples.push({
        frame,
        shot: owner.id,
        changed: a.sha256 !== b.sha256,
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
    const summary = {
      schemaVersion: 1 as const,
      shot,
      verdict,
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
      JSON.stringify({ ...summary, ...model, samples }, null, 2) + "\n",
    );
    return { ...summary, report, before: before.page, after: after.page };
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
