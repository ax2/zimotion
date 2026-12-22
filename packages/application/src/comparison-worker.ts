import { executeFrameComparison } from "./frame-comparison.js";

const [, , directory, before, after] = process.argv;
if (!directory || !before || !after || !process.send)
  throw new Error(
    "Frame comparison requires two render jobs and a local IPC parent",
  );
try {
  await executeFrameComparison(directory, before, after, (status) =>
    process.send?.({ status }, () => {
      if (process.connected) process.disconnect();
    }),
  );
} catch (error) {
  if (process.connected)
    process.send({ error: String(error) }, () => process.disconnect());
  process.exitCode = 1;
}
