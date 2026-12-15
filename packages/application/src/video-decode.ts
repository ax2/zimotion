import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { waveHeader } from "../../browser/src/audio.js";
import { readWave } from "../../core/src/pcm.js";
import type { Fps } from "../../core/src/clock.js";
import { integer } from "../../core/src/validation.js";

interface DecodeOptions {
  readonly start?: number;
  readonly end?: number;
  readonly width?: number;
  readonly audio?: boolean;
  readonly ffmpeg?: string;
  readonly signal?: AbortSignal;
}
const exec = promisify(execFile);
const maxPngBytes = 256 * 1024 * 1024;
const maxPixels = 10 * 1024 * 1024;
const packetLimit = 150000;

function ratio(a: string, b: string): Fps {
  return {
    numerator: integer(Number(a), "time base numerator"),
    denominator: integer(Number(b), "time base denominator"),
  };
}

function validateSize(width: number, height: number) {
  if (
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192 ||
    width * height > maxPixels
  )
    throw new RangeError("Unsupported video dimensions");
}

export function packetTimeline(log: string) {
  const text = log.replaceAll("\r", "");
  const base = /^#tb 0:\s+(\d+)\/(\d+)$/mu.exec(text);
  const size = /^#dimensions 0:\s+(\d+)x(\d+)$/mu.exec(text);
  const sar = /^#sar 0:\s+(\d+)\/(\d+)$/mu.exec(text);
  const codec = /^#codec_id 0:\s+(\w+)$/mu.exec(text)?.[1];
  if (
    !base ||
    !size ||
    !codec ||
    !["h264", "hevc", "vp8", "vp9", "av1", "mpeg4", "prores"].includes(codec) ||
    !/^#media_type 0:\s+video$/mu.test(text)
  )
    throw new TypeError(
      "Expected a supported video stream with a presentation clock",
    );
  if (sar && Number(sar[1]) !== 0 && sar[1] !== sar[2])
    throw new TypeError("Use a video with square pixels");
  const timeBase = ratio(base[1]!, base[2]!);
  const width = Number(size[1]),
    height = Number(size[2]);
  validateSize(width, height);
  const packets: { pts: number; duration: number }[] = [];
  for (const line of text.trim().split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const data = /^\s*0,\s*-?\d+,\s*(-?\d+),\s*(\d+),/u.exec(line);
    if (!data) throw new TypeError("Cannot read the video packet clock");
    packets.push({
      pts: integer(Number(data[1]), "packet PTS", -Number.MAX_SAFE_INTEGER),
      duration: integer(Number(data[2]), "packet length", 0),
    });
  }
  if (!packets.length || packets.length > packetLimit)
    throw new RangeError("Expected 1–150000 video packets");
  packets.sort((a, b) => a.pts - b.pts);
  for (let i = 1; i < packets.length; i++)
    if (packets[i]!.pts === packets[i - 1]!.pts)
      throw new Error("Duplicate video presentation times");
  return { codec, width, height, timeBase, packets };
}

export function sampleOrdinals(size: number, frames?: readonly number[]) {
  integer(size, "video frame count");
  if (frames === undefined) {
    const n = Math.min(9, size);
    return Array.from({ length: n }, (_, i) =>
      Math.round((i * (size - 1)) / Math.max(1, n - 1)),
    );
  }
  if (
    !Array.isArray(frames) ||
    !frames.length ||
    frames.length > 24 ||
    new Set(frames).size !== frames.length
  )
    throw new TypeError("Use 1–24 distinct frame ordinals");
  const result = Array.from(frames, (item) =>
    integer(item, "source frame", 0),
  ).sort((a, b) => a - b);
  if (result.at(-1)! >= size)
    throw new RangeError("Use source frames in [0, " + size + ")");
  return result;
}

function endTime(
  packets: ReturnType<typeof packetTimeline>["packets"],
  end: number,
) {
  const last = packets[end - 1]!;
  const endPts = packets[end]?.pts ?? last.pts + last.duration;
  if (!Number.isSafeInteger(endPts) || endPts <= last.pts)
    throw new Error("Cannot determine the final frame duration");
  return endPts;
}

export function videoSegment(
  stream: ReturnType<typeof packetTimeline>,
  options: DecodeOptions,
) {
  const { packets, timeBase } = stream;
  const start = integer(
    options.start === undefined ? 0 : options.start,
    "video start",
    0,
  );
  const end = integer(
    options.end === undefined ? packets.length : options.end,
    "video end",
  );
  if (start >= end || end > packets.length || end - start > 600)
    throw new RangeError(
      "Select 1–600 display frames within [0, " + packets.length + ")",
    );
  const endPts = endTime(packets, end);
  return {
    start,
    end,
    timeBase,
    pts: packets.slice(start, end).map((frame) => frame.pts),
    endPts,
  };
}

type Segment = ReturnType<typeof videoSegment> & {
  ordinals?: readonly number[];
};

