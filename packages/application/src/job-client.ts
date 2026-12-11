import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { createJob, jobStatus } from "./jobs.js";
import type { JobStatus } from "./jobs.js";

async function launch(directory: string): Promise<JobStatus> {
  const worker = fileURLToPath(new URL("./job-worker.js", import.meta.url));
  const child = spawn(process.execPath, [worker, directory], {
    detached: true,
    windowsHide: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  try {
    return await new Promise<JobStatus>((accept, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error("Executor exited before claiming job (" + code + ")")),
      );
      child.once(
        "message",
        (message: { status: JobStatus } | { error: string }) => {
          if ("error" in message) reject(new Error(message.error));
          else accept(message.status);
        },
      );
    });
  } catch (error) {
    throw new Error(directory + ": " + String(error), { cause: error });
  } finally {
    child.unref();
  }
}

export function startRenderJob(
  project: string,
  output: string,
  workers = 1,
  framesOnly = false,
) {
  return launch(createJob(project, output, workers, framesOnly));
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
