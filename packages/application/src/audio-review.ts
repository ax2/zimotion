import { createHash } from "node:crypto";
import {
  audioSampleAtFrame,
  audioSampleRate,
  audioTimeline,
} from "../../core/src/audio.js";
import { mixerFor, pcmBytes } from "../../browser/src/audio.js";
import { activeOutput, type ProjectSnapshot } from "./project.js";
import { AuthoringError } from "./diagnostics.js";

interface Window {
  readonly start?: number;
  readonly end?: number;
}
export interface AudioWarning {
  readonly shot: string;
  readonly frame: number;
  readonly sample: number;
  readonly code: "audio_silence" | "audio_clipping";
  readonly endSample?: number;
}

const silenceSamples = audioSampleRate / 2;
const maxSilences = 16;
const waveformBins = 120;
const maxSeconds = 600;

function unavailable(state: "image" | "no_track") {
  return { state, warnings: [] as AudioWarning[] };
}

function audioScope({ project }: ProjectSnapshot, options: Window) {
  const { start: startFrame = 0, end: endFrame = project.durationFrames } =
    options;
  const at = (frame: number) => audioSampleAtFrame(frame, project.fps);
  const startSample = at(startFrame),
    endSample = at(endFrame);
  if (startSample >= endSample || endFrame > project.durationFrames)
    throw new RangeError(
      "Expected a nonempty audio interval inside the timeline",
    );
  if (endSample - startSample > audioSampleRate * maxSeconds) limit();
  const shots = project.schemaVersion === 2 ? project.shots : project.scenes;
  // Invert rounded absolute boundaries, including fractional frame rates.
  function position(sample: number) {
    let low = startFrame,
      high = endFrame;
    while (high - low > 1) {
      const middle = low + Math.floor((high - low) / 2);
      if (at(middle) <= sample) low = middle;
      else high = middle;
    }
    const shot = shots.find((s) => s.startFrame <= low && low < s.endFrame)!.id;
    return { sample, frame: low, shot };
  }
  return { startFrame, endFrame, startSample, endSample, position, at };
}
type Scope = ReturnType<typeof audioScope>;

function limit(): never {
  throw new AuthoringError(
    "AUDIO_REVIEW_LIMIT",
    "audio",
    "Audio review exceeds 600 seconds or 2400 seconds of overlapping clips.",
    "Review a shorter --start and --end range, or omit --audio to inspect only images.",
  );
}

function track(snapshot: ProjectSnapshot, scope: Scope) {
  const { project, resources } = snapshot;
  if (project.schemaVersion !== 2 || !project.audio) return;
  const { startSample, endSample, startFrame, endFrame, position } = scope;
  const { clips } = audioTimeline({ ...project, audio: project.audio });
  const active = clips.filter(
    (c) => c.startSample < endSample && c.endSample > startSample,
  );
  const work = active.reduce(
    (sum, c) =>
      sum +
      Math.min(endSample, c.endSample) -
      Math.max(startSample, c.startSample),
    0,
  );
  if (work > audioSampleRate * maxSeconds * 4) limit();
  const mixer = mixerFor(project, resources)!;
  const samples = endSample - startSample;
  const hash = createHash("sha256");
  const waveform = Array<number>(Math.min(waveformBins, samples)).fill(0);
  const warnings: AudioWarning[] = [];
  let peakBeforeClipping = 0,
    peak = 0,
    peakSample = startSample,
    clippedSamples = 0;
  let sumSquares = 0,
    silentSamples = 0,
    silenceCount = 0;
  let silenceStart: number | undefined;
  let firstClippedSample: number | undefined;

  function finishSilence(until: number) {
    if (silenceStart === undefined) return;
    if (
      until - silenceStart >= silenceSamples ||
      until - silenceStart === samples
    ) {
      silenceCount++;
      if (silenceCount <= maxSilences)
        warnings.push({
          code: "audio_silence",
          ...position(silenceStart),
          endSample: until,
        });
    }
    silenceStart = undefined;
  }
  function read(from: number, to: number) {
    const block = mixer.mix(from, to);
    hash.update(pcmBytes(block.pcm));
    sumSquares += block.sumSquares;
    peak = Math.max(peak, block.peak);
    if (block.peakBeforeClipping > peakBeforeClipping) {
      peakBeforeClipping = block.peakBeforeClipping;
      peakSample = block.peakSample;
    }
    clippedSamples += block.clippedSamples;
    firstClippedSample ??= block.firstClippedSample;
    for (let i = 0; i < block.pcm.length; i += 2) {
      const n = from + i / 2;
      const value = Math.max(
        Math.abs(block.pcm[i]!),
        Math.abs(block.pcm[i + 1]!),
      );
      const bin = Math.floor(((n - startSample) * waveform.length) / samples);
      waveform[bin] = Math.max(waveform[bin]!, value / 32768);
      if (value === 0) {
        silenceStart ??= n;
        silentSamples++;
      } else if (silenceStart !== undefined) finishSilence(n);
    }
    return block.pcm;
  }

  function locate(sample: number) {
    const ids = active
      .filter((c) => c.startSample <= sample && sample < c.endSample)
      .map((c) => c.id);
    return {
      ...position(sample),
      activeClips: ids.slice(0, 16),
      activeClipCount: ids.length,
    };
  }
  function finish() {
    finishSilence(endSample);
    if (firstClippedSample !== undefined)
      warnings.push({
        code: "audio_clipping",
        ...position(firstClippedSample),
      });
    warnings.sort((a, b) => a.sample - b.sample);
    return {
      state: "analyzed" as const,
      sampleRate: audioSampleRate,
      channels: 2 as const,
      startFrame,
      endFrame,
      startSample,
      endSample,
      samples,
      pcmSha256: hash.digest("hex"),
      peakBeforeClipping,
      peak,
      rms: Math.sqrt(sumSquares / (samples * 2)) / 32768,
      ...(peakBeforeClipping > 0 && { peakAt: locate(peakSample) }),
      clippedSamples,
      ...(firstClippedSample !== undefined && {
        firstClipAt: locate(firstClippedSample),
      }),
      silentSamples,
      silenceCount,
      silenceThreshold: silenceSamples,
      silencesTruncated: silenceCount > maxSilences,
      activeClipCount: active.length,
      waveform,
      warnings,
    };
  }
  return { read, finish, blockLimit: mixer.blockLimit };
}

