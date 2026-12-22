import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { promisify } from "node:util";
import {
  isProjectFilePath,
  parseAssetManifest,
} from "../../core/src/assets.js";
import { audioSampleAtFrame, audioSampleRate } from "../../core/src/audio.js";
import type { Fps } from "../../core/src/clock.js";
import { readWave } from "../../core/src/pcm.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, parseJson } from "./files.js";
import { authoredProject } from "./revision.js";
import { publishSources } from "./source-export.js";

export interface ImportAssetOptions {
  readonly id: string;
  readonly source: string;
  readonly license: string;
  readonly licenseFile?: string;
  readonly baseSha256?: string;
  readonly convert?: boolean;
  readonly ffmpeg?: string;
  readonly signal?: AbortSignal;
}

const formats = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["woff", "font/woff"],
  ["woff2", "font/woff2"],
  ["ttf", "font/ttf"],
  ["otf", "font/otf"],
  ["json", "application/json"],
  ["wav", "audio/wav"],
]);
const maxBytes = 256 * 1024 * 1024;
const manifest = "assets/manifest.json";
const run = promisify(execFile);
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function invalid(message: string): never {
  throw new AuthoringError(
    "ASSET_IMPORT",
    "input",
    message,
    "Use a supported local still, font, JSON or 48 kHz PCM16 WAV, with a unique id, source and license. Use --convert for WAV, MP3 or FLAC.",
  );
}

export async function readAssetFile(file: string) {
  const info = await lstat(file);
  if (!info.isFile() || !info.size || info.size > maxBytes)
    invalid("Expected a regular file of 1 byte to 256 MiB");
  const bytes = await readFile(file);
  if (bytes.length !== info.size) invalid("Asset changed during import");
  return bytes;
}

