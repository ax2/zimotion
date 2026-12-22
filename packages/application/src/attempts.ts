import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
export type Phase =
  | "queued"
  | "rendering"
  | "encoding"
  | "cancelled"
  | "interrupted"
  | "succeeded"
  | "failed";

export interface Attempt {
  phase: Phase;
  attempt: number;
  pid: number;
  diagnostic?: string;
}
type Status = Attempt & { directory: string };
type Initial<T extends Attempt> = (attempt: number, phase: Phase) => T;

function requireFile(path: string) {
  if (!lstatSync(path).isFile()) throw new Error("Invalid job file");
}
export const read = (path: string): unknown => {
  requireFile(path);
  return JSON.parse(readFileSync(path, "utf8"));
};
export const write = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value) + "\n", { flag: "wx" });

// A nonempty destination directory cannot be replaced. Only one competing
// claimant can publish, and readers always see all of the new directory.
export function publish(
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

// Progress records contain only a phase and bounded numeric counters. Read
// the last complete record even if the executor stopped during an append.
function lastProgress<T extends Attempt>(run: string): T {
  const path = join(run, "progress.jsonl");
  requireFile(path);
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const tail = Buffer.alloc(Math.min(4096, size));
    const length = readSync(fd, tail, 0, tail.length, size - tail.length);
    const end = tail.lastIndexOf(10, length - 1);
    if (end <= 0) throw new Error("Missing complete progress record");
    const start = tail.lastIndexOf(10, end - 1) + 1;
    return JSON.parse(tail.toString("utf8", start, end)) as T;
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

export function currentAttempt<T extends Attempt>(
  directory: string,
  initial: Initial<T>,
) {
  let attempt = 0;
  for (const name of readdirSync(directory)) {
    if (/^attempt-[1-9]\d*$/u.test(name)) {
      const n = Number(name.slice(8));
      if (!Number.isSafeInteger(n)) throw new Error("Invalid job attempt");
      attempt = Math.max(attempt, n);
    }
  }
  const run = join(directory, "attempt-" + attempt);
  if (attempt && !lstatSync(run).isDirectory())
    throw new Error("Invalid attempt directory");
  let progress = attempt ? lastProgress<T>(run) : initial(0, "queued");
  if (progress.attempt !== attempt) throw new Error("Attempt number mismatch");
  let cancelRequested = false;
  if (attempt) {
    // Observe process exit before reading its final publication.
    const exited =
      (progress.phase === "rendering" || progress.phase === "encoding") &&
      !alive(progress.pid);
    const result = join(run, "result");
    const info = lstatSync(result, { throwIfNoEntry: false });
    if (info) {
      if (!info.isDirectory()) throw new Error("Invalid job result directory");
      const verdict = join(result, "decision.json");
      const decision = read(verdict) as { cancel: true } | T;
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

  if (progress.attempt !== attempt)
    throw new Error("Invalid job result attempt");
  return { ...progress, cancelRequested };
}
export function claimAttempt<T extends Attempt>(
  status: Status,
  phase: Phase,
  initial: Initial<T>,
) {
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

export function requestCancellation<T extends Attempt>(
  status: Status,
  initial: Initial<T>,
) {
  if (status.phase === "queued") {
    claimAttempt(status, "cancelled", initial);
  } else if (status.phase === "rendering" || status.phase === "encoding") {
    publish(
      join(status.directory, "attempt-" + status.attempt),
      "result",
      (temp) => write(join(temp, "decision.json"), { cancel: true }),
    );
  }
}
