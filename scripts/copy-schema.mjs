import { copyFile } from "node:fs/promises";

for (const name of [
  "project-v1.schema.json",
  "project-v2.schema.json",
  "assets-v1.schema.json",
  "motion-v1.schema.json",
  "cue-map-v1.schema.json",
  "text-placement-v1.schema.json",
  "noise-field-v1.schema.json",
  "light-options-v1.schema.json",
  "material-v1.schema.json",
  "stage-options-v1.schema.json",
  "stage-framing-v1.schema.json",
  "environment-bands-v1.schema.json",
  "surface-inlay-v1.schema.json",
  "video-index-v1.schema.json",
]) {
  await copyFile(
    new URL("../packages/core/src/" + name, import.meta.url),
    new URL("../dist/packages/core/src/" + name, import.meta.url),
  );
}

for (const name of [
  "job-v1.schema.json",
  "frame-comparison-v1.schema.json",
  "handoff.css",
  "handoff-v1.schema.json",
  "batch-v1.schema.json",
  "batch-records-v1.schema.json",
  "authoring-v1.schema.json",
  "diagnostic-v1.schema.json",
  "creative-v1.schema.json",
  "story-v1.schema.json",
  "revision-v1.schema.json",
  "preview.html",
  "review-notes-v1.schema.json",
  "suggested-frames-v1.schema.json",
  "review-desk.css",
  "review-desk.html",
  "choices-v1.schema.json",
  "explore.html",
  "tune.html",
  "tune.css",
  "tuning-frame-v1.schema.json",
]) {
  await copyFile(
    new URL("../packages/application/src/" + name, import.meta.url),
    new URL("../dist/packages/application/src/" + name, import.meta.url),
  );
}
