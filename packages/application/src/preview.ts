import { captionSummary } from "./subtitles.js";
import { audioTimeline } from "../../core/src/audio.js";
import { mixerFor } from "../../browser/src/audio.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { createFrameClock } from "../../core/src/clock.js";
import { createLayerTimeline } from "../../core/src/project.js";
import type { Project } from "../../core/src/project.js";
import type { TextObserver } from "../../browser/src/text-bounds.js";
import { createBrowserRenderer } from "../../browser/src/renderer.js";
import { assertVideoSize } from "../../browser/src/encoder.js";
import { openReviewedProgram, type SnapshotOptions } from "./revision.js";
import { activeOutput, openProgram } from "./project.js";
import type { ProgramOptions } from "../../core/src/outputs.js";
import type { ProjectSnapshot } from "./project.js";
import { assertOutputOutsideProject } from "./files.js";
import { renderImage, validateImage } from "./image.js";
import { AuthoringError } from "./diagnostics.js";

export interface BrowserOptions {
  executablePath?: string;
}
export interface PreviewOptions extends ProgramOptions {
  frames?: readonly number[];
  all?: boolean;
  browser?: BrowserOptions;
}
export interface CheckOptions extends ProgramOptions {
  target?: "video" | "image";
  frames?: readonly number[];
  browser?: BrowserOptions;
}

function describe(
  timeline: ReturnType<typeof createLayerTimeline>,
  frame: number,
) {
  const { shot, layers, captions, transition } = timeline.seek(frame);
  return {
    frame,
    shot: shot.id,
    ...(transition && { transition }),
    ...(captions && { captions }),
    layers: layers.map(({ path, scene, context, clip, stack }) => ({
      path,
      scene: scene.id,
      entry: scene.entry,
      frame: context.frame,
      durationFrames: context.durationFrames,
      clip,
      ...(stack && { stack }),
    })),
  };
}

export function inspectFrame(project: Project, frame: number) {
  return {
    schemaVersion: project.schemaVersion,
    ...describe(createLayerTimeline(project), frame),
  };
}

export function inspectSnapshot(snapshot: ProjectSnapshot, frame: number) {
  const info = inspectFrame(snapshot.project, frame);
  const audio = mixerFor(snapshot.project, snapshot.resources)?.frame(frame);
  return { ...info, ...(audio && { audio }) };
}

export function selectedFrames(project: Project, frames: readonly number[]) {
  const clock = createFrameClock(project.fps, project.durationFrames);
  const unique = [...new Set(frames)].sort((a, b) => a - b);
  for (const frame of unique) clock.seek(frame);
  return unique;
}

export async function captureFrames(
  snapshot: ProjectSnapshot,
  frames: readonly number[],
  browser: BrowserOptions,
  save?: (frame: number, png: Buffer) => Promise<void>,
  observeText?: TextObserver,
) {
  const renderer = await createBrowserRenderer(
    snapshot.project,
    snapshot.resources,
    browser,
  );
  try {
    for (const frame of frames) {
      let png: Buffer;
      try {
        png = await renderer.capture(frame, observeText);
        validateImage(png, snapshot.project.width, snapshot.project.height);
      } catch (error) {
        const shot = inspectFrame(snapshot.project, frame).shot;
        throw new AuthoringError(
          "FRAME_CAPTURE",
          shot + " @ " + frame,
          String(error),
          "Inspect the indicated scene and frame. Declare its assets in assets/manifest.json and check its frame handler.",
          { cause: error },
        );
      }
      await save?.(frame, png);
    }
    return renderer.chromiumVersion;
  } finally {
    await renderer.close();
  }
}

