import { fork } from "node:child_process";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  cancelJob,
  createJob,
  executeJob,
  jobStatus,
} from "../dist/packages/application/src/jobs.js";
import {
  createCheckpointId,
  openFrameCheckpoints,
} from "./frame-checkpoints.mjs";
import { browserOptions } from "./fixtures.mjs";

async function launch(directory) {
  const child = fork(import.meta.filename, ["--execute", directory], {
    detached: true,
    windowsHide: true,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    execArgv: [],
  });
  try {
    return await new Promise((accept, reject) => {
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error("Executor exited before claiming job (" + code + ")")),
      );
      child.once("message", (message) => {
        if (message.error) reject(new Error(message.error));
        else accept(message.status);
      });
    });
  } catch (error) {
    throw new Error(directory + ": " + String(error), { cause: error });
  } finally {
    child.unref();
  }
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "--execute" && process.send && args.length === 1) {
    const browser = browserOptions();
    await executeJob(args[0], {
      browser,
      ffmpeg: process.env.ZIMOTION_FFMPEG,
      checkpoints: async ({ project, resources }, chromiumVersion, root) => {
        const id = await createCheckpointId(project, resources, {
          chromiumVersion,
          executablePath: browser.executablePath,
          epoch: process.env.ZIMOTION_CACHE_EPOCH,
        });
        return openFrameCheckpoints(root, id);
      },
      onClaim: (status) =>
        process.send({ status }, () => {
          if (process.connected) process.disconnect();
        }),
    });
  } else {
    let status;
    if (command === "start") {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
          workers: { type: "string", default: "1" },
          "frames-only": { type: "boolean", default: false },
        },
      });
      if (positionals.length !== 2 || !["1", "2"].includes(values.workers))
        throw new Error(
          "Usage: pnpm job start <project> <output> [--workers 1|2] [--frames-only]",
        );
      const directory = createJob(
        positionals[0],
        positionals[1],
        Number(values.workers),
        values["frames-only"],
      );
      status = await launch(directory);
    } else {
      if (
        args.length !== 1 ||
        !["status", "cancel", "resume"].includes(command)
      )
        throw new Error("Usage: pnpm job status|cancel|resume <job-directory>");
      const directory = resolve(args[0]);
      if (command === "resume") status = await launch(directory);
      else
        status =
          command === "cancel" ? cancelJob(directory) : jobStatus(directory);
    }
    console.log(JSON.stringify(status));
  }
} catch (error) {
  const diagnostic = { schemaVersion: 1, error: String(error) };
  if (process.connected && process.send)
    process.send(diagnostic, () => process.disconnect());
  else console.error(JSON.stringify(diagnostic));
  process.exitCode = 1;
}
