import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { Fps } from "../../core/src/clock.js";
import {
  claimAttempt,
  currentAttempt,
  publish,
  read,
  requestCancellation,
  write,
  type Attempt,
  type Phase,
} from "./attempts.js";
import { assertOutputOutsideProject } from "./files.js";
import { frameSequence } from "./frame-sequence.js";
import { launchWorker } from "./job-client.js";
import { jobStatus, readJobProject, validJobId } from "./jobs.js";
import {
  changeImage,
  frameDifference,
  type ChangeBounds,
} from "./pixel-difference.js";
import { flattenOnBlack, readReviewFrame } from "./review-png.js";
import { comparisonSheet } from "./thumbnail.js";
import { PNG } from "pngjs";

export interface FrameComparisonOptions {
  /** Original PNG sequence digest. Required only for older jobs without one. */
  readonly beforeSha256?: string;
  readonly afterSha256?: string;
  /** Save a local PNG only when the selected area changed. */
  readonly proof?: boolean;
  /** Integer canvas pixels, compared in addition to the full frame. */
  readonly region?: ChangeBounds;
}

interface Definition {
  readonly schemaVersion: 1;
  readonly kind: "compare-frames";
  readonly id: string;
  readonly proof: boolean;
  readonly totalFrames: number;
  readonly width: number;
  readonly height: number;
  readonly fps: Fps;
  readonly beforeSha256: string;
  readonly afterSha256: string;
  readonly region?: ChangeBounds;
}

export interface FrameChanges {
  changedFrames: number;
  changedPixels: number;
  maxChannelDelta: number;
  firstFrame?: number;
  lastFrame?: number;
  /** Earliest frame with the most changed pixels, in canvas coordinates. */
  peak?: { frame: number; changedPixels: number; bounds: ChangeBounds };
  rangeCount: number;
  /** The first eight runs of changed frames. */
  ranges: { startFrame: number; endFrame: number }[];
}
interface Progress extends Attempt {
  completed: number;
  output?: {
    differentFiles: number;
    full: FrameChanges;
    region?: FrameChanges;
    proof?: { frame: number; crop: ChangeBounds; path: string; sha256: string };
  };
}
export interface FrameComparisonStatus extends Definition, Progress {
  readonly directory: string;
  readonly cancelRequested: boolean;
}

function tracker() {
  const changes: FrameChanges = {
    changedFrames: 0,
    changedPixels: 0,
    maxChannelDelta: 0,
    rangeCount: 0,
    ranges: [],
  };
  function add(
    frame: number,
    {
      changedPixels,
      maxChannelDelta,
      bounds,
    }: ReturnType<typeof frameDifference>,
  ) {
    if (!bounds) return;
    changes.changedFrames++;
    changes.changedPixels += changedPixels;
    changes.maxChannelDelta = Math.max(
      changes.maxChannelDelta,
      maxChannelDelta,
    );
    changes.firstFrame ??= frame;
    if (changes.lastFrame !== frame - 1) {
      changes.rangeCount++;
      if (changes.rangeCount <= 8)
        changes.ranges.push({ startFrame: frame, endFrame: frame + 1 });
    } else if (changes.rangeCount <= 8) {
      changes.ranges.at(-1)!.endFrame = frame + 1;
    }
    changes.lastFrame = frame;
    if (!changes.peak || changedPixels > changes.peak.changedPixels)
      changes.peak = { frame, changedPixels, bounds };
  }
  return { changes, add };
}

const sha = (s: unknown): s is string =>
  typeof s === "string" && /^[0-9a-f]{64}$/u.test(s);
function checkRegion(
  region: ChangeBounds | undefined,
  width: number,
  height: number,
) {
  if (region === undefined) return;
  if (
    !region ||
    typeof region !== "object" ||
    Array.isArray(region) ||
    ![region.x, region.y, region.width, region.height].every(
      Number.isSafeInteger,
    ) ||
    region.x < 0 ||
    region.y < 0 ||
    region.width <= 0 ||
    region.height <= 0 ||
    region.x + region.width > width ||
    region.y + region.height > height
  )
    throw new RangeError(
      "Use a complete integer region inside the original frames (x, y, width, height)",
    );
  const { x, y, width: w, height: h } = region;
  return { x, y, width: w, height: h };
}

