import { copyFile } from "node:fs/promises";

await copyFile(
  new URL("../packages/core/src/project-v1.schema.json", import.meta.url),
  new URL("../dist/packages/core/src/project-v1.schema.json", import.meta.url),
);