function hasAudio({ project }: ProjectSnapshot) {
  return project.schemaVersion === 2 && !!project.audio;
}

export function checkAudio(snapshot: ProjectSnapshot, options: Window) {
  if (activeOutput(snapshot.project)?.kind === "image")
    return unavailable("image");
  if (!hasAudio(snapshot)) return unavailable("no_track");
  const range = audioScope(snapshot, options);
  const a = track(snapshot, range)!;
  for (let pos = range.startSample; pos < range.endSample; pos += a.blockLimit)
    a.read(pos, Math.min(pos + a.blockLimit, range.endSample));
  return a.finish();
}

export function compareAudio(
  original: ProjectSnapshot,
  revision: ProjectSnapshot,
  shot: string,
  options: Window,
) {
  if (activeOutput(original.project)?.kind === "image")
    return { state: "image" as const };
  if (!hasAudio(original) && !hasAudio(revision))
    return { state: "no_tracks" as const };
  const scope = audioScope(original, options);
  const { project } = original;
  const shots = project.schemaVersion === 2 ? project.shots : project.scenes;
  const target = shots.find((s) => s.id === shot)!;
  const start = scope.at(target.startFrame),
    end = scope.at(target.endFrame);
  const a = track(original, scope),
    b = track(revision, scope);
  const block = (a ?? b)!.blockLimit;
  let targetSamples = 0,
    unexpectedSamples = 0,
    maxChannelDelta = 0;
  let first: number | undefined,
    last: number | undefined,
    firstUnexpected: number | undefined;
  for (let pos = scope.startSample; pos < scope.endSample; pos += block) {
    const to = Math.min(scope.endSample, pos + block);
    const left = a?.read(pos, to),
      right = b?.read(pos, to);
    for (let i = 0; i < (to - pos) * 2; i += 2) {
      const delta = Math.max(
        Math.abs((left?.[i] ?? 0) - (right?.[i] ?? 0)),
        Math.abs((left?.[i + 1] ?? 0) - (right?.[i + 1] ?? 0)),
      );
      if (!delta) continue;
      const n = pos + i / 2;
      maxChannelDelta = Math.max(maxChannelDelta, delta);
      first ??= n;
      last = n;
      if (start <= n && n < end) targetSamples++;
      else {
        firstUnexpected ??= n;
        unexpectedSamples++;
      }
    }
  }
  const verdict = unexpectedSamples
    ? ("unexpected_changes" as const)
    : targetSamples
      ? ("target_only" as const)
      : ("unchanged" as const);
  const trackChange =
    a && b ? ("none" as const) : a ? ("removed" as const) : ("added" as const);
  return {
    state: "analyzed" as const,
    verdict,
    trackChange,
    startFrame: scope.startFrame,
    endFrame: scope.endFrame,
    startSample: scope.startSample,
    endSample: scope.endSample,
    samples: scope.endSample - scope.startSample,
    sampleRate: audioSampleRate,
    changedSamples: targetSamples + unexpectedSamples,
    targetSamples,
    unexpectedSamples,
    maxChannelDelta,
    ...(first !== undefined &&
      last !== undefined && {
        first: scope.position(first),
        last: scope.position(last),
      }),
    ...(firstUnexpected !== undefined && {
      firstUnexpected: scope.position(firstUnexpected),
    }),
    before: a?.finish() ?? unavailable("no_track"),
    after: b?.finish() ?? unavailable("no_track"),
  };
}
