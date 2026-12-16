import { createHash } from "node:crypto";
import { compositeReviewFrames } from "./composite-review.js";
import { captionReviewFrames } from "./caption-review.js";
import { AuthoringError } from "./diagnostics.js";
import {
  activeOutput,
  selectSnapshot,
  type ProjectSnapshot,
} from "./project.js";
import { authoredProject, type SnapshotOptions } from "./revision.js";
import type { Project } from "../../core/src/project.js";

export interface ReviewSamplingOptions extends SnapshotOptions {
  /** Both bounds select every global frame in the half-open range. */
  readonly start?: number;
  readonly end?: number;
}
const maximum = 48;

export async function reviewedSnapshot(
  directory: string,
  options: ReviewSamplingOptions,
  expected: string | undefined,
  location: "baseSha256" | "revisionSha256" = "baseSha256",
) {
  const { snapshot, baseSha256 } = await authoredProject(
    directory,
    expected,
    location,
  );
  const selected = selectSnapshot(snapshot, options);
  return {
    snapshot: selected,
    baseSha256,
    inputsSha256: reviewInputsSha256(selected),
  };
}
export function reviewInputsSha256(selected: ProjectSnapshot) {
  const values =
    selected.project.schemaVersion === 2 ? (selected.project.inputs ?? {}) : {};
  // Report the effective values' identity, without exposing their text.
  return createHash("sha256")
    .update(
      JSON.stringify(
        Object.keys(values)
          .sort()
          .map((k) => [k, values[k]]),
      ),
    )
    .digest("hex");
}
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
type Layout = ReturnType<typeof reviewLayout>;
type Shot = Layout["shots"][number];

function invalid(message: string): never {
  throw new AuthoringError(
    "REVIEW_RANGE",
    "frames",
    message,
    "Use --start and --end together for 1–48 consecutive frames, or use individual --frame values. Frames start at 0, end is exclusive.",
  );
}
function anchors({ startFrame, endFrame }: Shot) {
  return [
    startFrame,
    startFrame + Math.floor((endFrame - startFrame) / 2),
    endFrame - 1,
  ];
}

