import {
  audioSampleAtFrame,
  audioSampleRate,
  audioTimeline,
  parseAudio,
} from "./audio.js";
import type { AudioProgram } from "./audio.js";
import { assertFrameCount, frameRandom } from "./clock.js";
import type { FrameAudio } from "./clock.js";

const blockLimit = 65536;

// Parse signed PCM directly. In particular, a LIST or JUNK chunk can sit
// between the RIFF header and the samples. Chunk lengths exclude padding.
export function readWave(bytes: Uint8Array) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => data.getUint32(at, false);
  const size = (at: number) => data.getUint32(at, true);
  const short = (at: number) => data.getUint16(at, true);
  if (
    bytes.length < 12 ||
    tag(0) !== 0x52494646 ||
    tag(8) !== 0x57415645 ||
    size(4) + 8 !== bytes.length
  )
    throw new TypeError("Expected a complete RIFF/WAVE file");
  let channels = 0;
  let offset = 0;
  let length = 0;
  for (let position = 12; position < bytes.length; ) {
    if (position + 8 > bytes.length)
      throw new TypeError("Incomplete WAV chunk header");
    const kind = tag(position);
    const count = size(position + 4);
    const start = position + 8;
    position = start + count + (count & 1);
    if (position > bytes.length)
      throw new TypeError("WAV chunk exceeds file length");
    if (kind === 0x666d7420) {
      // fmt
      if (channels || count < 16)
        throw new TypeError("Invalid or duplicate WAV format");
      channels = short(start + 2);
      if (
        short(start) !== 1 ||
        (channels !== 1 && channels !== 2) ||
        size(start + 4) !== audioSampleRate ||
        size(start + 8) !== audioSampleRate * channels * 2 ||
        short(start + 12) !== channels * 2 ||
        short(start + 14) !== 16
      )
        throw new TypeError("Use 48000 Hz PCM16 mono or stereo WAV");
    }
    if (kind === 0x64617461) {
      // data
      if (offset) throw new TypeError("Duplicate WAV data");
      offset = start;
      length = count;
    }
  }
  if (!channels || !offset || !length || length % (channels * 2))
    throw new TypeError("Missing or misaligned WAV data");
  const samples = length / (channels * 2);
  return {
    channels,
    samples,
    read(sample: number, channel: 0 | 1) {
      if (!Number.isSafeInteger(sample) || sample < 0 || sample >= samples)
        throw new RangeError("WAV sample is outside the source");
      const index = sample * channels + (channels === 1 ? 0 : channel);
      return data.getInt16(offset + index * 2, true) / 32768;
    },
  };
}

// A fixed 32-bit finalizer hashes an absolute sample index. A clipped or
// independently rendered interval has exactly the same noise as the full mix.
function noise(seed: number, sample: number) {
  let bits = (seed + sample) | 0;
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 2147483648 - 1;
}

