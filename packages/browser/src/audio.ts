import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resourceUrl } from "../../core/src/assets.js";
import { audioSampleRate } from "../../core/src/audio.js";
import { createAudioMixer, type AudioMixer } from "../../core/src/pcm.js";
import type { Project } from "../../core/src/project.js";
import type { Resources } from "./renderer.js";

export function mixerFor(
  project: Project,
  resources: Resources,
): AudioMixer | undefined {
  if (project.schemaVersion !== 2 || !project.audio) return;
  return createAudioMixer({ ...project, audio: project.audio }, (path) => {
    const resource = resources.get(resourceUrl(path));
    if (
      !resource ||
      resource.contentType !== "audio/wav" ||
      typeof resource.body === "string"
    )
      throw new TypeError(
        "Declare " + path + " as audio/wav in assets/manifest.json",
      );
    return resource.body;
  });
}

export function pcmBytes(pcm: Int16Array) {
  const bytes = Buffer.allocUnsafe(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) bytes.writeInt16LE(pcm[i]!, i * 2);
  return bytes;
}

export function waveHeader(samples: number) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + samples * 4, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(audioSampleRate, 24);
  header.writeUInt32LE(audioSampleRate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples * 4, 40);
  return header;
}

// Destination is a private staging file. The caller publishes it only after
// completion. Never hold the whole mixed track in memory.
export async function writeWave(
  mixer: AudioMixer,
  file: string,
  startSample = 0,
  endSample = mixer.samples,
  signal?: AbortSignal,
) {
  if (
    !Number.isSafeInteger(startSample) ||
    !Number.isSafeInteger(endSample) ||
    startSample < 0 ||
    endSample <= startSample ||
    endSample > mixer.samples
  )
    throw new RangeError("Invalid WAV output range");
  const samples = endSample - startSample;
  const hash = createHash("sha256");
  let peakBeforeClipping = 0;
  let clippedSamples = 0;
  async function* chunks() {
    yield waveHeader(samples);
    for (let pos = startSample; pos < endSample; pos += mixer.blockLimit) {
      signal?.throwIfAborted();
      const block = mixer.mix(pos, Math.min(pos + mixer.blockLimit, endSample));
      const buffer = pcmBytes(block.pcm);
      hash.update(buffer);
      peakBeforeClipping = Math.max(
        peakBeforeClipping,
        block.peakBeforeClipping,
      );
      clippedSamples += block.clippedSamples;
      yield buffer;
    }
  }
  signal?.throwIfAborted();
  await writeFile(file, chunks(), { flag: "wx", ...(signal && { signal }) });
  return {
    sampleRate: audioSampleRate,
    channels: 2 as const,
    samples,
    pcmSha256: hash.digest("hex"),
    peakBeforeClipping,
    clippedSamples,
  };
}
