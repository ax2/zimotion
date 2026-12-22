import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { PNG } from "pngjs";
import type {
  Fps,
  ProjectOutput,
  ProgramInputs,
} from "../../core/src/clock.js";
import { parseInputs } from "../../core/src/outputs.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, parseJson, publishFile } from "./files.js";
import { selectSnapshot } from "./project.js";
import type { ProjectSnapshot } from "./project.js";
import { renderImage } from "./image.js";
import { inspectProof } from "./quality.js";
import { reviewedSnapshot } from "./review-sampling.js";
import type { BrowserOptions } from "./preview.js";
import { proofSheet } from "./thumbnail.js";
import { openReviewedProgram } from "./revision.js";
import { startSnapshotJob, waitForJob } from "./job-client.js";
import type { JobStatus } from "./jobs.js";
import { checkWorkers } from "./render.js";
import {
  videoEncoding,
  type VideoEncoding,
} from "../../browser/src/video-encoding.js";

export type ProductionOptions = VideoEncoding & {
  readonly variants?: readonly string[];
  readonly baseSha256?: string;
  readonly inputs?: ProgramInputs;
  readonly browser?: BrowserOptions;
  readonly render?: boolean;
  readonly workers?: number;
  readonly wait?: boolean;
  /** Inspect the selected stills and video proof frames without a second capture. */
  readonly checkProofs?: boolean;
};

export async function readProgramInputs(data: unknown): Promise<ProgramInputs> {
  const raw =
    typeof data === "string" ? parseJson(await readFile(data), data) : data;
  try {
    return parseInputs(raw);
  } catch (error) {
    throw new AuthoringError(
      "PROGRAM_INPUT",
      "inputs",
      String(error),
      "Use a JSON object containing only named strings, numbers or booleans.",
      { cause: error },
    );
  }
}

export function productionSpecs(
  { project }: ProjectSnapshot,
  options: ProductionOptions,
) {
  if (project.schemaVersion !== 2 || !project.outputs)
    throw new AuthoringError(
      "OUTPUTS_REQUIRED",
      "zimotion.json",
      "This project does not declare outputs",
      "Add outputs to a v2 project or start with init --template program.",
    );
  const available = project.outputs;
  const ids = options.variants ?? available.map((o) => o.id);
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
    throw new RangeError("Select one or more distinct output ids");
  const selected = ids.map((id) => {
    const item = available.find((o) => o.id === id);
    if (!item)
      throw new AuthoringError(
        "PROGRAM_INPUT",
        "variant",
        "Unknown output: " + id,
        "Choose from " + available.map((o) => o.id).join(", "),
      );
    return item;
  });
  if (!options.render && (options.wait || options.workers !== undefined))
    throw new RangeError("wait and workers require render");
  checkWorkers(options.workers ?? 1);
  const videos = selected.filter((o) => o.kind === "video").length;
  videoEncoding(options.crf, options.render === true && videos > 0);
  if (options.render && !options.wait && videos * (options.workers ?? 1) > 2)
    throw new RangeError(
      "Use --wait for a sequential batch, or select video outputs using at most two background workers per request",
    );
  return selected;
}

interface Proof extends ProjectOutput {
  readonly path: string;
  readonly bytes: number;
  readonly job?: JobStatus;
  readonly quality?: Awaited<ReturnType<typeof inspectProof>>["quality"];
}

function proofLink(directory: string, quality: Proof["quality"]) {
  if (!quality) return "";
  const href = relative(directory, quality.viewer).split(sep).join("/");
  const count = quality.warningCodes.length;
  return (
    '　<a href="' +
    href +
    '">' +
    (count ? "本帧有 " + count + " 类提示" : "本帧检查记录") +
    "</a>"
  );
}

function holdLinks(directory: string, video: string, job: JobStatus, fps: Fps) {
  const output = job.output;
  const info = output?.frameSequence;
  if (!output || !info?.holdCount) return "";
  const seconds = (n: number) => (n * fps.denominator) / fps.numerator;
  const frames = relative(directory, output.frames)
    .split(sep)
    .map(encodeURIComponent)
    .join("/");
  const rows = info.longestHolds
    .map(({ startFrame, endFrame }) => {
      const at = Math.max(0, seconds(startFrame) - 0.5).toFixed(3);
      const length = seconds(endFrame - startFrame).toFixed(2);
      const png = frames + "/" + String(startFrame).padStart(6, "0") + ".png";
      const x = (100 * startFrame) / job.totalFrames;
      const w = (100 * (endFrame - startFrame)) / job.totalFrames;
      return (
        `<li><a href="${video}#t=${at}">回看 ${length} 秒</a>` +
        `<span aria-hidden="true"><i style="left:${x}%;width:${w}%"></i></span>` +
        `<a href="${png}" title="打开停留首帧">#${startFrame}–${endFrame - 1}</a></li>`
      );
    })
    .join("");
  return (
    `<details><summary>画面停留 · ${info.holdCount} 段，共 ${seconds(info.heldFrames).toFixed(2)} 秒</summary>` +
    `<p>镜头内至少 ${info.holdThresholdFrames} 帧完全相同。列出最长的 ${info.longestHolds.length} 段。点时长提前半秒回看，点帧号查看原图。</p>` +
    "<ol>" +
    rows +
    "</ol></details>"
  );
}

