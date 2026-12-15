import { createHash } from "node:crypto";
import { extname } from "node:path";
import { PNG } from "pngjs";
import { contactSheet } from "./thumbnail.js";
import {
  isProjectFilePath,
  parseAssetManifest,
  type ProjectAsset,
} from "../../core/src/assets.js";
import { parseVideoIndex, videoFrameCount } from "../../core/src/video.js";
import { decodeVideo } from "./video-decode.js";
import {
  readAssetFile,
  completeFrames,
  addLicenseNotice,
  validateCredits,
  type ImportAssetOptions,
} from "./import-asset.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, publishFile } from "./files.js";
import { authoredProject } from "./revision.js";
import { publishSources } from "./source-export.js";

export interface ImportVideoOptions
  extends Omit<ImportAssetOptions, "convert"> {
  /** Half-open source frame ordinals, in display order. */
  readonly start?: number;
  readonly inputSha256?: string;
  readonly end?: number;
  readonly width?: number;
  readonly audio?: boolean;
}

function invalid(message: string, cause?: unknown): never {
  throw new AuthoringError(
    "VIDEO_IMPORT",
    "input",
    message,
    "Choose a permitted local MP4, MOV or WebM clip with distinct timestamps. Select at most 600 source frames using start and end. Reduce width or the range for large clips. Request audio only for a source with sound.",
    { cause },
  );
}
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const json = (value: unknown) =>
  Buffer.from(JSON.stringify(value, null, 2) + "\n");

export interface InspectVideoOptions
  extends Pick<ImportVideoOptions, "inputSha256" | "ffmpeg" | "signal"> {
  readonly frames?: readonly number[];
}

async function readVideo(
  input: string,
  options: Pick<
    ImportVideoOptions,
    "inputSha256" | "ffmpeg" | "signal" | "start" | "end" | "width" | "audio"
  >,
  preview?: { frames?: readonly number[] },
) {
  options.signal?.throwIfAborted();
  const extension = extname(input).toLowerCase();
  if (![".mp4", ".mov", ".webm"].includes(extension))
    invalid("Unsupported local video container");
  const raw = await readAssetFile(input),
    container = extension === ".webm" ? "matroska" : "mov";
  if (
    container === "mov"
      ? !["ftyp", "moov", "mdat", "free", "wide"].includes(
          raw.toString("latin1", 4, 8),
        )
      : raw.toString("hex", 0, 4) !== "1a45dfa3"
  )
    invalid("The container header does not match its extension");
  const inputSha256 = sha(raw);
  if (options.inputSha256 !== undefined && options.inputSha256 !== inputSha256)
    throw new AuthoringError(
      "VIDEO_STALE",
      "inputSha256",
      "The selected footage changed",
      "Review the current source file using video-info and select the segment again.",
    );
  let decoded: Awaited<ReturnType<typeof decodeVideo>>;
  try {
    decoded = await decodeVideo(raw, container, options, preview);
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof Error && "cmd" in error) {
      if ("code" in error && error.code === "ENOENT")
        invalid("FFmpeg is not available. Set ZIMOTION_FFMPEG.", error);
      if ("code" in error && error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
        invalid("Decoder output exceeded the size budget", error);
      const reason =
        "stderr" in error
          ? String(error.stderr).trim().split(/\r?\n/u).at(-1)?.slice(0, 240)
          : undefined;
      invalid(
        "FFmpeg could not decode the selected stream" +
          (reason ? ": " + reason : ""),
        error,
      );
    }
    invalid(String(error), error);
  }

  return { inputSha256, decoded };
}

export async function inspectVideo(
  input: string,
  output: string,
  options: InspectVideoOptions = {},
) {
  if (extname(output).toLowerCase() !== ".png")
    invalid("Use a new PNG filename for the video contact sheet");
  const { decoded, inputSha256 } = await readVideo(
    input,
    { ...options, audio: false },
    options.frames === undefined ? {} : { frames: options.frames },
  );
  const {
    sourceWidth,
    sourceHeight,
    sourceFrames,
    version,
    codec,
    timeBase,
    streamStart,
    streamEnd,
    ordinals,
  } = decoded;
  if (!ordinals || streamEnd === undefined)
    throw new Error("Missing video selection");
  const sheet = contactSheet(decoded.width, decoded.height, ordinals);
  const samples = decoded.frames.map(({ pts, bytes }, i) => {
    const frame = ordinals[i]!;
    sheet.add(frame, PNG.sync.read(bytes), false);
    return { frame, pts };
  });
  const png = sheet.png();
  options.signal?.throwIfAborted();
  const path = await publishFile(output, png);
  return {
    schemaVersion: 1 as const,
    inputSha256,
    ffmpeg: version,
    codec,
    sourceFrames,
    sourceWidth,
    sourceHeight,
    timeBase,
    firstPts: streamStart,
    endPts: streamEnd,
    samples,
    sheet: path,
    sheetSha256: sha(png),
  };
}

