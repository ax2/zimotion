import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { cancelJob, jobStatus } from "../dist/packages/application/src/jobs.js";
import {
  startRenderJob,
  resumeRenderJob,
} from "../dist/packages/application/src/job-client.js";
const [command, ...args] = process.argv.slice(2);
try {
  let status;
  if (command === "start") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        workers: { type: "string", default: "1" },
        crf: { type: "string" },
        "frames-only": { type: "boolean", default: false },
      },
    });
    if (
      positionals.length !== 2 ||
      !["1", "2"].includes(values.workers) ||
      (values.crf !== undefined && !/^\d+$/u.test(values.crf))
    )
      throw new Error(
        "Usage: pnpm job start <project> <output> [--workers 1|2] [--frames-only | --crf 0..51]",
      );
    status = await startRenderJob(
      positionals[0],
      positionals[1],
      Number(values.workers),
      values["frames-only"],
      values.crf === undefined ? {} : { crf: Number(values.crf) },
    );
  } else {
    if (args.length !== 1 || !["status", "cancel", "resume"].includes(command))
      throw new Error("Usage: pnpm job status|cancel|resume <job-directory>");
    const directory = resolve(args[0]);
    if (command === "resume") status = await resumeRenderJob(directory);
    else
      status =
        command === "cancel" ? cancelJob(directory) : jobStatus(directory);
  }
  console.log(JSON.stringify(status));
} catch (error) {
  console.error(JSON.stringify({ schemaVersion: 1, error: String(error) }));
  process.exitCode = 1;
}