function source(root: string, pin?: string) {
  if (!lstatSync(root).isDirectory())
    throw new Error("Use an ordinary job directory");
  const job = jobStatus(root);
  if (
    job.phase !== "succeeded" ||
    job.cancelRequested ||
    job.attempt < 1 ||
    job.completed !== job.totalFrames ||
    !job.output
  )
    throw new Error("Compare completed render jobs only");
  const decision = join(
    root,
    "attempt-" + job.attempt,
    "result",
    "decision.json",
  );
  if (!lstatSync(decision, { throwIfNoEntry: false })?.isFile())
    throw new Error("Missing render result");
  const original = job.output.frameSequence?.sha256;
  const expected = pin === undefined ? original : pin;
  if (!sha(expected))
    throw new Error(
      "Provide the original PNG sequence SHA-256 for jobs without a frame sequence",
    );
  if (original !== undefined && original !== expected)
    throw new Error(
      "Frame sequence SHA-256 does not match the selected render job",
    );
  if (!lstatSync(join(root, "snapshot.json")).isFile())
    throw new Error("Expected an ordinary job snapshot");
  const { project } = readJobProject(root, job);
  const pixels = project.width * project.height;
  if (pixels > 12_000_000 || !Number.isSafeInteger(pixels * job.totalFrames))
    throw new RangeError(
      "Compare up to 12 megapixels per frame with a safe total pixel count",
    );
  // Never follow a path embedded in a job. The saved absolute output path may
  // also refer to an old location after moving a completed job.
  const folder = join(root, "attempt-" + job.attempt, "frames");
  if (!lstatSync(folder).isDirectory())
    throw new Error("Expected an ordinary frames directory");
  const sequence = frameSequence(project);
  return { expected, project, folder, sequence };
}

function inputs(
  before: string,
  after: string,
  options: FrameComparisonOptions,
) {
  const a = source(before, options.beforeSha256),
    b = source(after, options.afterSha256);
  const { width, height, durationFrames: totalFrames, fps } = a.project;
  const other = b.project;
  if (
    width !== other.width ||
    height !== other.height ||
    totalFrames !== other.durationFrames ||
    BigInt(fps.numerator) * BigInt(other.fps.denominator) !==
      BigInt(fps.denominator) * BigInt(other.fps.numerator)
  )
    throw new RangeError(
      "Match dimensions, frame count and frame rate before comparing renders",
    );
  const region = checkRegion(options.region, width, height);
  const proof = options.proof === undefined ? false : options.proof;
  if (typeof proof !== "boolean")
    throw new TypeError("Expected a boolean proof option");
  const spec = {
    totalFrames,
    width,
    height,
    fps,
    proof,
    beforeSha256: a.expected,
    afterSha256: b.expected,
    ...(region && { region }),
  };
  return { a, b, spec };
}

const file = "frame-comparison.json";
const initial = (attempt: number, phase: Phase): Progress => ({
  attempt,
  phase,
  pid: attempt ? process.pid : 0,
  completed: 0,
});
export function isFrameComparison(directory: string) {
  return (
    lstatSync(join(directory, file), { throwIfNoEntry: false })?.isFile() ??
    false
  );
}
export function frameComparisonStatus(
  directory: string,
): FrameComparisonStatus {
  directory = resolve(directory);
  const def = read(join(directory, file)) as Definition;
  if (
    !def ||
    def.schemaVersion !== 1 ||
    def.kind !== "compare-frames" ||
    typeof def.proof !== "boolean" ||
    !validJobId(def.id) ||
    !sha(def.beforeSha256) ||
    !sha(def.afterSha256) ||
    ![
      def.width,
      def.height,
      def.totalFrames,
      def.fps?.numerator,
      def.fps?.denominator,
    ].every((v) => Number.isSafeInteger(v) && v > 0)
  )
    throw new Error("Invalid v1 frame comparison");
  checkRegion(def.region, def.width, def.height);
  const progress = currentAttempt(directory, initial);
  if (progress.output?.proof) {
    // Reconstruct from the actual job location, including after relocation.
    progress.output.proof.path = join(
      directory,
      "attempt-" + progress.attempt,
      "result",
      "peak.png",
    );
  }
  return { ...def, ...progress, directory };
}
export function cancelFrameComparison(directory: string) {
  requestCancellation(frameComparisonStatus(directory), initial);
  return frameComparisonStatus(directory);
}
export async function waitForFrameComparison(
  directory: string,
  signal?: AbortSignal,
) {
  for (;;) {
    signal?.throwIfAborted();
    const status = frameComparisonStatus(directory);
    if (status.phase !== "queued" && status.phase !== "rendering")
      return status;
    await setTimeout(200, undefined, { signal });
  }
}
export async function startFrameComparison(
  before: string,
  after: string,
  output: string,
  options: FrameComparisonOptions = {},
) {
  const roots = [resolve(before), resolve(after)] as const;
  const parent = resolve(output);
  for (const root of roots) assertOutputOutsideProject(root, parent);
  const { spec } = inputs(...roots, options);
  const def: Definition = {
    schemaVersion: 1,
    kind: "compare-frames",
    id: randomUUID(),
    ...spec,
  };
  mkdirSync(parent, { recursive: true });
  const name = "comparison-" + def.id;
  if (!publish(parent, name, (temp) => write(join(temp, file), def)))
    throw new Error("Comparison ID already exists");
  return launchWorker<FrameComparisonStatus>(join(parent, name), {
    compare: roots,
  });
}

