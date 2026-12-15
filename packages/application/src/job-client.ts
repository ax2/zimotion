import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { ProgramOptions } from "../../core/src/outputs.js";
import type { ProjectSnapshot } from "./project.js";
import { createJob, createSnapshotJob, jobStatus } from "./jobs.js";
import type { JobStatus } from "./jobs.js";

export async function launchWorker<T>(
  directory: string,
  type: "render" | "batch",
): Promise<T> {
  const worker = fileURLToPath(
    new URL(
      type === "batch" ? "./batch-worker.js" : "./job-worker.js",
      import.meta.url,
    ),
  );
  const child = spawn(process.execPath, [worker, directory], {
    detached: true,
    windowsHide: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  try {
    return await new Promise<T>((accept, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error("Executor exited before claiming job (" + code + ")")),
      );
      child.once("message", (message: { status: T } | { error: string }) => {
        if ("error" in message) reject(new Error(message.error));
        else accept(message.status);
      });
    });
  } catch (error) {
    throw new Error(directory + ": " + String(error), { cause: error });
  } finally {
    child.unref();
  }
}

const launch = (directory: string) =>
  launchWorker<JobStatus>(directory, "render");
export function startRenderJob(
  project: string,
  output: string,
  workers = 1,
  framesOnly = false,
  options: ProgramOptions = {},
) {
  return launch(createJob(project, output, workers, framesOnly, options));
}
// Used only after produce has checked the destination and captured the source.
export function startSnapshotJob(
  snapshot: ProjectSnapshot,
  output: string,
  workers: number,
) {
  return launch(createSnapshotJob(snapshot, output, workers));
}
export function resumeRenderJob(directory: string) {
  return launch(resolve(directory));
}
export async function waitForJob(directory: string, signal?: AbortSignal) {
  for (;;) {
    signal?.throwIfAborted();
    const status = jobStatus(directory);
    if (!["queued", "rendering", "encoding"].includes(status.phase))
      return status;
    await setTimeout(200, undefined, signal ? { signal } : {});
  }
}
