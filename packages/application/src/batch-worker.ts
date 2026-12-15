import { executeBatch } from "./batch.js";

const directory = process.argv[2];
if (!directory || !process.send)
  throw new Error("Batch workers require a local IPC parent");
try {
  await executeBatch(directory, (status) =>
    process.send?.({ status }, () => {
      if (process.connected) process.disconnect?.();
    }),
  );
} catch (error) {
  if (process.connected)
    process.send({ error: String(error) }, () => process.disconnect?.());
  process.exitCode = 1;
}
