import { execFile } from "node:child_process";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseProject } from "../../core/src/project.js";
import type { Project } from "../../core/src/project.js";

import { mixerFor, writeWave } from "./audio.js";
import { validateAudioReports } from "./audio-report.js";
import { videoEncoding } from "./video-encoding.js";
import type { Resources } from "./renderer.js";

const run = promisify(execFile);

export function validateVideoPackets(
  report: string,
  project: Pick<Project, "width" | "height" | "fps" | "durationFrames">,
  hasAudio: boolean,
) {
  const lines = report.trim().split(/\r?\n/u);
  const mediaTypes = lines.filter((line) => line.startsWith("#media_type "));
  const timeBase = /^#tb 0: ([1-9]\d*)\/([1-9]\d*)$/mu.exec(report);
  if (
    mediaTypes.length !== (hasAudio ? 2 : 1) ||
    (hasAudio && mediaTypes[1] !== "#media_type 1: audio") ||
    mediaTypes[0] !== "#media_type 0: video" ||
    !lines.includes("#codec_id 0: h264") ||
    !lines.includes(`#dimensions 0: ${project.width}x${project.height}`) ||
    !timeBase?.[1] ||
    !timeBase[2]
  ) {
    throw new Error(
      "Expected the project H.264 video dimensions and declared stream count",
    );
  }

  const { numerator, denominator } = project.fps;
  const ticksNumerator = BigInt(denominator) * BigInt(timeBase[2]);
  const ticksDenominator = BigInt(numerator) * BigInt(timeBase[1]);
  if (ticksNumerator % ticksDenominator !== 0n) {
    throw new Error(
      "The encoded time base cannot represent the project frame rate",
    );
  }
  const ticksPerFrame = ticksNumerator / ticksDenominator;

  // H.264 packets can arrive in decode order. Validate each presentation time by frame index.
  const seen = new Set<bigint>();
  for (const line of lines) {
    if (line.startsWith("#") || (hasAudio && /^\s*1,/u.test(line))) continue;
    const packet = /^\s*0,\s*-?\d+,\s*(\d+),\s*(\d+),/u.exec(line);
    if (!packet?.[1] || !packet[2])
      throw new Error(`Invalid video packet report: ${line}`);
    const pts = BigInt(packet[1]);
    const frame = pts / ticksPerFrame;
    if (
      BigInt(packet[2]) !== ticksPerFrame ||
      pts % ticksPerFrame !== 0n ||
      frame >= BigInt(project.durationFrames) ||
      seen.has(frame)
    ) {
      throw new Error(
        `Unexpected encoded timestamp or packet duration at PTS ${pts}`,
      );
    }
    seen.add(frame);
  }
  if (seen.size !== project.durationFrames) {
    throw new Error(
      `Expected ${project.durationFrames} video frames, found ${seen.size}`,
    );
  }

  return {
    codec_name: "h264",
    width: project.width,
    height: project.height,
    avg_frame_rate: `${numerator}/${denominator}`,
    nb_read_frames: seen.size,
    duration_ts: String(ticksPerFrame * BigInt(seen.size)),
    time_base: `${timeBase[1]}/${timeBase[2]}`,
  };
}

export function assertVideoSize({
  width,
  height,
}: Pick<Project, "width" | "height">) {
  if (width % 2 || height % 2)
    throw new RangeError("H.264 yuv420p requires even width and height");
}

export async function encodeMp4(
  input: Project,
  pngDirectory: string,
  outputFile: string,
  ffmpeg = "ffmpeg",
  signal?: AbortSignal,
  resources: Resources = new Map(),
  crf?: number,
) {
  signal?.throwIfAborted();
  videoEncoding(crf, true);
  const project = parseProject(input);
  assertVideoSize(project);
  const mixer = mixerFor(project, resources);

  const output = resolve(outputFile);
  const directory = await mkdtemp(join(dirname(output), ".zimotion-encode-"));
  const video = join(directory, "video.mp4");
  const silent = mixer ? join(directory, "silent.mp4") : video;
  const wave = join(directory, "mix.wav");
  const { numerator, denominator } = project.fps;
  const base = ["-hide_banner", "-loglevel", "error", "-nostdin"];
  const subprocess = { windowsHide: true, ...(signal && { signal }) };
  try {
    await run(
      ffmpeg,
      [
        ...base,
        "-framerate",
        `${numerator}/${denominator}`,
        "-start_number",
        "0",
        "-i",
        join(resolve(pngDirectory), "%06d.png"),
        "-frames:v",
        String(project.durationFrames),
        "-an",
        "-c:v",
        "libx264",
        ...(crf === undefined ? [] : ["-crf", String(crf)]),
        "-pix_fmt",
        "yuv420p",
        ...(!mixer ? ["-movflags", "+faststart"] : []),
        silent,
      ],
      subprocess,
    );

    const mix = mixer
      ? await writeWave(mixer, wave, 0, mixer.samples, signal)
      : undefined;
    if (mix) {
      // A separate mux pass prevents a video frame limit from truncating
      // the tail of the second input. Copy the encoded picture verbatim.
      const help = await run(ffmpeg, [...base, "-h", "muxer=mp4"], subprocess);
      const timescale = help.stdout.includes("-movie_timescale")
        ? ["-movie_timescale", String(mix.sampleRate)]
        : [];
      await run(
        ffmpeg,
        [
          ...base,
          "-i",
          silent,
          "-i",
          wave,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          ...timescale,
          "-movflags",
          "+faststart",
          video,
        ],
        subprocess,
      );
    }

    const { stdout } = await run(
      ffmpeg,
      [
        ...base,
        "-i",
        video,
        "-map",
        "0",
        "-c",
        "copy",
        "-f",
        "framecrc",
        "pipe:1",
      ],
      { ...subprocess, maxBuffer: 32 * 1024 * 1024 },
    );
    const stream = validateVideoPackets(stdout, project, Boolean(mix));
    let audio;
    if (mix) {
      const decoded = await run(
        ffmpeg,
        [
          ...base,
          "-xerror",
          "-i",
          video,
          "-map",
          "0:a:0",
          "-c:a",
          "pcm_s16le",
          "-f",
          "framecrc",
          "pipe:1",
        ],
        { ...subprocess, maxBuffer: 32 * 1024 * 1024 },
      );
      audio = {
        ...mix,
        ...validateAudioReports(stdout, decoded.stdout, mix.samples),
      };
    }
    await run(
      ffmpeg,
      [...base, "-xerror", "-i", video, "-map", "0:v:0", "-f", "null", "-"],
      subprocess,
    );

    signal?.throwIfAborted();
    await rename(video, output);
    return { ...stream, ...(audio && { audio }) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
