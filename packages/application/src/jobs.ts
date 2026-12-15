import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseProject } from "../../core/src/project.js";
import type { Resource } from "../../browser/src/renderer.js";
import { assertOutputOutsideProject } from "./files.js";
import { activeOutput, openProgram } from "./project.js";
import type { ProgramOptions } from "../../core/src/outputs.js";
import type { ProjectSnapshot } from "./project.js";
import { checkWorkers, renderSnapshot } from "./render.js";
import type { FrameCheckpoints } from "./render.js";

type Phase =
  | "queued"
  | "rendering"
  | "encoding"
  | "cancelled"
  | "interrupted"
  | "succeeded"
  | "failed";
interface Definition {
  schemaVersion: 1;
  id: string;
  snapshotSha256: string;
  totalFrames: number;
  workers: number;
  framesOnly: boolean;
}
interface Progress {
  phase: Phase;
  attempt: number;
  pid: number;
  completed: number;
  restored: number;
  retries: number;
  diagnostic?: string;
  output?: {
    frames: string;
    chromium: string;
    video?: string;
    stream?: NonNullable<Awaited<ReturnType<typeof renderSnapshot>>["stream"]>;
  };
}
export interface JobStatus extends Definition, Progress {
  directory: string;
  cancelRequested: boolean;
}

const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const write = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value) + "\n", { flag: "wx" });

