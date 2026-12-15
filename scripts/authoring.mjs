import {
  AuthoringError,
  initProject,
  importAsset,
  checkProject,
  openProgram,
  readProgramSource,
  reviseProgram,
  readSourceRevision,
  activeOutput,
  produceProject,
  readProgramInputs,
  inspectSnapshot,
  mixProject,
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
  createArtwork,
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
export async function executeAuthoring(operation, v, limits = {}) {
  const options = {
    ...(v.data !== undefined && { inputs: await readProgramInputs(v.data) }),
    ...(v.variant !== undefined && { variant: v.variant }),
  };
  switch (operation) {
    case "asset":
      return importAsset(v.project, v.input, v.destination, {
        id: v.id,
        source: v.source,
        license: v.license,
        licenseFile: v.licenseFile,
        baseSha256: v.baseSha256,
        convert: v.convert,
        ffmpeg: process.env.ZIMOTION_FFMPEG,
      });
    case "mix":
      return mixProject(v.project, v.output, {
        start: v.start,
        end: v.end,
        maxSeconds: limits.mixSeconds,
      });
    case "source":
      return readProgramSource(v.project, v.file);
    case "revise":
      return reviseProgram(
        v.project,
        typeof v.changes === "string"
          ? await readSourceRevision(v.changes)
          : v.changes,
        v.destination,
      );
    case "produce":
      return produceProject(v.project, v.output, {
        ...options,
        variants: v.variants,
        render: v.render,
        wait: v.wait,
        workers: v.workers,
        browser,
      });
    case "create": {
      const { directory, ...options } = v;
      return createArtwork(directory, options, browser);
    }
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
        ...options,
        target: v.target,
        frames: v.frames,
        browser,
      });
    case "inspect": {
      const snapshot = openProgram(v.project, options);
      const { schemaVersion: projectVersion, ...info } = inspectSnapshot(
        snapshot,
        v.frame ?? activeOutput(snapshot.project)?.frame ?? 0,
      );
      return { schemaVersion: 1, projectVersion, ...info };
    }
    case "snapshot":
      return snapshotProject(v.project, v.output, v.frame, browser, options);
    case "quality":
      return checkVisualQuality(v.project, v.output, v.frames, browser, {
        ...options,
        verifySeek: v.verifySeek,
      });
    case "review":
      return reviewProject(
        v.project,
        v.revision,
        v.output,
        v.shot,
        v.frames,
        browser,
        options,
      );
    case "preview":
      return previewProject(v.project, v.output, {
        frames: v.frames,
        ...options,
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
        options,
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