type Source = ReturnType<typeof source>;
function checkCount(input: Source) {
  if (readdirSync(input.folder).length !== input.project.durationFrames)
    throw new Error("Expected exactly one PNG per frame");
}
function readComparedFrame(input: Source, frame: number) {
  return readReviewFrame(
    input.folder,
    frame,
    input.project.width,
    input.project.height,
    (message) => {
      throw new Error("Frame " + frame + ": " + message);
    },
  );
}
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
async function proofSheet(
  a: Source,
  b: Source,
  peak: NonNullable<FrameChanges["peak"]>,
  pins: readonly [string, string],
  region?: ChangeBounds,
) {
  const { frame, bounds } = peak;
  const area = region ?? {
    x: 0,
    y: 0,
    width: a.project.width,
    height: a.project.height,
  };
  const pad = Math.max(
    12,
    Math.round(Math.max(bounds.width, bounds.height) * 0.25),
  );
  const x = Math.max(area.x, bounds.x - pad),
    y = Math.max(area.y, bounds.y - pad);
  const width =
    Math.min(area.x + area.width, bounds.x + bounds.width + pad) - x;
  const height =
    Math.min(area.y + area.height, bounds.y + bounds.height + pad) - y;
  async function crop(source: Source, expected: string) {
    const { bytes, image } = await readComparedFrame(source, frame);
    if (digest(bytes) !== expected)
      throw new Error("Peak frame changed during comparison");
    const out = new PNG({ width, height });
    PNG.bitblt(image, out, x, y, width, height, 0, 0);
    return out;
  }
  const left = await crop(a, pins[0]),
    right = await crop(b, pins[1]);
  const delta = changeImage(left, right);
  const view = comparisonSheet(width, height, [frame]);
  view.add(
    frame,
    flattenOnBlack(left),
    flattenOnBlack(right),
    delta.image,
    false,
    delta.metrics.bounds,
  );
  return { frame, crop: { x, y, width, height }, bytes: view.png() };
}
export async function executeFrameComparison(
  directory: string,
  before: string,
  after: string,
  onClaim: (status: FrameComparisonStatus) => void,
) {
  const status = frameComparisonStatus(directory);
  if (status.phase !== "queued")
    throw new Error("Frame comparison already claimed");
  const { progress, run } = claimAttempt(status, "rendering", initial);
  const decision = join(run, "result", "decision.json");
  const save = () =>
    appendFileSync(
      join(run, "progress.jsonl"),
      JSON.stringify(progress) + "\n",
    );
  try {
    onClaim(frameComparisonStatus(directory));
    const { a, b, spec } = inputs(before, after, status);
    if (
      status.width !== spec.width ||
      status.height !== spec.height ||
      status.totalFrames !== spec.totalFrames ||
      status.fps.numerator !== spec.fps.numerator ||
      status.fps.denominator !== spec.fps.denominator
    )
      throw new Error("Source timing or dimensions changed");
    checkCount(a);
    checkCount(b);
    const full = tracker(),
      region = spec.region ? tracker() : undefined;
    const target = region ?? full;
    let pins: readonly [string, string] | undefined;
    let differentFiles = 0;
    for (let frame = 0; frame < spec.totalFrames; frame++) {
      if (existsSync(decision)) return;
      const left = await readComparedFrame(a, frame),
        right = await readComparedFrame(b, frame);
      a.sequence.add(frame, left.bytes);
      b.sequence.add(frame, right.bytes);
      if (!left.bytes.equals(right.bytes)) {
        differentFiles++;
        const delta = frameDifference(left.image, right.image);
        full.add(frame, delta);
        if (region && delta.changedPixels)
          region.add(
            frame,
            frameDifference(left.image, right.image, spec.region),
          );
        if (spec.proof && target.changes.peak?.frame === frame)
          pins = [digest(left.bytes), digest(right.bytes)];
      }
      progress.completed++;
      save();
    }
    for (const input of [a, b]) {
      checkCount(input);
      if (input.sequence.finish().sha256 !== input.expected)
        throw new Error("Rendered PNG sequence SHA-256 mismatch");
    }
    if (existsSync(decision)) return;
    const peak = target.changes.peak;
    const sheet =
      pins && peak
        ? await proofSheet(a, b, peak, pins, spec.region)
        : undefined;
    const output = {
      differentFiles,
      full: full.changes,
      ...(region && { region: region.changes }),
      ...(sheet && {
        proof: {
          frame: sheet.frame,
          crop: sheet.crop,
          path: "peak.png",
          sha256: digest(sheet.bytes),
        },
      }),
    };
    publish(run, "result", (temp) => {
      if (sheet)
        writeFileSync(join(temp, "peak.png"), sheet.bytes, { flag: "wx" });
      write(join(temp, "decision.json"), {
        ...progress,
        phase: "succeeded",
        output,
      });
    });
  } catch (error) {
    publish(run, "result", (temp) =>
      write(join(temp, "decision.json"), {
        ...progress,
        phase: "failed",
        diagnostic: String(error).slice(0, 850),
      }),
    );
  } finally {
    if ("cancel" in (read(decision) as object)) {
      progress.phase = "cancelled";
      save();
    }
  }
}