// Only a caller-selected audio container is accepted. The demuxer receives
// a private copy with a fixed name, no URL, playlists, or additional inputs.
export async function convertAudio(
  bytes: Buffer,
  format: string,
  options: Pick<ImportAssetOptions, "ffmpeg" | "signal">,
) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-audio-"));
  try {
    const original = join(root, "original." + format),
      wave = join(root, "audio.wav");
    await writeFile(original, bytes, { flag: "wx" });
    await run(
      options.ffmpeg ?? "ffmpeg",
      [
        "-hide_banner",
        "-v",
        "error",
        "-nostdin",
        "-n",
        "-xerror",
        "-protocol_whitelist",
        "file",
        "-f",
        format,
        "-i",
        original,
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-bitexact",
        "-c:a",
        "pcm_s16le",
        "-ar",
        String(audioSampleRate),
        "-ac",
        "2",
        "-fs",
        String(maxBytes + 65536),
        "-f",
        "wav",
        wave,
      ],
      {
        windowsHide: true,
        timeout: 120000,
        ...(options.signal && { signal: options.signal }),
      },
    );
    return await readAssetFile(wave);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export function completeFrames(samples: number, fps: Fps, limit: number) {
  let low = 0,
    high = limit;
  while (low < high) {
    const mid = low + Math.ceil((high - low) / 2);
    if (audioSampleAtFrame(mid, fps) <= samples) low = mid;
    else high = mid - 1;
  }
  return low;
}

function validateStill(bytes: Buffer, webp: boolean) {
  if (webp) {
    if (
      bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.toString("latin1", 8, 12) !== "WEBP" ||
      bytes.readUInt32LE(4) + 8 !== bytes.length
    )
      invalid("Invalid WebP container");
  } else if (
    bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
    bytes.toString("latin1", 12, 16) !== "IHDR" ||
    bytes.readUInt32BE(8) !== 13
  )
    invalid("Invalid PNG header");
  let picture = false;
  for (let at = webp ? 12 : 8; at < bytes.length; ) {
    const overhead = webp ? 8 : 12;
    if (at + overhead > bytes.length) invalid("Invalid image chunk");
    const length = webp ? bytes.readUInt32LE(at + 4) : bytes.readUInt32BE(at);
    const code = at + (webp ? 0 : 4);
    const name = bytes.toString("latin1", code, code + 4);
    if (
      ["acTL", "fcTL", "fdAT", "ANIM", "ANMF"].includes(name) ||
      (name === "VP8X" && (bytes[at + 8] ?? 0) & 2)
    )
      invalid("Use a static image or render the animation by frame");
    if (webp ? name === "VP8 " || name === "VP8L" : name === "IDAT")
      picture = true;
    at += overhead + length + (webp ? length & 1 : 0);
    if (at > bytes.length) invalid("Truncated still");
  }
  if (!picture) invalid("Image has no picture data");
}

function inspect(bytes: Buffer, ext: string, fps: Fps, duration: number) {
  const magic = bytes.toString("latin1", 0, 4);
  switch (ext) {
    case "wav": {
      const { samples, channels } = readWave(bytes);
      return {
        audio: {
          sampleRate: audioSampleRate,
          channels,
          samples,
          frames: completeFrames(samples, fps, duration),
        },
      };
    }
    case "png":
    case "webp":
      validateStill(bytes, ext === "webp");
      break;
    case "jpg":
    case "jpeg":
      if (bytes.toString("hex", 0, 3) !== "ffd8ff")
        invalid("Invalid JPEG header");
      break;
    case "woff":
    case "woff2":
      if (
        magic !== (ext === "woff" ? "wOFF" : "wOF2") ||
        bytes.length < (ext === "woff" ? 44 : 48) ||
        bytes.readUInt32BE(8) !== bytes.length
      )
        invalid("Invalid web font header");
      break;
    case "otf":
    case "ttf":
      if (
        bytes.length < 12 ||
        !(
          magic === "OTTO" ||
          magic === "true" ||
          bytes.readUInt32BE(0) === 0x10000
        )
      )
        invalid("Invalid font header");
      break;
    case "json":
      parseJson(bytes, "input");
      break;
    default:
      invalid("Unsupported asset format");
  }
  return {};
}

export function validateCredits(source: string, license: string) {
  for (const label of [source, license])
    if (typeof label !== "string" || !label.trim() || [...label].length > 1024)
      invalid("Supply a source and license of at most 1024 characters");
}

export async function addLicenseNotice(
  files: Map<string, Buffer>,
  folder: string,
  license: string,
  licenseFile?: string,
) {
  let credit = license;
  if (licenseFile !== undefined) {
    if (!/\.(?:txt|md)$/iu.test(licenseFile))
      invalid("Use a UTF-8 text license in .txt or .md format");
    const notice = await readAssetFile(licenseFile);
    if (
      notice.length > 256 * 1024 ||
      notice.includes(0) ||
      !new TextDecoder("utf-8", { fatal: true }).decode(notice).trim()
    )
      invalid("Use a nonempty UTF-8 license up to 256 KiB");
    const sidecar = folder + "LICENSE.txt";
    files.set(sidecar, notice);
    credit += " (see " + sidecar + ")";
  }
  return credit;
}

export async function importAsset(
  directory: string,
  input: string,
  destination: string,
  options: ImportAssetOptions,
) {
  options.signal?.throwIfAborted();
  assertOutputOutsideProject(directory, destination);
  const { id, source, license, convert = false } = options;
  const original = extname(input).slice(1).toLowerCase();
  if (
    typeof convert !== "boolean" ||
    (convert && !["mp3", "wav", "flac"].includes(original))
  )
    invalid("Only WAV, MP3 and FLAC can be converted");
  const ext = convert ? "wav" : original,
    mimeType = formats.get(ext);
  const folder =
    options.licenseFile === undefined ? "assets/" : "assets/" + id + "/";
  const path = folder + id + "." + ext;
  if (
    !mimeType ||
    typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(id) ||
    !isProjectFilePath(path) ||
    path.toLowerCase() === manifest
  )
    invalid("Unsupported format or nonportable asset id");
  validateCredits(source, license);
  const { files, names, project, entries, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  if (
    names.some(
      (name) =>
        name.toLowerCase() === path.toLowerCase() ||
        (options.licenseFile !== undefined &&
          name.toLowerCase().startsWith(folder.toLowerCase())),
    ) ||
    entries.some((entry) => entry.id.toLowerCase() === id.toLowerCase())
  )
    invalid("Asset id or path is already in use: " + id);
  const credit = await addLicenseNotice(
    files,
    folder,
    license,
    options.licenseFile,
  );
  const raw = await readAssetFile(input);
  const bytes = convert ? await convertAudio(raw, original, options) : raw;
  options.signal?.throwIfAborted();
  const details = inspect(bytes, ext, project.fps, project.durationFrames);
  const asset = {
    id,
    path,
    mimeType,
    source,
    license: credit,
    sha256: sha(bytes),
  };
  const list = parseAssetManifest({
    schemaVersion: 1,
    assets: [...entries, asset],
  });
  files.set(path, bytes);
  files.set(manifest, Buffer.from(JSON.stringify(list, null, 2) + "\n"));
  const result = await publishSources(destination, files, false);
  return {
    ...result,
    baseSha256,
    asset,
    bytes: bytes.length,
    inputSha256: convert ? sha(raw) : asset.sha256,
    ...details,
  };
}