function gallery(directory: string, items: Proof[], fps: Fps) {
  const parts = items.map(
    ({ id, width, height, kind, frame, job, quality }, ordinal) => {
      // ids are safe basenames from parseProject. No user copy or source code is injected.
      const video =
        job?.phase === "succeeded" && job.output?.video
          ? relative(directory, job.output.video).split(sep).join("/")
          : undefined;
      const link = video ?? id + ".png";
      const content = video
        ? '<video controls playsinline preload="none" poster="' +
          id +
          '.png" src="' +
          link +
          '"></video>'
        : '<a href="' +
          link +
          '"><img alt="' +
          id +
          '" src="' +
          link +
          '"></a>';
      const label = video
        ? "MP4"
        : kind === "image"
          ? "PNG"
          : job
            ? "视频作业已提交"
            : "视频样帧";
      return (
        "<figure>" +
        content +
        "<figcaption>" +
        String(ordinal + 1).padStart(2, "0") +
        '　<a href="' +
        id +
        '.png">' +
        id +
        "</a>　" +
        width +
        " × " +
        height +
        "　" +
        label +
        "　#" +
        frame +
        (job?.crf === undefined ? "" : "　CRF " + job.crf) +
        proofLink(directory, quality) +
        "</figcaption>" +
        (video && job ? holdLinks(directory, video, job, fps) : "") +
        "</figure>"
      );
    },
  );
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' file:; media-src \'self\' file:; style-src \'unsafe-inline\'"><title>ZiMotion · 输出预览</title>' +
    "<style>body{background:#15161a;color:#efede6;margin:4vw;font:16px/1.6 system-ui,sans-serif}h1{font-size:22px;font-weight:480}main{display:grid;gap:3vw;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr))}figure{margin:0}img,video{display:block;object-fit:contain;background:#101114;width:100%;max-height:68vh}figcaption{padding:12px 0;color:#cdcac5;font-size:14px}a{color:#ffcf8e;text-underline-offset:4px}</style>" +
    "<style>details{border-top:1px solid #42444c;padding:10px 0;font-size:14px;font-variant-numeric:tabular-nums}summary{cursor:pointer}p{color:#c7c8cb}ol{padding:0}li{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0}li span{flex:1;min-width:36px;height:5px;background:#373943;position:relative;overflow:hidden}li i{position:absolute;height:100%;min-width:2px;background:#ffcf8e}</style>" +
    "<h1>ZiMotion　输出预览</h1><main>" +
    parts.join("") +
    "</main></html>"
  );
}

export async function produceProject(
  directory: string,
  output: string,
  options: ProductionOptions = {},
) {
  assertOutputOutsideProject(directory, output);
  if (
    options.checkProofs !== undefined &&
    typeof options.checkProofs !== "boolean"
  )
    throw new TypeError("checkProofs must be a boolean");
  const reviewed = options.checkProofs
    ? await reviewedSnapshot(directory, options, options.baseSha256)
    : undefined;
  const source =
    reviewed?.snapshot ?? (await openReviewedProgram(directory, options));
  const selected = productionSpecs(source, options);
  const snapshots = selected.map(({ id }) =>
    selectSnapshot(source, { variant: id }),
  );
  const root = resolve(output);
  await mkdir(root, { recursive: true });
  const run = await mkdtemp(join(root, "production-"));
  const sheet = join(run, "_proof.png");
  const page = join(run, "index.html");
  const report = join(run, "production.json");
  const results: Proof[] = [];
  let submitted = false;
  try {
    const preview = proofSheet(selected);
    for (const [index, spec] of selected.entries()) {
      const snapshot = snapshots[index]!;
      const path = join(run, spec.id + ".png");
      if (reviewed) {
        const { image, quality } = await inspectProof(
          { ...reviewed, snapshot },
          directory,
          run,
          spec.frame,
          options.browser,
        );
        await publishFile(path, image);
        preview.add(index, PNG.sync.read(image));
        results.push({ ...spec, path, bytes: image.length, quality });
      } else {
        const image = await renderImage(
          snapshot,
          path,
          spec.frame,
          options.browser,
        );
        preview.add(index, PNG.sync.read(await readFile(image.path)));
        results.push({ ...spec, path: image.path, bytes: image.bytes });
      }
    }
    await publishFile(sheet, preview.bytes());
    for (const [i, proof] of results.entries()) {
      if (!options.render || proof.kind !== "video") continue;
      submitted = true;
      const job = await startSnapshotJob(
        snapshots[i]!,
        join(run, proof.id),
        options.workers ?? 1,
        options.crf,
      );
      await publishFile(
        join(run, proof.id, "job-directory.json"),
        JSON.stringify({
          schemaVersion: 1,
          directory: basename(job.directory),
        }) + "\n",
      );
      const status = options.wait ? await waitForJob(job.directory) : job;
      if (options.wait && status.phase !== "succeeded")
        throw new AuthoringError(
          "JOB_" + status.phase.toUpperCase(),
          job.directory,
          status.diagnostic ?? "Rendering failed",
          "Inspect the job and resume it from its snapshot.",
        );
      results[i] = { ...proof, job: status };
    }
    const receipt = {
      schemaVersion: 1 as const,
      ...(reviewed && {
        baseSha256: reviewed.baseSha256,
        inputsSha256: reviewed.inputsSha256,
      }),
      directory: run,
      page,
      sheet,
      report,
      outputs: results,
    };
    const bytes = JSON.stringify(receipt, null, 2) + "\n";
    await publishFile(report, bytes);
    await publishFile(page, gallery(run, results, source.project.fps));
    return {
      ...receipt,
      ...(reviewed && {
        reportSha256: createHash("sha256").update(bytes).digest("hex"),
      }),
    };
  } catch (error) {
    // A published background job must keep its snapshot even if a later launch fails.
    if (!submitted) await rm(run, { recursive: true, force: true });
    else if (!(error instanceof AuthoringError))
      throw new AuthoringError(
        "PRODUCTION_PARTIAL",
        run,
        String(error),
        "Inspect any submitted jobs in this run. Do not restart completed outputs.",
        { cause: error },
      );
    throw error;
  }
}