export async function importVideo(
  directory: string,
  input: string,
  destination: string,
  options: ImportVideoOptions,
) {
  options.signal?.throwIfAborted();
  assertOutputOutsideProject(directory, destination);
  const { id, source, license } = options;
  const folder = "assets/" + id + "/",
    path = folder + "video.json";
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(id) ||
    !isProjectFilePath(path)
  )
    invalid("Choose a portable video id");
  validateCredits(source, license);
  const { files, entries, baseSha256, names, project } = await authoredProject(
    directory,
    options.baseSha256,
  );
  const ids = new Set(entries.map((entry) => entry.id.toLowerCase()));
  if (
    ids.has(id.toLowerCase()) ||
    names.some(
      (name) =>
        name.toLowerCase().startsWith(folder.toLowerCase()) ||
        name.toLowerCase() === folder.slice(0, -1).toLowerCase(),
    )
  )
    invalid("Video id or folder is already in use: " + id);
  const credit = await addLicenseNotice(
    files,
    folder,
    license,
    options.licenseFile,
  );
  const { decoded, inputSha256 } = await readVideo(input, options);
  const assets: ProjectAsset[] = [];
  let total = 0;
  function add(
    key: string,
    name: string,
    mimeType: string,
    data: Buffer,
    digest = sha(data),
  ) {
    if (ids.has(key.toLowerCase()))
      invalid("Asset id is already in use: " + key);
    ids.add(key.toLowerCase());
    const asset = {
      id: key,
      path: name,
      mimeType,
      sha256: digest,
      source,
      license: credit,
    };
    files.set(name, data);
    assets.push(asset);
    total += data.length;
    return asset;
  }
  const unique = new Map<string, string>();
  const frames = decoded.frames.map(({ pts, bytes }, i) => {
    const hash = sha(bytes);
    let name = unique.get(hash);
    if (!name) {
      name = folder + "frame-" + String(i).padStart(4, "0") + ".png";
      unique.set(hash, name);
      add(id + "-frame-" + i, name, "image/png", bytes, hash);
    }
    return { pts, path: name };
  });
  const audio = decoded.audio && {
    samples: decoded.audio.samples,
    path: add(
      id + "-audio",
      folder + "sound.wav",
      "audio/wav",
      decoded.audio.bytes,
    ).path,
  };
  const {
    width,
    height,
    firstFrame,
    timeBase,
    endPts,
    sourceFrames,
    codec,
    version,
  } = decoded;
  const index = parseVideoIndex({
    schemaVersion: 1,
    inputSha256,
    width,
    height,
    firstFrame,
    timeBase,
    endPts,
    frames,
    ...(audio && { audio }),
  });
  const projectFrames = videoFrameCount(index, project.fps);
  const sound = audio && {
    ...audio,
    frames: completeFrames(audio.samples, project.fps, project.durationFrames),
  };
  const asset = add(id, path, "application/json", json(index));
  files.set(
    "assets/manifest.json",
    json(
      parseAssetManifest({ schemaVersion: 1, assets: [...entries, ...assets] }),
    ),
  );
  options.signal?.throwIfAborted();
  const result = await publishSources(
    destination,
    files,
    false,
    undefined,
    undefined,
    options.signal,
  );
  return {
    ...result,
    baseSha256,
    asset,
    inputSha256,
    codec,
    ffmpeg: version,
    sourceFrames,
    width,
    height,
    firstFrame,
    frames: frames.length,
    uniqueImages: unique.size,
    timeBase,
    firstPts: frames[0]!.pts,
    endPts,
    projectFrames,
    ...(sound && { audio: sound }),
    bytes: total,
  };
}