export function createAudioMixer(
  input: AudioProgram,
  resolveWave?: (path: string) => Uint8Array,
) {
  const fps = { ...input.fps };
  const { durationFrames } = input;
  assertFrameCount(durationFrames, "durationFrames", 1);
  const audio = parseAudio(input.audio, fps, durationFrames);
  const timeline = audioTimeline({ fps, durationFrames, audio });
  const at = (frame: number) => audioSampleAtFrame(frame, fps);
  const waves = new Map<string, ReturnType<typeof readWave>>();
  const tracks = audio.map((clip, index) => {
    const {
      id,
      startFrame,
      endFrame,
      source,
      gain = source.kind === "wav" ? 1 : 0.2,
      pan = 0,
    } = clip;
    const { startSample: start, endSample: end } = timeline.clips[index]!;
    const length = end - start;
    let read: (sample: number, channel: 0 | 1) => number;
    switch (source.kind) {
      case "wav": {
        const { path, startSample = 0 } = source;
        if (!resolveWave) throw new TypeError("Missing WAV resource " + path);
        let file = waves.get(path);
        if (!file) {
          try {
            file = readWave(resolveWave(path));
          } catch (error) {
            throw new Error(
              "Audio clip " + id + " (" + path + "): " + String(error),
              { cause: error },
            );
          }
          waves.set(path, file);
        }
        if (startSample > file.samples - length)
          throw new RangeError(
            "Audio clip " +
              id +
              " exceeds " +
              path +
              " (" +
              file.samples +
              " samples)",
          );
        read = (sample, channel) => file.read(sample + startSample, channel);
        break;
      }
      case "noise": {
        const seed = frameRandom(0, source.seed) * 4294967296;
        read = (sample) => noise(seed, sample);
        break;
      }
      case "tone": {
        const { frequency, endFrequency = frequency } = source;
        // Integrate the frequency ramp instead of multiplying instantaneous
        // frequency by time (which would double the requested sweep).
        const slope = (endFrequency - frequency) / (2 * length);
        read = (sample) =>
          Math.sin(
            (2 * Math.PI * sample * (frequency + slope * sample)) /
              audioSampleRate,
          );
        break;
      }
    }
    return {
      start,
      end,
      read,
      stereo: source.kind === "wav",
      left: gain * Math.min(1, 1 - pan),
      right: gain * Math.min(1, 1 + pan),
      attack: at(startFrame + (clip.fadeInFrames ?? 0)) - start,
      release: end - at(endFrame - (clip.fadeOutFrames ?? 0)),
    };
  });
  function mix(start: number, end: number) {
    assertFrameCount(start, "startSample");
    assertFrameCount(end, "endSample", start + 1);
    if (end > timeline.samples || end - start > blockLimit)
      throw new RangeError(
        "Mix range exceeds the project or the block limit of " + blockLimit,
      );
    const raw = new Float64Array((end - start) * 2);
    for (const track of tracks) {
      const until = Math.min(end, track.end);
      for (
        let sample = Math.max(start, track.start);
        sample < until;
        sample++
      ) {
        const local = sample - track.start;
        const remaining = track.end - 1 - sample;
        const envelope =
          local < track.attack
            ? local / track.attack
            : remaining < track.release
              ? remaining / track.release
              : 1;
        const left = track.read(local, 0);
        const right = track.stereo ? track.read(local, 1) : left;
        const k = (sample - start) * 2;
        raw[k] = raw[k]! + left * envelope * track.left;
        raw[k + 1] = raw[k + 1]! + right * envelope * track.right;
      }
    }
    const pcm = new Int16Array(raw.length);
    let peakBeforeClipping = 0;
    let peakSample = start;
    let firstClippedSample: number | undefined;
    let clippedSamples = 0;
    let maximum = 0;
    let sumSquares = 0;
    for (let i = 0; i < raw.length; i++) {
      const value = raw[i]!;
      if (Math.abs(value) > peakBeforeClipping) {
        peakBeforeClipping = Math.abs(value);
        peakSample = start + Math.floor(i / 2);
      }
      const quantized = Math.round(value * 32768);
      const limited = Math.max(-32768, Math.min(32767, quantized));
      if (limited !== quantized) {
        clippedSamples++;
        firstClippedSample ??= start + Math.floor(i / 2);
      }
      pcm[i] = limited;
      maximum = Math.max(maximum, Math.abs(limited));
      sumSquares += limited * limited;
    }
    return {
      pcm,
      peakBeforeClipping,
      clippedSamples,
      peakSample,
      ...(firstClippedSample !== undefined && { firstClippedSample }),
      peak: maximum / 32768,
      sumSquares,
    };
  }
  function frame(globalFrame: number): FrameAudio {
    assertFrameCount(globalFrame, "globalFrame");
    if (globalFrame >= durationFrames)
      throw new RangeError("Audio frame exceeds duration");
    const startSample = at(globalFrame),
      endSample = at(globalFrame + 1);
    let peak = 0;
    let squares = 0;
    for (let pos = startSample; pos < endSample; pos += blockLimit) {
      const block = mix(pos, Math.min(endSample, pos + blockLimit));
      peak = Math.max(peak, block.peak);
      squares += block.sumSquares;
    }
    const cues = audio
      .filter(
        (clip) => globalFrame >= clip.startFrame && globalFrame < clip.endFrame,
      )
      .map(({ id, startFrame, endFrame }) =>
        Object.freeze({
          id,
          frame: globalFrame - startFrame,
          durationFrames: endFrame - startFrame,
        }),
      );
    return Object.freeze({
      globalFrame,
      startSample,
      endSample,
      peak,
      rms: Math.sqrt(squares / ((endSample - startSample) * 2)) / 32768,
      cues: Object.freeze(cues),
    });
  }
  return { samples: timeline.samples, blockLimit, mix, frame };
}

export type AudioMixer = ReturnType<typeof createAudioMixer>;
