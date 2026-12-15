import {
  AuthoringError,
  initProject,
  checkProject,
  openProject,
  inspectFrame,
  previewProject,
  reviewProject,
  checkVisualQuality,
  snapshotProject,
  startRenderJob,
  resumeRenderJob,
  waitForJob,
  cancelJob,
  jobStatus,
  exportProject,
  createCover,
  renderImage,
  editCreativePlan,
  buildCreativeProject,
  createOpenAIPlanningProvider,
  planToFile,
  readCreativeJson,
} from "../dist/packages/application/src/v1.js";

const browser = process.env.ZIMOTION_CHROMIUM
  ? { executablePath: process.env.ZIMOTION_CHROMIUM }
  : {};

async function completed(directory) {
  const result = await waitForJob(directory);
  if (result.phase !== "succeeded")
    throw new AuthoringError(
      "JOB_" + result.phase.toUpperCase(),
      result.directory,
      result.diagnostic ?? "Job is " + result.phase,
      "Inspect the job with jobs status, resolve its diagnostic and run jobs resume.",
    );
  return result;
}
export async function executeAuthoring(operation, v) {
  switch (operation) {
    case "init":
      return initProject(v.directory, v.template);
    case "plan": {
      const cancellation = new AbortController();
      const cancel = () => cancellation.abort();
      process.once("SIGINT", cancel);
      try {
        return await planToFile(
          await readCreativeJson(v.request),
          v.output,
          createOpenAIPlanningProvider(v.model),
          cancellation.signal,
        );
      } finally {
        process.removeListener("SIGINT", cancel);
      }
    }
    case "edit":
      return editCreativePlan(await readCreativeJson(v.plan), v.output, {
        shot: v.shot,
        title: v.title,
        caption: v.caption,
      });
    case "build":
      return buildCreativeProject(
        typeof v.plan === "string" ? await readCreativeJson(v.plan) : v.plan,
        v.destination,
      );
    case "check":
      return checkProject(v.project, {
        target: v.target,
        frames: v.frames,
        browser,
      });
    case "inspect": {
      const { schemaVersion: projectVersion, ...info } = inspectFrame(
        openProject(v.project).project,
        v.frame ?? 0,
      );
      return { schemaVersion: 1, projectVersion, ...info };
    }
    case "snapshot":
      return snapshotProject(v.project, v.output, v.frame, browser);
    case "quality":
      return checkVisualQuality(v.project, v.output, v.frames, browser);
    case "review":
      return reviewProject(
        v.project,
        v.revision,
        v.output,
        v.shot,
        v.frames,
        browser,
      );
    case "preview":
      return previewProject(v.project, v.output, {
        frames: v.frames,
        all: v.all,
        browser,
      });
    case "export":
      return exportProject(v.project, v.destination, v.include);
    case "render": {
      const result = await startRenderJob(
        v.project,
        v.output,
        v.workers,
        v.framesOnly,
      );
      return v.wait ? completed(result.directory) : result;
    }
    case "jobs":
      switch (v.action) {
        case "status":
          return jobStatus(v.directory);
        case "resume":
          return resumeRenderJob(v.directory);
        case "cancel":
          return cancelJob(v.directory);
        case "wait":
          return completed(v.directory);
      }
      break;
    case "cover":
      return {
        schemaVersion: 1,
        ...(await renderImage(createCover(v), v.output, 0, browser)),
      };
  }
  throw new RangeError("Unknown operation: " + operation);
}
