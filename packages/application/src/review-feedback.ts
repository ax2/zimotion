import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import type { ProgramInputs } from "../../core/src/clock.js";
import { AuthoringError } from "./diagnostics.js";
import type { authoredProject } from "./revision.js";
import { selectSnapshot } from "./project.js";
import { reviewLayout, reviewInputsSha256 } from "./review-sampling.js";
import {
  parseReviewNotes,
  ReviewNoteError,
  type ReviewNotes,
} from "./review-notes.js";

export interface FeedbackFiles {
  readonly notes?: string | ReviewNotes;
  readonly report?: string;
  /** Local values used only to verify the reviewed output. */
  readonly inputs?: ProgramInputs;
}

function invalid(message: string): never {
  throw new AuthoringError(
    "REVIEW_FEEDBACK",
    "notes",
    message,
    "Use --notes with its original --report and the reviewed project. Replay any non-default inputs with --data.",
  );
}
function fields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function jsonFile(path: string, limit: number) {
  if (typeof path !== "string" || !path || !(await lstat(path)).isFile())
    invalid("Expected an ordinary local JSON file");
  const file = await open(path, "r");
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size < 1 || stats.size > limit)
      invalid("Review JSON file is empty or too large");
    const bytes = Buffer.alloc(stats.size + 1);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        read,
        bytes.length - read,
        read,
      );
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== stats.size)
      invalid("Review JSON changed while it was being read");
    const body = bytes.subarray(0, read);
    const data: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body),
    );
    return { data, sha256: createHash("sha256").update(body).digest("hex") };
  } finally {
    await file.close();
  }
}

export function reviewBinding(
  base: Awaited<ReturnType<typeof authoredProject>>,
  inputs: ProgramInputs | undefined,
  report: unknown,
  reportSha256: string,
) {
  if (
    !fields(report) ||
    report.schemaVersion !== 1 ||
    !Array.isArray(report.frames) ||
    !Array.isArray(report.samples) ||
    report.samples.length < 1 ||
    report.samples.length > 48 ||
    report.frames.length !== report.samples.length ||
    !fields(report.fps)
  )
    invalid("Expected a ZiMotion quality.json or review.json report");
  const comparison = Object.hasOwn(report, "revisionSha256");
  if (
    (comparison ? report.revisionSha256 : report.baseSha256) !== base.baseSha256
  )
    invalid("The reviewed source does not match this project");
  const selected = report.selected;
  if (
    selected !== undefined &&
    (!fields(selected) || typeof selected.id !== "string")
  )
    invalid("Unknown output on the review report");
  const snapshot = selectSnapshot(base.snapshot, {
    ...(fields(selected) && { variant: selected.id as string }),
    ...(inputs !== undefined && { inputs }),
  });
  const model = reviewLayout(snapshot);
  if (
    (comparison ? report.revisionInputsSha256 : report.inputsSha256) !==
    reviewInputsSha256(snapshot)
  )
    invalid("The reviewed inputs differ from the supplied input values");
  if (
    report.width !== model.width ||
    report.height !== model.height ||
    report.durationFrames !== model.durationFrames ||
    report.fps.numerator !== model.fps.numerator ||
    report.fps.denominator !== model.fps.denominator ||
    (fields(selected) &&
      (model.selected?.id !== selected.id ||
        model.selected?.kind !== selected.kind ||
        model.selected?.frame !== selected.frame))
  )
    invalid("The selected output, dimensions or timing do not match");
  const frames: unknown[] = report.frames;
  const samples = Array.from(report.samples, (sample: unknown, i) => {
    if (
      !fields(sample) ||
      typeof sample.frame !== "number" ||
      !Number.isSafeInteger(sample.frame) ||
      frames[i] !== sample.frame ||
      typeof sample.shot !== "string" ||
      (i > 0 && sample.frame <= (frames[i - 1] as number))
    )
      invalid("Expected ordered samples with global frame numbers");
    const { frame, shot } = sample;
    if (
      !model.shots.some(
        (s) => s.id === shot && s.startFrame <= frame && frame < s.endFrame,
      )
    )
      invalid("The report references a frame outside its shot");
    return { frame, shot };
  });
  const list: unknown = comparison ? [] : report.warnings;
  if (!Array.isArray(list)) invalid("The report lacks a warning list");
  const warnings = Array.from(list, (item: unknown) => {
    if (
      !fields(item) ||
      typeof item.frame !== "number" ||
      typeof item.shot !== "string" ||
      typeof item.code !== "string" ||
      !/^[a-z_]{1,64}$/u.test(item.code)
    )
      invalid("Invalid review warning");
    return { frame: item.frame, shot: item.shot, code: item.code };
  });
  return {
    reportSha256,
    width: model.width,
    height: model.height,
    ...(model.selected && { variant: model.selected.id }),
    samples,
    warnings,
  };
}

export function readReviewReport(path: string) {
  return jsonFile(path, 16 * 1024 * 1024);
}

function validateReview(
  base: Awaited<ReturnType<typeof authoredProject>>,
  inputs: ProgramInputs | undefined,
  report: unknown,
  reportSha256: string,
  notes: unknown,
) {
  const binding = reviewBinding(base, inputs, report, reportSha256);
  const { entries } = parseReviewNotes(notes, binding);
  // Hand over only the reviewer's selected observations, never the report
  // content, local paths, hashes, unselected assets, or replay input values.
  return {
    width: binding.width,
    height: binding.height,
    ...(binding.variant && { variant: binding.variant }),
    entries: entries.map(({ warning, ...note }) => ({
      ...note,
      ...(warning !== undefined && { issue: binding.warnings[warning]!.code }),
    })),
  };
}

export async function reviewFeedback(
  base: Awaited<ReturnType<typeof authoredProject>>,
  brief: FeedbackFiles,
) {
  if (
    brief.notes === undefined &&
    brief.report === undefined &&
    brief.inputs === undefined
  )
    return;
  if (brief.notes === undefined || brief.report === undefined)
    invalid("Notes and their source report must be provided together");
  try {
    const notes =
      typeof brief.notes === "string"
        ? (await jsonFile(brief.notes, 512 * 1024)).data
        : brief.notes;
    const report = await readReviewReport(brief.report);
    return validateReview(
      base,
      brief.inputs,
      report.data,
      report.sha256,
      notes,
    );
  } catch (error) {
    if (error instanceof AuthoringError) throw error;
    if (error instanceof ReviewNoteError) invalid(error.message);
    invalid("Could not read valid review notes and the associated report");
  }
}