// The showinfo RGB plane checksum is Adler-32 with a zero initial sum.
// Read RGB in raster order and skip opaque alpha introduced by PNG decoding.
function checksum(data: Buffer) {
  let a = 0,
    b = 0;
  for (let i = 0; i < data.length; i += 4) {
    a += data[i]!;
    b += a;
    a += data[i + 1]!;
    b += a;
    a += data[i + 2]!;
    b += a;
    if ((i & 4095) === 4092) {
      a %= 65521;
      b %= 65521;
    }
  }
  return (b % 65521) * 65536 + (a % 65521);
}

function packetImage(bytes: Buffer, start: number) {
  if (
    bytes.toString("hex", start, start + 8) !== "89504e470d0a1a0a" ||
    bytes.toString("ascii", start + 12, start + 16) !== "IHDR" ||
    bytes[start + 24] !== 8 ||
    bytes[start + 25] !== 2
  )
    throw new TypeError("Expected an intact 8-bit RGB PNG from the decoder");
  const width = bytes.readUInt32BE(start + 16),
    height = bytes.readUInt32BE(start + 20);
  validateSize(width, height);
  for (let pos = start + 8; pos + 12 <= bytes.length; ) {
    const kind = bytes.toString("latin1", pos + 4, pos + 8);
    const length = bytes.readUInt32BE(pos);
    pos += 12 + length;
    if (pos > bytes.length) break;
    if (kind === "IEND" && !length)
      return { width, height, bytes: bytes.subarray(start, pos) };
  }
  throw new Error("Incomplete video frame from the decoder");
}

export function verifyFrames(bytes: Buffer, log: string, selected: Segment) {
  const lines = log
    .split(/\r?\n/u)
    .filter((line) => /^\[Parsed_showinfo_\d+ @ [^\]]+\]/u.test(line));
  const config = lines.filter((line) => line.includes("config in time_base:"));
  const rate = /time_base:\s*(\d+)\/(\d+)/u.exec(config[0] ?? "");
  if (!rate || config.length !== 1)
    throw new Error("Missing or changing decoder time base");
  const timeBase = ratio(rate[1]!, rate[2]!);
  const pictures = lines.filter((line) => /\]\s+n:\s*\d+\s+pts:/u.test(line));
  if (pictures.length !== selected.pts.length)
    throw new Error("Decoder frame count differs from selected packet count");
  let position = 0,
    width = 0,
    height = 0;
  const frames = pictures.map((line, i) => {
    const match =
      /\]\s+n:\s*(\d+)\s+pts:\s*(-?\d+)\s+.*?\bfmt:rgb24\s+.*?\bs:(\d+)x(\d+)\s+.*?\bchecksum:([a-fA-F0-9]{8})\s/u.exec(
        line,
      );
    const ordinal = selected.ordinals?.[i] ?? selected.start + i;
    const pts = selected.pts[i]!;
    if (
      !match ||
      Number(match[1]) !== i ||
      BigInt(match[2]!) *
        BigInt(timeBase.numerator) *
        BigInt(selected.timeBase.denominator) !==
        BigInt(pts) *
          BigInt(selected.timeBase.numerator) *
          BigInt(timeBase.denominator)
    )
      throw new Error(
        "Decoder presentation time mismatch at source frame " + ordinal,
      );
    const image = packetImage(bytes, position);
    position += image.bytes.length;
    if (i === 0) {
      width = image.width;
      height = image.height;
      if (width * height * pictures.length > 480000000)
        throw new RangeError(
          "Reduce the video width or duration to at most 480 million decoded pixels",
        );
    }
    if (
      width !== image.width ||
      height !== image.height ||
      width !== Number(match[3]) ||
      height !== Number(match[4])
    )
      throw new Error("Mismatched video dimensions at source frame " + ordinal);
    if (
      checksum(PNG.sync.read(image.bytes).data) !==
      Number.parseInt(match[5]!, 16)
    )
      throw new Error(
        "Decoder RGB checksum mismatch at source frame " + ordinal,
      );
    return { pts, bytes: image.bytes };
  });
  if (position !== bytes.length)
    throw new Error("Unexpected trailing frame data");
  return { width, height, frames };
}

function audioTime(pts: number, base: Fps) {
  const denominator = BigInt(base.denominator);
  const sample = BigInt(pts) * BigInt(base.numerator) * 48000n;
  const magnitude = Number(
    ((sample < 0n ? -sample : sample) + denominator / 2n) / denominator,
  );
  if (!Number.isSafeInteger(magnitude))
    throw new RangeError("Audio time exceeds sample precision");
  return sample < 0n ? -magnitude : magnitude;
}

