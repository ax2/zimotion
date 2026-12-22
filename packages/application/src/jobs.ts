import {
  publish,
  read,
  write,
  currentAttempt,
  claimAttempt,
  requestCancellation,
  type Phase,
  type Attempt,
} from "./attempts.js";
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseProject } from "../../core/src/project.js";
import {
  videoEncoding,
  type VideoEncoding,
} from "../../browser/src/video-encoding.js";
import { prepareResources, restoreResources } from "./snapshot-resources.js";
import { assertOutputOutsideProject, fileDigest } from "./files.js";
import { activeOutput, openProgram } from "./project.js";
import { frameSequence, type FrameSequence } from "./frame-sequence.js";
import type { ProgramOptions } from "../../core/src/outputs.js";
import type { ProjectSnapshot } from "./project.js";
import { checkWorkers, renderSnapshot } from "./render.js";
import type { FrameCheckpoints } from "./render.js";

export type RenderJobOptions = ProgramOptions & VideoEncoding;

interface Definition extends VideoEncoding {
  schemaVersion: 1;
  id: string;
  snapshotSha256: string;
  totalFrames: number;
  workers: number;
  framesOnly: boolean;
}
interface Progress extends Attempt {
  completed: number;
  restored: number;
  retries: number;
  output?: {
    frames: string;
    chromium: string;
    /** PNG sequence identity and exact holds. Older jobs may omit this. */
    frameSequence?: FrameSequence;
    video?: string;
    videoSha256?: string;
    proofSha256?: string;
    stream?: NonNullable<Awaited<ReturnType<typeof renderSnapshot>>["stream"]>;
  };
}
export interface JobStatus extends Definition, Progress {
  directory: string;
  cancelRequested: boolean;
}

const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
export function createJob(
  projectDir: string,
  outputDir: string,
  workers = 1,
  framesOnly = false,
  { crf, ...options }: RenderJobOptions = {},
) {
  checkWorkers(workers);
  videoEncoding(crf, !framesOnly);
  assertOutputOutsideProject(projectDir, outputDir);
  return createSnapshotJob(
    openProgram(projectDir, options),
    outputDir,
    workers,
    framesOnly,
    crf,
  );
}

function encodeSnapshot({ project, resources }: ProjectSnapshot, crf?: number) {
  const store = prepareResources(resources);
  return { store, snapshot: JSON.stringify({ project, ...store.index, crf }) };
}

export function jobSnapshotSha256(source: ProjectSnapshot, crf?: number) {
  return digest(encodeSnapshot(source, crf).snapshot);
}

export function createSnapshotJob(
  source: ProjectSnapshot,
  outputDir: string,
  workers: number,
  framesOnly = false,
  crf?: number,
) {
  checkWorkers(workers);
  const encoding = videoEncoding(crf, !framesOnly);
  const { project } = source;
  if (activeOutput(project)?.kind === "image")
    throw new RangeError("Use snapshot or produce for an image output");
  const { store, snapshot } = encodeSnapshot(source, crf);
  const definition: Definition = {
    schemaVersion: 1,
    id: randomUUID(),
    snapshotSha256: digest(snapshot),
    workers,
    framesOnly,
    ...encoding,
    totalFrames: project.durationFrames,
  };
  const parent = resolve(outputDir);
  mkdirSync(parent, { recursive: true });
  const name = "job-" + definition.id;
  if (
    !publish(parent, name, (temp) => {
      store.write?.(temp);
      writeFileSync(join(temp, "snapshot.json"), snapshot, { flag: "wx" });
      write(join(temp, "job.json"), definition);
    })
  )
    throw new Error("Job ID already exists");
  return join(parent, name);
}

// A comparison needs the original canvas and clock, but must never load
// resources or execute a scene from either job.
export function readJobProject(
  directory: string,
  definition: Pick<Definition, "snapshotSha256" | "crf" | "totalFrames">,
) {
  const bytes = readFileSync(join(directory, "snapshot.json"));
  if (digest(bytes) !== definition.snapshotSha256)
    throw new Error("Job snapshot SHA-256 mismatch");
  const input: unknown = JSON.parse(bytes.toString("utf8"));
  if (
    !input ||
    typeof input !== "object" ||
    !("project" in input) ||
    !("resources" in input)
  )
    throw new Error("Invalid job snapshot");
  const project = parseProject(input.project);
  if (
    ("crf" in input ? input.crf : undefined) !== definition.crf ||
    project.durationFrames !== definition.totalFrames ||
    !Array.isArray(input.resources)
  )
    throw new Error("Invalid job snapshot");
  const entries: readonly unknown[] = input.resources;
  return {
    project,
    entries,
    storage: "storage" in input ? input.storage : undefined,
  };
}