// A nonempty destination directory cannot be replaced. Only one competing
// claimant can publish, and readers always see all of the new directory.
function publish(
  parent: string,
  name: string,
  prepare: (temp: string) => void,
): boolean {
  const temp = mkdtempSync(join(parent, ".pending-"));
  const destination = join(parent, name);
  try {
    prepare(temp);
    try {
      renameSync(temp, destination);
      return true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        code &&
        ["EEXIST", "ENOTEMPTY", "EPERM", "EACCES"].includes(code) &&
        existsSync(destination)
      )
        return false;
      throw error;
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function createJob(
  projectDir: string,
  outputDir: string,
  workers = 1,
  framesOnly = false,
  options: ProgramOptions = {},
) {
  checkWorkers(workers);
  assertOutputOutsideProject(projectDir, outputDir);
  return createSnapshotJob(
    openProgram(projectDir, options),
    outputDir,
    workers,
    framesOnly,
  );
}

export function createSnapshotJob(
  { project, resources }: ProjectSnapshot,
  outputDir: string,
  workers: number,
  framesOnly = false,
) {
  checkWorkers(workers);
  if (activeOutput(project)?.kind === "image")
    throw new RangeError("Use snapshot or produce for an image output");
  const snapshot = JSON.stringify({
    project,
    resources: [...resources].map(([path, { contentType, body }]) => ({
      path,
      contentType,
      data: Buffer.from(body).toString("base64"),
    })),
  });
  const definition: Definition = {
    schemaVersion: 1,
    id: randomUUID(),
    snapshotSha256: digest(snapshot),
    workers,
    framesOnly,
    totalFrames: project.durationFrames,
  };
  const parent = resolve(outputDir);
  mkdirSync(parent, { recursive: true });
  const name = "job-" + definition.id;
  if (
    !publish(parent, name, (temp) => {
      writeFileSync(join(temp, "snapshot.json"), snapshot, { flag: "wx" });
      write(join(temp, "job.json"), definition);
    })
  )
    throw new Error("Job ID already exists");
  return join(parent, name);
}

function loadSnapshot(
  directory: string,
  definition: Definition,
): ProjectSnapshot {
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
    project.durationFrames !== definition.totalFrames ||
    !Array.isArray(input.resources)
  )
    throw new Error("Invalid job snapshot");
  const resources = new Map<string, Resource>();
  for (const { path, contentType, data } of input.resources) {
    if (
      typeof path !== "string" ||
      typeof contentType !== "string" ||
      typeof data !== "string" ||
      resources.has(path)
    )
      throw new Error("Invalid snapshot resource");
    resources.set(path, { contentType, body: Buffer.from(data, "base64") });
  }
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

// Progress records contain only a phase and bounded numeric counters. Read
// the last complete record even if the executor stopped during an append.
function lastProgress(run: string): Progress {
  const fd = openSync(join(run, "progress.jsonl"), "r");
  try {
    const size = fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(4096, size));
    const length = readSync(fd, tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf(10, length - 1);
    if (end <= 0) throw new Error("Missing complete progress record");
    const start = tail.lastIndexOf(10, end - 1) + 1;
    return JSON.parse(tail.toString("utf8", start, end)) as Progress;
  } finally {
    closeSync(fd);
  }
}

function alive(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0)
    throw new Error("Invalid job executor PID");
  try {
    process.kill(pid, 0);
    if (process.platform === "linux") {
      // Some container init processes keep a terminated orphan as a zombie.
      const stat = readFileSync("/proc/" + pid + "/stat", "utf8");
      return !["Z", "X"].includes(stat.charAt(stat.lastIndexOf(")") + 2));
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    if ((error as NodeJS.ErrnoException).code === "EPERM") return true;
    throw error;
  }
}

export function jobStatus(directory: string): JobStatus {
  directory = resolve(directory);
  const def = read(join(directory, "job.json")) as Definition;
  if (
    def.schemaVersion !== 1 ||
    typeof def.id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      def.id,
    ) ||
    !/^[a-f0-9]{64}$/u.test(def.snapshotSha256) ||
    !Number.isSafeInteger(def.totalFrames) ||
    def.totalFrames < 1 ||
    typeof def.framesOnly !== "boolean"
  )
    throw new Error("Invalid v1 render job");
  checkWorkers(def.workers);
  let attempt = 0;
  for (const name of readdirSync(directory)) {
    if (/^attempt-[1-9]\d*$/u.test(name))
      attempt = Math.max(attempt, Number(name.slice(8)));
  }
  const run = join(directory, "attempt-" + attempt);
  let progress = attempt ? lastProgress(run) : initial(0, "queued");
  let cancelRequested = false;
  if (attempt) {
    // Observe process exit before reading its final publication.
    const exited =
      (progress.phase === "rendering" || progress.phase === "encoding") &&
      !alive(progress.pid);
    const verdict = join(run, "result", "decision.json");
    if (existsSync(verdict)) {
      const decision = read(verdict) as { cancel: true } | Progress;
      if ("cancel" in decision) cancelRequested = true;
      else progress = decision;
    }
    if (
      (progress.phase === "rendering" || progress.phase === "encoding") &&
      exited
    ) {
      progress.phase = cancelRequested ? "cancelled" : "interrupted";
      progress.diagnostic = "Executor stopped before completion";
    }
  }
  return { ...def, ...progress, directory, cancelRequested };
}

function claim(status: JobStatus, phase: Phase) {
  const progress = initial(status.attempt + 1, phase);
  const name = "attempt-" + progress.attempt;
  if (
    !publish(status.directory, name, (temp) =>
      write(join(temp, "progress.jsonl"), progress),
    )
  )
    throw new Error("Another process already claimed this job attempt");
  return { progress, run: join(status.directory, name) };
}

export function cancelJob(directory: string) {
  const status = jobStatus(directory);
  if (status.phase === "queued") {
    claim(status, "cancelled");
  } else if (status.phase === "rendering" || status.phase === "encoding") {
    publish(
      join(status.directory, "attempt-" + status.attempt),
      "result",
      (temp) => write(join(temp, "decision.json"), { cancel: true }),
    );
  }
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
  const { progress, run } = claim(status, "rendering");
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
    const frames = join(run, "frames");
    const result = await renderSnapshot(snapshot, {
      browser: options.browser,
      workers: status.workers,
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
      onFrame: (hit) => {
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
    const success: Progress = {
      ...progress,
      phase: "succeeded",
      output: {
        frames,
        chromium: result.chromium,
        ...(result.stream && {
          video: join(run, "result", "render.mp4"),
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
