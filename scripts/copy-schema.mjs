import { copyFile } from "node:fs/promises";

for (const name of [
  "project-v1.schema.json",
  "project-v2.schema.json",
  "assets-v1.schema.json",
  "motion-v1.schema.json",
]) {
  await copyFile(
    new URL("../packages/core/src/" + name, import.meta.url),
    new URL("../dist/packages/core/src/" + name, import.meta.url),
  );
}

await copyFile(
  new URL("../packages/application/src/job-v1.schema.json", import.meta.url),
  new URL(
    "../dist/packages/application/src/job-v1.schema.json",
    import.meta.url,
  ),
);