export async function checkProject(
  directory: string,
  options: CheckOptions = {},
) {
  const snapshot = openProgram(directory, options);
  const { project } = snapshot;
  const target = options.target ?? activeOutput(project)?.kind ?? "video";
  if (target !== "video" && target !== "image")
    throw new RangeError("Expected a video or image target");
  if (target === "video") {
    try {
      assertVideoSize(project);
    } catch (error) {
      throw new AuthoringError(
        "VIDEO_SIZE",
        "zimotion.json",
        String(error),
        "Use even width and height for H.264, or use --target image for PNG output.",
      );
    }
  }
  const sampledFrames = selectedFrames(project, options.frames ?? []);
  const chromium = sampledFrames.length
    ? await captureFrames(snapshot, sampledFrames, options.browser ?? {})
    : undefined;
  return {
    schemaVersion: 1 as const,
    directory: resolve(directory),
    projectVersion: project.schemaVersion,
    width: project.width,
    height: project.height,
    fps: project.fps,
    durationFrames: project.durationFrames,
    scenes: project.scenes.length,
    shots: (project.schemaVersion === 1 ? project.scenes : project.shots)
      .length,
    target,
    ...(project.schemaVersion === 2 && {
      ...(project.captions && {
        captions: project.captions.map(captionSummary),
      }),
      ...(project.audio && {
        audio: audioTimeline({ ...project, audio: project.audio }),
      }),
      ...(project.inputs && { inputs: project.inputs }),
      ...(project.controls && { controls: project.controls }),
      ...(project.outputs && { outputs: project.outputs }),
      ...(project.selectedOutput && { selectedOutput: project.selectedOutput }),
    }),
    sampledFrames,
    ...(chromium && { chromium }),
  };
}

export async function snapshotProject(
  directory: string,
  output: string,
  frame: number | undefined = undefined,
  browser: BrowserOptions = {},
  options: SnapshotOptions = {},
) {
  assertOutputOutsideProject(directory, output);
  const snapshot = await openReviewedProgram(directory, options);
  return {
    schemaVersion: 1 as const,
    ...(await renderImage(
      snapshot,
      output,
      frame ?? activeOutput(snapshot.project)?.frame ?? 0,
      browser,
    )),
  };
}

export async function previewProject(
  directory: string,
  output: string,
  options: PreviewOptions = {},
) {
  return previewSnapshot(
    openProgram(directory, options),
    directory,
    output,
    options,
  );
}

export async function previewSnapshot(
  snapshot: ProjectSnapshot,
  directory: string,
  output: string,
  options: PreviewOptions,
  onImage?: (frame: number, path: string, png: Buffer) => void,
  observeText?: TextObserver,
) {
  const { project } = snapshot;
  const shots = project.schemaVersion === 1 ? project.scenes : project.shots;
  if (options.all && options.frames?.length)
    throw new RangeError("Choose --all or explicit preview frames");
  const target = activeOutput(project);
  const frames = options.all
    ? Array.from({ length: project.durationFrames }, (_, i) => i)
    : selectedFrames(
        project,
        options.frames?.length
          ? options.frames
          : target?.kind === "image"
            ? [target.frame]
            : shots.flatMap((shot) => [shot.startFrame, shot.endFrame - 1]),
      );
  assertOutputOutsideProject(directory, output);
  const parent = resolve(output);
  await mkdir(parent, { recursive: true });
  const run = await mkdtemp(join(parent, "preview-"));
  try {
    const timeline = createLayerTimeline(project);
    const filename = (frame: number) =>
      "frames/" + String(frame).padStart(6, "0") + ".png";
    await mkdir(join(run, "frames"));
    const chromium = await captureFrames(
      snapshot,
      frames,
      options.browser ?? {},
      async (frame, png) => {
        const path = join(run, filename(frame));
        await writeFile(path, png);
        onImage?.(frame, path, png);
      },
      observeText,
    );
    const model = {
      schemaVersion: 1 as const,
      name: basename(resolve(directory)) + (target ? " · " + target.id : ""),
      width: project.width,
      height: project.height,
      fps: project.fps,
      durationFrames: project.durationFrames,
      chromium,
      frames: frames.map((frame) => ({
        ...describe(timeline, frame),
        image: filename(frame),
      })),
    };
    const data = JSON.stringify(model);
    const template = await readFile(
      new URL("./preview.html", import.meta.url),
      "utf8",
    );
    const page = join(run, "index.html");
    await writeFile(join(run, "preview.json"), data + "\n");
    await writeFile(
      page,
      template.replace("__PREVIEW_DATA__", () =>
        data.replaceAll("<", "\\u003c"),
      ),
    );
    return {
      schemaVersion: 1 as const,
      page,
      manifest: join(run, "preview.json"),
      frames,
      chromium,
    };
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
