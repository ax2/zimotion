import {
  AuthoringError,
  prepareVisualEvidence,
  critiqueProject,
  createOpenAICritiqueProvider,
  prepareStory,
  readStoryText,
  readStory,
  createOpenAIStoryProvider,
  createWindowsSpeechProvider,
  createRecordingProvider,
  narrateStory,
  directStory,
  prepareProgramDraft,
  compareProgramSources,
  draftProgram,
  getSceneSdk,
  createOpenAIProgramProvider,
  initProject,
  inspectInputs,
  startTuningSession,
  importAsset,
  importVideo,
  inspectVideo,
  importCaptions,
  exportCaptions,
  checkProject,
  openProgram,
  readProgramSource,
  reviseProgram,
  setShotTransition,
  readSourceRevision,
  activeOutput,
  produceProject,
  handoffProject,
  verifyHandoff,
  startFrameComparison,
  frameComparisonStatus,
  isFrameComparison,
  cancelFrameComparison,
  waitForFrameComparison,
  exploreProject,
  readProgramChoices,
  readProgramInputs,
  inspectSnapshot,
  mixProject,
  previewProject,
  reviewProject,
  checkVisualQuality,
  snapshotProject,
  checkBatch,
  startBatch,
  batchStatus,
  cancelBatch,
  resumeBatch,
  waitForBatch,
  isBatchDirectory,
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
  const comparison = isFrameComparison(directory);
  const result = await (comparison
    ? waitForFrameComparison(directory)
    : isBatchDirectory(directory)
      ? waitForBatch(directory)
      : waitForJob(directory));
  if (result.phase !== "succeeded")
    throw new AuthoringError(
      "JOB_" + result.phase.toUpperCase(),
      result.directory,
      result.diagnostic ?? "Job is " + result.phase,
      comparison
        ? "Inspect the job with jobs status, then repeat compare-frames with the two source job directories."
        : "Inspect the job with jobs status, resolve its diagnostic and run jobs resume.",
    );
  return result;
}
async function withCancellation(run) {
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  process.once("SIGINT", cancel);
  try {
    return await run(cancellation.signal);
  } finally {
    process.removeListener("SIGINT", cancel);
  }
}

