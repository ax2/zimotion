import { audioSampleRate } from "../../core/src/audio.js";

// framecrc reports the AAC packets in stream 1 of the MP4 and the signed
// PCM samples in stream 0 of the separate audio-only decode.
function measure(report: string, decoded: boolean) {
  const stream = decoded ? 0 : 1;
  const lines = report.trim().split(/\r?\n/u);
  const has = (field: string, value: string | number) =>
    lines.includes("#" + field + " " + stream + ": " + value);
  if (
    !has("media_type", "audio") ||
    !has("codec_id", decoded ? "pcm_s16le" : "aac") ||
    !has("sample_rate", audioSampleRate) ||
    !has("tb", "1/" + audioSampleRate) ||
    !(has("channel_layout_name", "stereo") || has("channel_layout", 3))
  ) {
    throw new Error(
      "Expected a stereo 48000 Hz " + (decoded ? "PCM16" : "AAC") + " stream",
    );
  }
  let next = 0;
  let primingSamples = 0;
  let first = true;
  for (const line of lines) {
    if (line.startsWith("#") || (!decoded && /^\s*0,/u.test(line))) continue;
    const record = /^\s*(\d+),\s*(-?\d+),\s*(-?\d+),\s*(\d+),\s*(\d+),/u.exec(
      line,
    );
    if (!record || Number(record[1]) !== stream)
      throw new Error("Invalid audio packet report: " + line);
    const dts = Number(record[2]),
      pts = Number(record[3]),
      length = Number(record[4]),
      bytes = Number(record[5]);
    if (first && !decoded && pts < 0 && pts === -length) {
      primingSamples = length;
      next = pts;
    }
    if (
      dts !== pts ||
      pts !== next ||
      length < 1 ||
      length > 1024 ||
      bytes < 1 ||
      (decoded && bytes !== length * 4)
    )
      throw new Error(
        "Unexpected audio timestamp or packet length at sample " + pts,
      );
    first = false;
    next += length;
  }
  if (next <= 0) throw new Error("Audio has no playable samples");
  return { end: next, primingSamples };
}

export function validateAudioReports(
  packets: string,
  decoded: string,
  expected: number,
) {
  const encoded = measure(packets, false);
  const pcm = measure(decoded, true);
  // Older MP4 muxers use a 1 kHz movie timescale. Allow up to one
  // millisecond of container rounding. AAC-LC can pad its final block.
  const tick = audioSampleRate / 1000;
  if (
    Math.abs(encoded.end - expected) > tick ||
    pcm.end < expected - tick ||
    pcm.end > expected + 1023 + tick ||
    pcm.end < encoded.end - tick
  )
    throw new Error(
      "Audio duration mismatch: expected " +
        expected +
        ", encoded " +
        encoded.end +
        ", decoded " +
        pcm.end,
    );
  return {
    codec_name: "aac" as const,
    primingSamples: encoded.primingSamples,
    packetEndSample: encoded.end,
    decodedSamples: pcm.end,
  };
}