/** Distribute seats across the remaining candidates, including both ends. */
export function spread<T>(items: readonly T[], seats: number) {
  if (seats <= 0 || !items.length) return [];
  if (items.length <= seats) return [...items];
  if (seats === 1) return [items[Math.floor(items.length / 2)]!];
  return Array.from(
    { length: seats },
    (_, i) => items[Math.round((i * (items.length - 1)) / (seats - 1))]!,
  );
}
function choose(
  model: Layout,
  manual: readonly number[],
  options: ReviewSamplingOptions,
  target?: string,
) {
  const { start, end } = options;
  if (start !== undefined || end !== undefined) {
    if (
      start === undefined ||
      end === undefined ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end > model.durationFrames ||
      start >= end ||
      end - start > maximum ||
      manual.length
    )
      invalid(
        "Expected one non-empty range inside the project, up to 48 frames and without a frame list",
      );
    return {
      mode: "range" as const,
      startFrame: start,
      endFrame: end,
      defaults: Array.from({ length: end - start }, (_, i) => start + i),
    };
  }
  const selected = new Set<number>();
  if (model.selected?.kind === "image") selected.add(model.selected.frame);
  for (const f of manual) {
    if (!Number.isSafeInteger(f) || f < 0 || f >= model.durationFrames)
      invalid("Frame outside the project: " + f);
    selected.add(f);
    if (selected.size > maximum)
      throw new AuthoringError(
        "REVIEW_LIMIT",
        "frames",
        "Review exceeds 48 unique frames",
        "Reduce explicit frames or run separate ranges.",
      );
  }
  const sorted = () => [...selected].sort((a, b) => a - b);
  if (model.selected?.kind === "image")
    return { mode: "image" as const, defaults: sorted() };
  const add = (n: number) => {
    if (n >= 0 && n < model.durationFrames && selected.size < maximum)
      selected.add(n);
  };
  // Add priority samples only when the old set of anchors cannot fit.
  const original = new Set(selected);
  for (const shot of model.shots) {
    for (const n of anchors(shot)) original.add(n);
    if (original.size > maximum) break;
  }
  if (original.size <= maximum)
    return {
      mode: "timeline" as const,
      defaults: [...original].sort((a, b) => a - b),
    };
  const focus = target
    ? model.shots.find((shot) => shot.id === target)
    : undefined;
  if (focus) {
    const [left, mid, right] = anchors(focus);
    add(mid!);
    add(left!);
    add(right!);
    add(focus.startFrame - 1);
    add(focus.endFrame);
  }
  add(0);
  add(model.durationFrames - 1);
  const reserved = sorted();
  let cursor = 0;
  const missing = model.shots.filter(({ startFrame, endFrame }) => {
    while (cursor < reserved.length && reserved[cursor]! < startFrame) cursor++;
    return cursor === reserved.length || reserved[cursor]! >= endFrame;
  });
  for (const shot of spread(missing, maximum - selected.size))
    add(anchors(shot)[1]!);
  if (selected.size < maximum) {
    const remaining = new Set(
      model.shots.flatMap(anchors).filter((n) => !selected.has(n)),
    );
    for (const n of spread([...remaining], maximum - selected.size)) add(n);
  }
  return { mode: "timeline" as const, defaults: sorted() };
}
function addNeighbors(model: Layout, anchors: number[]) {
  const all = new Set(anchors);
  const groups = anchors.flatMap((frame) => {
    const shot = model.shots.find(
      (s) => s.startFrame <= frame && frame < s.endFrame,
    )!;
    const around = [frame - 1, frame + 1].filter(
      (f) => f >= shot.startFrame && f < shot.endFrame && !all.has(f),
    );
    return around.length ? [around] : [];
  });
  // Prefer groups spaced across the timeline. Never evict an existing sample.
  const fill = (group: number[]) => {
    for (const f of group) if (all.size < maximum) all.add(f);
  };
  spread(groups, Math.floor((maximum - all.size) / 2)).forEach(fill);
  groups.forEach(fill);
  return [...all].sort((a, b) => a - b);
}
export function reviewPlan(
  model: Layout,
  manual: readonly number[],
  options: ReviewSamplingOptions & { readonly motion?: boolean },
  projects: readonly Project[],
  target?: string,
) {
  const chosen = choose(model, manual, options, target);
  const fixed = chosen.mode !== "timeline";
  const defaults = captionReviewFrames(chosen.defaults, fixed, ...projects);
  const initial = compositeReviewFrames(defaults, fixed, ...projects);
  const { frames, coverage } =
    options.motion && !fixed && initial.frames.length < maximum
      ? compositeReviewFrames(
          addNeighbors(model, initial.frames),
          true,
          ...projects,
        )
      : initial;
  let firstUnseenShot: Shot | undefined;
  let sampledShots = 0,
    cursor = 0;
  for (const shot of model.shots) {
    while (cursor < frames.length && frames[cursor]! < shot.startFrame)
      cursor++;
    if (cursor < frames.length && frames[cursor]! < shot.endFrame)
      sampledShots++;
    else firstUnseenShot ??= shot;
  }
  const gaps: { startFrame: number; endFrame: number }[] = [];
  let next = 0,
    adjacentPairs = 0;
  for (const f of frames) {
    if (next < f) gaps.push({ startFrame: next, endFrame: f });
    if (f > 0 && next === f) adjacentPairs++;
    next = f + 1;
  }
  if (next < model.durationFrames)
    gaps.push({ startFrame: next, endFrame: model.durationFrames });
  return {
    frames,
    coverage,
    sampling: {
      mode: chosen.mode,
      ...(chosen.mode === "range" && {
        startFrame: chosen.startFrame,
        endFrame: chosen.endFrame,
      }),
      sampledFrames: frames.length,
      durationFrames: model.durationFrames,
      complete: fixed || gaps.length === 0,
      fullTimeline: gaps.length === 0,
      adjacentPairs,
      shots: model.shots.length,
      sampledShots,
      ...(firstUnseenShot && { firstUnseenShot }),
      gaps,
    },
  };
}
