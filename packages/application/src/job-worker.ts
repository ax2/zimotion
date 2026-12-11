import { executeJob } from "./jobs.js";
import {
  createCheckpointId,
  openFrameCheckpoints,
} from "./frame-checkpoints.js";

const directory = process.argv[2];
if (!directory || !process.send)
  throw new Error("Job workers require a local IPC parent");
const executablePath = process.env.ZIMOTION_CHROMIUM;
const ffmpeg = process.env.ZIMOTION_FFMPEG;
try {
  await executeJob(directory, {
    browser: executablePath ? { executablePath } : {},
    ...(ffmpeg && { ffmpeg }),
    checkpoints: async ({ project, resources }, chromiumVersion, root) => {
      const id = await createCheckpointId(project, resources, {
        chromiumVersion,
        executablePath,
        epoch: process.env.ZIMOTION_CACHE_EPOCH,
      });
      return openFrameCheckpoints(root, id);
    },
    onClaim: (status) =>
      process.send?.({ status }, () => {
        if (process.connected) process.disconnect?.();
      }),
  });
} catch (error) {
  if (process.connected)
    process.send({ error: String(error) }, () => process.disconnect?.());
  process.exitCode = 1;
}