function narrationOptions(v) {
  if (v.fps !== undefined && !/^[1-9]\d*(?:\/[1-9]\d*)?$/u.test(v.fps))
    throw new TypeError("Use --fps 24 or --fps 30000/1001");
  const [numerator, denominator = 1] = (v.fps ?? "30").split("/").map(Number);
  return {
    width: v.width,
    height: v.height,
    template: v.template,
    fps: { numerator, denominator },
  };
}
function voiceProvider(v) {
  if (v.speech === "windows" && !v.clips && !v.source)
    return createWindowsSpeechProvider({
      voice: v.voice,
      license: v.license,
      ffmpeg: process.env.ZIMOTION_FFMPEG,
    });
  if (v.speech === "clips" && !v.voice && v.clips && v.source && v.license)
    return createRecordingProvider(v.clips, v.source, v.license);
  throw new TypeError(
    "Choose windows with optional --voice, or clips with --clip per phrase, --source and --license",
  );
}
export async function executeAuthoring(operation, v, limits = {}) {
  if (
    (operation === "critique" || operation === "direct") &&
    v.programModel !== undefined &&
    (typeof v.programModel !== "string" ||
      !v.programModel.trim() ||
      v.programModel.length > 128)
  )
    throw new TypeError(
      "Choose a nonempty --program-model of at most 128 characters.",
    );
  const options = {
    ...(v.story !== undefined && {
      story: typeof v.story === "string" ? await readStory(v.story) : v.story,
    }),
    ...(v.referenceStory !== undefined && {
      referenceStory:
        typeof v.referenceStory === "string"
          ? await readStory(v.referenceStory)
          : v.referenceStory,
    }),
    ...(v.data !== undefined && { inputs: await readProgramInputs(v.data) }),
    ...(v.variant !== undefined && { variant: v.variant }),
  };
  switch (operation) {
    case "evidence":
      return prepareVisualEvidence(v.project, v.report, v.output, {
        referenceStory: options.referenceStory,
        instruction: v.instruction,
        frames: v.frames,
        inputs: options.inputs,
      });
    case "critique": {
      if (
        !!v.files !== !!v.destination ||
        (!v.files &&
          (v.story ||
            v.programModel !== undefined ||
            v.shareSheet !== undefined))
      )
        throw new TypeError(
          "Use --file and --destination together to request one scoped revision. --story, --program-model and --share-sheet apply only to revisions.",
        );
      return withCancellation((signal) =>
        critiqueProject(
          v.project,
          v.report,
          v.output,
          {
            instruction: v.instruction,
            frames: v.frames,
            inputs: options.inputs,
            referenceStory: options.referenceStory,
            evidenceSha256: v.evidenceSha256,
            ...(v.files && {
              revision: {
                files: v.files,
                destination: v.destination,
                story: options.story,
                shareSheet: v.shareSheet,
                provider: createOpenAIProgramProvider(
                  v.programModel ?? v.model,
                  limits.onUsage,
                ),
              },
            }),
          },
          createOpenAICritiqueProvider(v.model, limits.onUsage),
          signal,
        ),
      );
    }
    case "story":
    case "direct": {
      if (!/\.(?:txt|md)$/iu.test(v.input))
        throw new TypeError("Use a UTF-8 .txt or .md source");
      const request = {
        source: await readStoryText(v.input),
        instruction: v.instruction,
        keep: v.keep,
        verbatim: v.verbatim,
      };
      if (operation === "story") return prepareStory(request);
      if (
        !v.speech &&
        (v.voice ||
          v.license ||
          v.width ||
          v.height ||
          v.fps ||
          v.template ||
          v.programModel !== undefined ||
          v.repairOnce !== undefined)
      )
        throw new TypeError(
          "Choose --speech windows for production options, or use direct without them to prepare a script.",
        );
      return withCancellation((signal) =>
        directStory(
          request,
          v.directory,
          {
            writer: createOpenAIStoryProvider(v.model, limits.onUsage),
            ...(v.speech && {
              production: {
                speech: voiceProvider(v),
                artist: createOpenAIProgramProvider(
                  v.programModel ?? v.model,
                  limits.onUsage,
                ),
                repairOnce: v.repairOnce,
              },
            }),
          },
          narrationOptions(v),
          signal,
        ),
      );
    }
    case "narrate":
      return withCancellation((signal) =>
        narrateStory(
          options.story,
          v.destination,
          voiceProvider(v),
          narrationOptions(v),
          signal,
        ),
      );
    case "caption-import":
      return importCaptions(v.project, v.input, v.destination, {
        id: v.id,
        language: v.language,
        mode: v.mode,
        baseSha256: v.baseSha256,
      });
    case "caption-export":
      return exportCaptions(v.project, v.output, {
        id: v.id,
        baseSha256: v.baseSha256,
      });
    case "video-info":
      return withCancellation((signal) =>
        inspectVideo(v.input, v.output, {
          frames: v.frames,
          inputSha256: v.inputSha256,
          ffmpeg: process.env.ZIMOTION_FFMPEG,
          signal,
        }),
      );
    case "video-import":
      return withCancellation((signal) =>
        importVideo(v.project, v.input, v.destination, {
          inputSha256: v.inputSha256,
          id: v.id,
          source: v.source,
          license: v.license,
          licenseFile: v.licenseFile,
          baseSha256: v.baseSha256,
          start: v.start,
          end: v.end,
          width: v.width,
          audio: v.audio,
          ffmpeg: process.env.ZIMOTION_FFMPEG,
          signal,
        }),
      );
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
    case "sdk":
      return getSceneSdk(v.modules);
    case "context":
      return prepareProgramDraft(v.project, { ...v, ...options });
    case "draft":
      return withCancellation((signal) =>
        draftProgram(
          v.project,
          v.destination,
          { ...v, ...options },
          createOpenAIProgramProvider(v.model, limits.onUsage),
          signal,
        ),
      );
    case "diff":
      return compareProgramSources(v.project, v.revision, v.output);
    case "source":
      return readProgramSource(v.project, v.file);
    case "transition": {
      const { project, destination, ...edit } = v;
      return setShotTransition(project, destination, edit);
    }
    case "revise":
      return reviseProgram(
        v.project,
        typeof v.changes === "string"
          ? await readSourceRevision(v.changes)
          : v.changes,
        v.destination,
      );
    case "explore":
      return exploreProject(
        v.project,
        typeof v.choices === "string"
          ? await readProgramChoices(v.choices)
          : v.choices,
        v.output,
        {
          variants: v.variants,
          frames: v.frames,
          baseSha256: v.baseSha256,
          browser,
        },
      );
    case "batch-check":
      return checkBatch(v.project, v.records, {
        baseSha256: v.baseSha256,
        recordsSha256: v.recordsSha256,
        variants: v.variants,
        render: v.render,
        crf: v.crf,
      });
    case "batch": {
      const ticket = await startBatch(v.project, v.records, v.output, {
        baseSha256: v.baseSha256,
        recordsSha256: v.recordsSha256,
        variants: v.variants,
        render: v.render,
        crf: v.crf,
        workers: v.workers,
      });
      return v.wait ? completed(ticket.directory) : ticket;
    }
    case "compare-frames": {
      const { x, y, width, height } = v;
      const ticket = await startFrameComparison(
        v.directory,
        v.revision,
        v.output,
        {
          beforeSha256: v.beforeSha256,
          afterSha256: v.afterSha256,
          proof: v.proof,
          ...([x, y, width, height].some((n) => n !== undefined) && {
            region: { x, y, width, height },
          }),
        },
      );
      return v.wait ? completed(ticket.directory) : ticket;
    }
    case "verify-handoff":
      return verifyHandoff(v.directory, { reportSha256: v.reportSha256 });
    case "handoff":
      return handoffProject(v.project, v.report, v.destination, {
        ...options,
        reportSha256: v.reportSha256,
        captions: v.captions,
        editable: v.editable,
      });
    case "produce":
      return produceProject(v.project, v.output, {
        ...options,
        checkProofs: v.checkProofs,
        variants: v.variants,
        baseSha256: v.baseSha256,
        render: v.render,
        crf: v.crf,
        wait: v.wait,
        workers: v.workers,
        browser,
      });
    case "create": {
      const { directory, ...options } = v;
      return createArtwork(directory, options, browser);
    }
    case "init":
      return initProject(v.directory, v.template, { controls: v.controls });
    case "inputs":
      return inspectInputs(v.project, { ...options, baseSha256: v.baseSha256 });
    case "tune": {
      const session = await startTuningSession(v.project, {
        ...options,
        baseSha256: v.baseSha256,
        frame: v.frame,
        browser,
      });
      const stop = () => {
        void session.close();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      session.closed
        .catch((error) => {
          console.error(JSON.stringify(diagnostic("tune", error, v.project)));
          process.exitCode = 1;
        })
        .finally(() => {
          process.removeListener("SIGINT", stop);
          process.removeListener("SIGTERM", stop);
        });
      const { schemaVersion, url, baseSha256 } = session;
      return { schemaVersion, url, baseSha256 };
    }
    case "plan":
      return withCancellation(async (signal) =>
        planToFile(
          await readCreativeJson(v.request),
          v.output,
          createOpenAIPlanningProvider(v.model, limits.onUsage),
          signal,
        ),
      );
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
      return snapshotProject(v.project, v.output, v.frame, browser, {
        ...options,
        baseSha256: v.baseSha256,
      });
    case "quality":
      return checkVisualQuality(v.project, v.output, v.frames, browser, {
        ...options,
        verifySeek: v.verifySeek,
        verifyCaptions: v.verifyCaptions,
        motion: v.motion,
        audio: v.audio,
        start: v.start,
        end: v.end,
        baseSha256: v.baseSha256,
      });
    case "review":
      return reviewProject(
        v.project,
        v.revision,
        v.output,
        v.shot,
        v.frames,
        browser,
        {
          ...options,
          start: v.start,
          end: v.end,
          baseSha256: v.baseSha256,
          revisionSha256: v.revisionSha256,
          audio: v.audio,
        },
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
        { ...options, crf: v.crf },
      );
      return v.wait ? completed(result.directory) : result;
    }
    case "jobs":
      if (isFrameComparison(v.directory)) {
        if (v.action === "status") return frameComparisonStatus(v.directory);
        if (v.action === "cancel") return cancelFrameComparison(v.directory);
        if (v.action === "resume")
          throw new Error(
            "Repeat compare-frames with the two original job directories. Input paths are not stored.",
          );
      }
      switch (v.action) {
        case "status":
          return isBatchDirectory(v.directory)
            ? batchStatus(v.directory)
            : jobStatus(v.directory);
        case "resume":
          return isBatchDirectory(v.directory)
            ? resumeBatch(v.directory)
            : resumeRenderJob(v.directory);
        case "cancel":
          return isBatchDirectory(v.directory)
            ? cancelBatch(v.directory)
            : cancelJob(v.directory);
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
