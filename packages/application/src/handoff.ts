import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  open,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { ProgramInputs, ProjectOutput } from "../../core/src/clock.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, fileDigest } from "./files.js";
import { validateImage } from "./image.js";
import { jobSnapshotSha256, jobStatus, validJobId } from "./jobs.js";
import { matchStory } from "./narration.js";
import { productionSpecs } from "./production.js";
import { deliveryPage } from "./handoff-page.js";
import { selectSnapshot, type ProjectSnapshot } from "./project.js";
import { readDeliveryJson } from "./verify-handoff.js";
import { reviewInputsSha256 } from "./review-sampling.js";
import { authoredProject } from "./revision.js";
import { publishSources } from "./source-export.js";
import { parseStory, type Story } from "./story.js";
import { captionText } from "./subtitles.js";
import { videoEncoding } from "../../browser/src/video-encoding.js";

export interface HandoffOptions {
  readonly inputs?: ProgramInputs;
  readonly reportSha256?: string;
  /** Include all active source, declared assets, license files and actual inputs. */
  readonly editable?: boolean;
  /** Explicit opt-in. A Story also includes the original text. */
  readonly story?: Story;
  readonly captions?: readonly string[];
}

function invalid(location: string, message: string): never {
  throw new AuthoringError(
    "HANDOFF_INVALID",
    location,
    message,
    "Use the matching produce --check-proofs report and inputs. For videos, wait for every render job to succeed. Review the original files before retrying.",
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function digest(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
}

async function requireFolder(root: string, name: string) {
  const path = join(root, name);
  if (!(await lstat(path)).isDirectory())
    invalid(name, "Expected a local job directory without links");
  return path;
}

// Job status in production.json is a point-in-time observation. Re-read
// its result, including jobs that completed or resumed after produce exited.
// Never open a path supplied by a receipt, a progress file or a decision.
async function completedMovie(
  root: string,
  spec: ProjectOutput,
  job: unknown,
  proof: string,
  source: ProjectSnapshot,
) {
  if (!record(job) || !validJobId(job.id))
    invalid(spec.id, "Video proof has no render job");
  const output = await requireFolder(root, spec.id);
  const directory = await requireFolder(output, "job-" + job.id);
  const status = jobStatus(directory);
  const result = status.output;
  if (
    status.id !== job.id ||
    status.phase !== "succeeded" ||
    status.framesOnly ||
    status.crf !== job.crf ||
    status.cancelRequested ||
    !Number.isSafeInteger(status.attempt) ||
    status.attempt < 1 ||
    status.snapshotSha256 !== job.snapshotSha256 ||
    status.snapshotSha256 !==
      jobSnapshotSha256(
        selectSnapshot(source, { variant: spec.id }),
        status.crf,
      ) ||
    status.totalFrames !== source.project.durationFrames ||
    status.completed !== status.totalFrames ||
    !result?.stream ||
    result.stream.nb_read_frames !== status.totalFrames ||
    result.stream.width !== spec.width ||
    result.stream.height !== spec.height ||
    !digest(result.videoSha256)
  )
    invalid(spec.id, "Missing, incomplete or mismatched video job");
  if (result.proofSha256 !== proof)
    invalid(
      spec.id,
      "The encoded sequence does not match the reviewed proof frame",
    );
  const attempt = await requireFolder(directory, "attempt-" + status.attempt);
  const folder = await requireFolder(attempt, "result");
  return {
    path: join(folder, "render.mp4"),
    sha256: result.videoSha256,
    ...videoEncoding(status.crf, true),
  };
}

async function checkedOutputs(
  root: string,
  source: ProjectSnapshot,
  outputs: unknown,
) {
  if (!Array.isArray(outputs) || outputs.length < 1 || outputs.length > 16)
    invalid("outputs", "Expected 1–16 checked outputs");
  const list: unknown[] = outputs;
  const variants = list.map((v) => {
    if (!record(v) || typeof v.id !== "string")
      invalid("outputs", "Missing output ID");
    return v.id;
  });
  const specs = productionSpecs(source, { variants });
  const selected = [];
  for (const [i, spec] of specs.entries()) {
    const v = list[i];
    if (
      !record(v) ||
      v.kind !== spec.kind ||
      v.width !== spec.width ||
      v.height !== spec.height ||
      v.frame !== spec.frame ||
      !record(v.quality) ||
      !digest(v.quality.imageSha256) ||
      !Number.isSafeInteger(v.bytes) ||
      typeof v.bytes !== "number" ||
      v.bytes <= 0
    )
      invalid(
        spec.id,
        "Missing proof digest or mismatched output specification",
      );
    const sha256 = v.quality.imageSha256;
    const movie =
      spec.kind === "video"
        ? await completedMovie(root, spec, v.job, sha256, source)
        : undefined;
    selected.push({ spec, sha256, bytes: v.bytes, movie });
  }
  return selected;
}

async function copyVerified(
  path: string,
  dest: string,
  expected: string,
  bytes?: number,
) {
  const stat = await lstat(path);
  if (!stat.isFile() || (bytes !== undefined && stat.size !== bytes))
    invalid(path, "Missing or changed local media file");
  await copyFile(path, dest, constants.COPYFILE_EXCL);
  const info = await fileDigest(dest);
  if (info.sha256 !== expected)
    invalid(path, "Media bytes changed after production");
  return info;
}

async function checkHeader(path: string, spec: ProjectOutput) {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(24), 0, 24, 0);
    validateImage(buffer.subarray(0, bytesRead), spec.width, spec.height);
  } finally {
    await file.close();
  }
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export async function handoffProject(
  directory: string,
  report: string,
  destination: string,
  options: HandoffOptions = {},
) {
  const root = dirname(await realpath(report));
  const out = resolve(destination);
  assertOutputOutsideProject(directory, out);
  assertOutputOutsideProject(root, out);
  if (options.editable !== undefined && typeof options.editable !== "boolean")
    invalid("editable", "Expected a boolean");
  const ids = options.captions ?? [];
  if (
    !Array.isArray(ids) ||
    ids.length > 16 ||
    new Set(ids).size !== ids.length
  )
    invalid("captions", "Select distinct caption track IDs");
  const { data } = await readDeliveryJson(
    report,
    options.reportSha256,
    "production",
  );
  if (
    !record(data) ||
    data.schemaVersion !== 1 ||
    !digest(data.baseSha256) ||
    !digest(data.inputsSha256)
  )
    invalid("report", "Expected a production report with checked media");
  const author = await authoredProject(directory, data.baseSha256);
  const source = selectSnapshot(
    author.snapshot,
    options.inputs === undefined ? {} : { inputs: options.inputs },
  );
  const { project } = source;
  if (
    project.schemaVersion !== 2 ||
    reviewInputsSha256(source) !== data.inputsSha256
  )
    invalid(
      "inputs",
      "Expected the v2 project and exact inputs used for production",
    );
  const items = await checkedOutputs(root, source, data.outputs);
  const story =
    options.story === undefined ? undefined : parseStory(options.story);
  if (story) matchStory(project, story);
  const tracks = Array.from(ids, (id) => {
    const track = project.captions?.find((v) => v.id === id);
    if (!track) invalid("captions", "Unknown caption track");
    return track;
  });
  await mkdir(dirname(out), { recursive: true });
  try {
    await mkdir(out);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new AuthoringError(
        "OUTPUT_EXISTS",
        out,
        "Delivery directory already exists",
        "Choose a fresh directory.",
      );
    throw error;
  }
  try {
    const files: { path: string; sha256: string; bytes: number }[] = [];
    const downloads = [{ href: "handoff.json", label: "文件清单" }];
    const save = async (path: string, text: string, label?: string) => {
      await writeFile(join(out, path), text, { flag: "wx" });
      files.push({
        path,
        bytes: Buffer.byteLength(text),
        sha256: createHash("sha256").update(text).digest("hex"),
      });
      if (label) downloads.push({ href: path, label });
    };
    const outputs = [];
    for (const { spec, movie, sha256, bytes } of items) {
      const image = spec.id + ".png";
      const path = join(out, image);
      files.push({
        path: image,
        ...(await copyVerified(join(root, image), path, sha256, bytes)),
      });
      await checkHeader(path, spec);
      if (movie) {
        const name = spec.id + ".mp4";
        files.push({
          path: name,
          ...(await copyVerified(movie.path, join(out, name), movie.sha256)),
        });
      }
      outputs.push({
        ...spec,
        image,
        ...(movie && { movie: spec.id + ".mp4" }),
        ...(movie?.crf !== undefined && { crf: movie.crf }),
      });
    }
    const captions = [];
    for (const [index, track] of tracks.entries()) {
      const name = "caption-" + (index + 1);
      const srt = name + ".srt",
        vtt = name + ".vtt";
      await save(
        srt,
        captionText(track, "srt", project.fps, srt),
        track.id + " · SRT",
      );
      await save(
        vtt,
        captionText(track, "vtt", project.fps, vtt),
        track.id + " · VTT",
      );
      captions.push({ id: track.id, srt, vtt });
    }
    if (story) await save("story.json", json(story), "原文和口播稿");
    const editable = options.editable
      ? {
          project: "project.zim",
          inputs: "inputs.json",
          baseSha256: author.baseSha256,
          inputsSha256: data.inputsSha256,
        }
      : undefined;
    if (editable) {
      await publishSources(
        join(out, editable.project),
        author.files,
        false,
        author.snapshot,
      );
      for (const [name, buffer] of author.files)
        files.push({
          path: editable.project + "/" + name,
          bytes: buffer.length,
          sha256: createHash("sha256").update(buffer).digest("hex"),
        });
      downloads.push({
        href: editable.project + "/zimotion.json",
        label: "工程配置",
      });
      await save(editable.inputs, json(project.inputs ?? {}), "重建参数");
    }
    await save(
      "index.html",
      await deliveryPage(outputs, downloads, project, story, !!editable),
    );
    const manifest = {
      schemaVersion: 1 as const,
      outputs,
      captions,
      ...(story && { story: "story.json" }),
      ...(editable && { editable }),
      files,
    };
    const path = join(out, "handoff.json");
    const bytes = json(manifest);
    await writeFile(path, bytes, { flag: "wx" });
    return {
      schemaVersion: 1 as const,
      directory: out,
      page: join(out, "index.html"),
      report: path,
      reportSha256: createHash("sha256").update(bytes).digest("hex"),
      outputs,
      captions,
      ...(story && { story: join(out, "story.json") }),
      ...(editable && {
        project: join(out, editable.project),
        data: join(out, editable.inputs),
      }),
    };
  } catch (error) {
    await rm(out, { recursive: true, force: true });
    throw error;
  }
}