export async function decodeVideo(
  bytes: Buffer,
  container: "mov" | "matroska",
  options: DecodeOptions,
  preview?: { frames?: readonly number[] },
) {
  options.signal?.throwIfAborted();
  const width =
    options.width === undefined ? undefined : integer(options.width, "width");
  if (width !== undefined && width > 8192)
    throw new RangeError("Use a width in [1,8192]");
  if (options.audio !== undefined && typeof options.audio !== "boolean")
    throw new TypeError("Expected boolean audio option");
  const dir = await mkdtemp(join(tmpdir(), "zimotion-video-"));
  try {
    const file = join(dir, container === "mov" ? "source.mp4" : "source.webm");
    await writeFile(file, bytes, { flag: "wx" });
    const run = (args: string[], maxBuffer = 16 * 1024 * 1024) =>
      exec(options.ffmpeg ?? "ffmpeg", args, {
        windowsHide: true,
        timeout: 120000,
        encoding: "buffer",
        maxBuffer,
        ...(options.signal && { signal: options.signal }),
      });
    const common = [
      "-nostdin",
      "-n",
      "-hide_banner",
      "-v",
      "error",
      "-nostats",
      "-xerror",
      "-copyts",
      "-protocol_whitelist",
      "file",
      "-f",
      container,
      ...(container === "mov" ? ["-enable_drefs", "0"] : []),
      "-i",
      file,
    ];
    const version = (await run(["-version"])).stdout
      .toString()
      .match(/^ffmpeg version (\S+)/u)?.[1];
    if (!version) throw new Error("Could not identify the FFmpeg version");
    const video = [
      ...common,
      "-map",
      "0:V:0",
      "-an",
      "-sn",
      "-dn",
      "-map_metadata",
      "-1",
      "-map_chapters",
      "-1",
    ];
    const report = await run([
      ...video,
      "-c:v",
      "copy",
      "-copytb",
      "1",
      "-avoid_negative_ts",
      "disabled",
      "-frames:v",
      String(packetLimit + 1),
      "-f",
      "framecrc",
      "pipe:1",
    ]);
    const stream = packetTimeline(report.stdout.toString("utf8"));
    const ordinals = preview
      ? sampleOrdinals(stream.packets.length, preview.frames)
      : undefined;
    const selected = ordinals
      ? {
          start: ordinals[0]!,
          end: ordinals.at(-1)! + 1,
          ordinals,
          timeBase: stream.timeBase,
          endPts: endTime(stream.packets, stream.packets.length),
          pts: ordinals.map((i) => stream.packets[i]!.pts),
        }
      : videoSegment(stream, options);
    const scale = preview
      ? [
          "scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease:flags=lanczos",
        ]
      : width === undefined
        ? []
        : ["scale=w='min(" + width + ",iw)':h=-1:flags=lanczos"];
    const filters = [
      ordinals
        ? "select='" + ordinals.map((n) => "eq(n," + n + ")").join("+") + "'"
        : "trim=start_frame=" + selected.start + ":end_frame=" + selected.end,
      ...scale,
      "setsar=1",
      "format=rgb24",
      "showinfo",
    ];
    const { stdout, stderr } = await run(
      [
        ...video,
        "-loglevel",
        "info",
        "-vf",
        filters.join(","),
        "-vsync",
        "passthrough",
        "-threads:v",
        "1",
        "-c:v",
        "png",
        "-compression_level",
        "3",
        "-frames:v",
        String(selected.pts.length),
        "-f",
        "image2pipe",
        "pipe:1",
      ],
      maxPngBytes,
    );
    const decoded = verifyFrames(stdout, stderr.toString("utf8"), selected);
    options.signal?.throwIfAborted();
    let audio: { samples: number; bytes: Buffer } | undefined;
    if (options.audio) {
      const start = audioTime(selected.pts[0]!, selected.timeBase);
      const samples = audioTime(selected.endPts, selected.timeBase) - start;
      if (samples < 1 || samples > 48000 * 120)
        throw new RangeError(
          "Choose a segment of at most 120 seconds for audio extraction",
        );

      const filter =
        "aresample=48000:async=1:first_pts=" +
        start +
        ",apad=whole_len=" +
        samples +
        ",atrim=end_sample=" +
        samples +
        ",asetpts=PTS-STARTPTS";
      const { stdout: pcm } = await run(
        [
          ...common,
          "-map",
          "0:a:0",
          "-vn",
          "-sn",
          "-dn",
          "-map_metadata",
          "-1",
          "-map_chapters",
          "-1",
          "-af",
          filter,
          "-bitexact",
          "-ac",
          "2",
          "-ar",
          "48000",
          "-c:a",
          "pcm_s16le",
          "-f",
          "s16le",
          "pipe:1",
        ],
        Math.max(samples * 4, 64 * 1024),
      );
      if (pcm.length !== samples * 4)
        throw new Error("Incorrect length for decoded PCM data");
      const data = Buffer.concat([waveHeader(samples), pcm]);
      const wave = readWave(data);
      if (wave.channels !== 2 || wave.samples !== samples)
        throw new Error("Incorrect number of samples in video soundtrack");
      audio = { samples, bytes: data };
    }
    return {
      ...decoded,
      version,
      codec: stream.codec,
      sourceFrames: stream.packets.length,
      sourceWidth: stream.width,
      sourceHeight: stream.height,
      streamStart: stream.packets[0]!.pts,
      streamEnd: preview ? selected.endPts : undefined,
      ordinals,
      firstFrame: selected.start,
      endPts: selected.endPts,
      timeBase: stream.timeBase,
      ...(audio && { audio }),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