function loadSnapshot(
  directory: string,
  definition: Definition,
): ProjectSnapshot {
  const { project, entries, storage } = readJobProject(directory, definition);
  const resources = restoreResources(directory, storage, entries);
  return { project, resources };
}

function initial(attempt: number, phase: Phase): Progress {
  return {
    attempt,
    phase,
    pid: attempt ? process.pid : 0,
    completed: 0,
    restored: 0,
    retries: 0,
  };
}

export function validJobId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      id,
    )
  );
}

export function jobStatus(directory: string): JobStatus {
  directory = resolve(directory);
  const def = read(join(directory, "job.json")) as Definition;
  if (
    def.schemaVersion !== 1 ||
    !validJobId(def.id) ||
    !/^[a-f0-9]{64}$/u.test(def.snapshotSha256) ||
    !Number.isSafeInteger(def.totalFrames) ||
    def.totalFrames < 1 ||
    typeof def.framesOnly !== "boolean"
  )
    throw new Error("Invalid v1 render job");
  checkWorkers(def.workers);
  videoEncoding(def.crf, !def.framesOnly);
  return { ...def, ...currentAttempt(directory, initial), directory };
}

export function cancelJob(directory: string) {
  requestCancellation(jobStatus(directory), initial);
  return jobStatus(directory);
}

interface ExecutionOptions {
  browser: { readonly executablePath?: string };
  ffmpeg?: string;
  checkpoints: (
    snapshot: ProjectSnapshot,
    chromium: string,
    root: string,
  ) => Promise<FrameCheckpoints>;
  onClaim?: (status: JobStatus) => void;
}

export async function executeJob(directory: string, options: ExecutionOptions) {
  const status = jobStatus(directory);
  if (!["queued", "interrupted", "failed", "cancelled"].includes(status.phase))
    throw new Error("Cannot run job in phase " + status.phase);
  const { progress, run } = claimAttempt(status, "rendering", initial);
  const controller = new AbortController();
  const decision = join(run, "result", "decision.json");
  const checkCancel = () => {
    // Only a cancellation can publish a result while this executor is rendering.
    if (existsSync(decision)) controller.abort();
  };
  const save = () =>
    appendFileSync(
      join(run, "progress.jsonl"),
      JSON.stringify(progress) + "\n",
    );
  const timer = setInterval(checkCancel, 100);
  const candidate = join(run, ".candidate.mp4");
  try {
    options.onClaim?.(jobStatus(directory));
    const snapshot = loadSnapshot(directory, status);
    const sequence = frameSequence(snapshot.project);
    const frames = join(run, "frames");
    const result = await renderSnapshot(snapshot, {
      browser: options.browser,
      workers: status.workers,
      ...videoEncoding(status.crf, !status.framesOnly),
      frames,
      ...(status.framesOnly ? {} : { video: candidate }),
      ...(options.ffmpeg && { ffmpeg: options.ffmpeg }),
      signal: controller.signal,
      checkpoints: (chromium) =>
        options.checkpoints(
          snapshot,
          chromium,
          join(status.directory, "checkpoints"),
        ),
      onFrame: (hit, frame, png) => {
        sequence.add(frame, png);
        progress.completed++;
        if (hit) progress.restored++;
        save();
        checkCancel();
      },
      onRetry: () => {
        progress.retries++;
        save();
      },
      onEncoding: () => {
        progress.phase = "encoding";
        save();
        checkCancel();
      },
    });
    const variant = activeOutput(snapshot.project);
    const success: Progress = {
      ...progress,
      phase: "succeeded",
      output: {
        frames,
        chromium: result.chromium,
        frameSequence: sequence.finish(),
        ...(result.stream && {
          video: join(run, "result", "render.mp4"),
          ...(variant && {
            videoSha256: (await fileDigest(candidate)).sha256,
            proofSha256: (
              await fileDigest(
                join(frames, String(variant.frame).padStart(6, "0") + ".png"),
              )
            ).sha256,
          }),
          stream: result.stream,
        }),
      },
    };
    publish(run, "result", (temp) => {
      if (!status.framesOnly) renameSync(candidate, join(temp, "render.mp4"));
      write(join(temp, "decision.json"), success);
    });
  } catch (error) {
    const failed: Progress = {
      ...progress,
      phase: "failed",
      diagnostic: String(error),
    };
    publish(run, "result", (temp) =>
      write(join(temp, "decision.json"), failed),
    );
  } finally {
    clearInterval(timer);
    rmSync(candidate, { force: true });
    if ("cancel" in (read(decision) as object)) {
      progress.phase = "cancelled";
      save();
    }
  }
  return jobStatus(directory);
}
