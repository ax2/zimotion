import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  rmdir,
  unlink,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createPreviewRenderer } from "../../browser/src/renderer.js";
import type { ProgramInputs, ProjectOutput } from "../../core/src/clock.js";
import type { BatchStatus, BatchProgress } from "./batch.js";
import { publishFile } from "./files.js";
import {
  createCheckpointId,
  openFrameCheckpoints,
} from "./frame-checkpoints.js";
import { validateImage } from "./image.js";
import { selectSnapshot, type ProjectSnapshot } from "./project.js";
import { renderSnapshot } from "./render.js";

interface BatchRun {
  readonly run: string;
  readonly status: BatchStatus;
  readonly snapshot: ProjectSnapshot;
  readonly rows: readonly { id: string; inputs: ProgramInputs }[];
  readonly specs: readonly ProjectOutput[];
  readonly progress: BatchProgress;
  readonly save: () => void;
  readonly signal: AbortSignal;
}
type Content = { sha256: string; bytes: number };
type Receipt = { key: string; image: Content; movie?: Content };
interface Delivery {
  row: number;
  id: string;
  variant: string;
  frame: number;
  width: number;
  height: number;
  data: string;
  image?: Content & { path: string };
  movie?: Content & { path: string };
  restoredFrom?: number;
  error?: string;
  cleanupWarning?: string;
}
const digest = (input: string) =>
  createHash("sha256").update(input).digest("hex");

async function fileDigest(path: string): Promise<Content> {
  const info = await lstat(path);
  if (!info.isFile() || !info.size)
    throw new Error("Missing or invalid deliverable");
  const sha = createHash("sha256");
  for await (const data of createReadStream(path)) sha.update(data);
  return { sha256: sha.digest("hex"), bytes: info.size };
}

async function folder(path: string, create = false) {
  if (create)
    try {
      await mkdir(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  if (!(await lstat(path)).isDirectory())
    throw new Error("Invalid batch storage directory");
  return path;
}

function previousMiss(e: unknown) {
  return (
    e instanceof SyntaxError ||
    ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException)?.code ?? "")
  );
}
// Replay only a verified pair from the same environment and immutable task.
// Never use a path from a stale report or hard-link a previous attempt.
async function restore(
  batch: BatchRun,
  id: string,
  spec: ProjectOutput,
  key: string,
  movie: boolean,
  out: string,
) {
  for (let n = batch.progress.attempt - 1; n >= 1; n--) {
    batch.signal.throwIfAborted();
    try {
      const attempt = await folder(
        join(batch.status.directory, "attempt-" + n),
      );
      const root = await folder(join(attempt, "outputs"));
      const row = await folder(join(root, id));
      const receipt = join(row, spec.id + ".receipt.json");
      const stat = await lstat(receipt);
      if (!stat.isFile() || stat.size > 2048) continue;
      const record = JSON.parse(
        await readFile(receipt, "utf8"),
      ) as Receipt | null;
      if (
        record?.key !== key ||
        !record.image ||
        Boolean(record.movie) !== movie
      )
        continue;
      const original = join(row, spec.id);
      const check = async (file: string, expected: Content) => {
        const info = await lstat(file);
        if (!info.isFile() || !info.size || info.size !== expected.bytes)
          return false;
        return (await fileDigest(file)).sha256 === expected.sha256;
      };
      if (
        !(await check(original + ".png", record.image)) ||
        (record.movie && !(await check(original + ".mp4", record.movie)))
      )
        continue;
      await copyFile(original + ".png", out + ".png", constants.COPYFILE_EXCL);
      if (record.movie)
        await copyFile(
          original + ".mp4",
          out + ".mp4",
          constants.COPYFILE_EXCL,
        );
      return { attempt: n, record };
    } catch (e) {
      if (!previousMiss(e)) throw e;
    }
  }
  return undefined;
}

// Only retire checkpoint files of a successfully sealed batch item. Do not
// remove unrelated files or follow links in a prior run's cache.
async function retireFrames(directory: string, frames: number) {
  await folder(directory);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !/^(0|[1-9]\d*)\.frame$/u.test(entry.name)) continue;
    if (Number(entry.name.slice(0, -6)) < frames)
      await unlink(join(directory, entry.name));
  }
  if (!(await readdir(directory)).length) await rmdir(directory);
}

async function encoderId(ffmpeg: string, signal: AbortSignal) {
  const { stdout, stderr } = await promisify(execFile)(ffmpeg, ["-version"], {
    windowsHide: true,
    timeout: 15000,
    signal,
  });
  return digest(ffmpeg + "\n" + stdout + stderr);
}
function gallery(items: Delivery[], completed: number, failed: number) {
  // Only validated portable identifiers, numbers and locally derived filenames
  // enter the report. Text from cells and diagnostics stays in JSON.
  const list = items
    .map(
      (item) =>
        `<tr><td>${item.row}</td><td><a href="${item.data}">${item.id}</a></td><td>${item.variant}<br>${item.width} × ${item.height}</td><td>${item.image ? `<a href="${item.image.path}"><img loading="lazy" alt="第 ${item.frame} 帧" src="${item.image.path}"></a>` : "失败"}</td><td>${item.movie ? `<a href="${item.movie.path}">MP4</a>` : ""}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src 'self' file:;style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>ZiMotion · 批量交付</title><style>body{background:#101114;color:#f8f8fa;font:16px/1.5 system-ui,sans-serif;margin:4vmin auto;width:min(94%,64rem);font-variant-numeric:tabular-nums}a{color:#ffb26d;text-underline-offset:.25em}table{border-collapse:collapse;width:100%;text-align:left;table-layout:fixed}td,th{border-bottom:1px solid #404048;padding:.8em .35em;overflow-wrap:anywhere}th{color:#bfc2ce}th:first-child{width:7%}th:nth-child(4){width:34%}th:last-child{width:12%}img{display:block;max-width:100%;max-height:9rem}h1{font-size:clamp(20px,3vw,32px)}@media(max-width:500px){body{font-size:13px}th:nth-child(4){width:29%}th:last-child{width:14%}}</style><h1>ZiMotion · 批量交付</h1><p>已完成 ${completed} 项　失败 ${failed} 项　<a href="report.json">详细记录</a></p><table><thead><tr><th>行</th><th>参数</th><th>输出</th><th>原帧</th><th>视频</th></tr></thead><tbody>${list}</tbody></table></html>`;
}
export async function renderBatch(batch: BatchRun) {
  const { run, status, snapshot, progress, specs, rows, signal, save } = batch;
  const root = await folder(join(run, "outputs"), true);
  const options = process.env.ZIMOTION_CHROMIUM
    ? { executablePath: process.env.ZIMOTION_CHROMIUM }
    : {};
  const ffmpeg = process.env.ZIMOTION_FFMPEG ?? "ffmpeg";
  const items: Delivery[] = [];
  let encoder: Promise<string> | undefined;
  signal.throwIfAborted();
  let renderer = await createPreviewRenderer(snapshot.resources, options);
  try {
    const engine = await createCheckpointId(
      snapshot.project,
      snapshot.resources,
      {
        ...options,
        chromiumVersion: renderer.chromiumVersion,
        epoch: process.env.ZIMOTION_CACHE_EPOCH,
      },
    );
    for (const [ordinal, row] of rows.entries()) {
      signal.throwIfAborted();
      const path = await folder(join(root, row.id), true);
      const selected = selectSnapshot(
        snapshot,
        Object.keys(row.inputs).length ? { inputs: row.inputs } : {},
      );
      const full =
        selected.project.schemaVersion === 2
          ? (selected.project.inputs ?? {})
          : {};
      await publishFile(
        join(path, "inputs.json"),
        JSON.stringify(full, null, 2) + "\n",
      );
      const base = "outputs/" + row.id + "/";
      for (const spec of specs) {
        signal.throwIfAborted();
        const movie = status.render && spec.kind === "video";
        const out = join(path, spec.id);
        const item: Delivery = {
          row: ordinal + 1,
          id: row.id,
          variant: spec.id,
          width: spec.width,
          height: spec.height,
          frame: spec.frame,
          data: base + "inputs.json",
        };
        const current = {
          row: item.row,
          id: row.id,
          variant: spec.id,
          frames: 0,
          totalFrames: movie ? snapshot.project.durationFrames : 1,
        };
        progress.phase = "rendering";
        progress.current = current;
        save();
        try {
          const key = digest(
            JSON.stringify([
              status.snapshotSha256,
              engine,
              row.id,
              spec.id,
              movie ? await (encoder ??= encoderId(ffmpeg, signal)) : null,
            ]),
          );
          const old = await restore(batch, row.id, spec, key, movie, out);
          signal.throwIfAborted();
          let checkpointDir: string | undefined;
          if (!old) {
            const source = selectSnapshot(selected, { variant: spec.id });
            if (movie) {
              const frames = join(path, ".frames-" + spec.id);
              try {
                await renderSnapshot(source, {
                  frames,
                  video: out + ".mp4",
                  ffmpeg,
                  workers: status.workers,
                  signal,
                  browser: options,
                  checkpoints: async (chromium) => {
                    if (chromium !== renderer.chromiumVersion)
                      throw new Error(
                        "Chromium version changed during the batch",
                      );
                    const cache = await folder(
                      join(status.directory, "checkpoints"),
                      true,
                    );
                    const frameKey = digest(
                      JSON.stringify([
                        engine,
                        status.snapshotSha256,
                        row.id,
                        spec.id,
                      ]),
                    );
                    checkpointDir = await folder(join(cache, frameKey), true);
                    return openFrameCheckpoints(cache, frameKey);
                  },
                  onFrame: (hit) => {
                    current.frames++;
                    if (hit) progress.restoredFrames++;
                    save();
                  },
                  onRetry: () => {
                    progress.retries++;
                    save();
                  },
                  onEncoding: () => {
                    progress.phase = "encoding";
                    save();
                  },
                });
                await copyFile(
                  join(frames, String(spec.frame).padStart(6, "0") + ".png"),
                  out + ".png",
                  constants.COPYFILE_EXCL,
                );
              } finally {
                await rm(frames, { force: true, recursive: true });
              }
            } else {
              if (!renderer.isConnected()) {
                const version = renderer.chromiumVersion;
                await renderer.close();
                renderer = await createPreviewRenderer(
                  snapshot.resources,
                  options,
                );
                if (renderer.chromiumVersion !== version)
                  throw new Error("Chromium version changed during the batch");
              }
              const png = await renderer.capture(source.project, spec.frame);
              signal.throwIfAborted();
              validateImage(png, spec.width, spec.height);
              await writeFile(out + ".png", png, { flag: "wx" });
            }
          }
          const image = await fileDigest(out + ".png");
          const film = movie ? await fileDigest(out + ".mp4") : undefined;
          if (
            old &&
            (image.sha256 !== old.record.image.sha256 ||
              film?.sha256 !== old.record.movie?.sha256)
          )
            throw new Error("Prior output changed during recovery");
          const record: Receipt = { key, image, ...(film && { movie: film }) };
          await publishFile(
            out + ".receipt.json",
            JSON.stringify(record) + "\n",
          );
          if (checkpointDir) {
            try {
              await retireFrames(checkpointDir, current.totalFrames);
            } catch (error) {
              item.cleanupWarning = String(error).slice(0, 350);
            }
          }
          item.image = { path: base + spec.id + ".png", ...image };
          if (film) item.movie = { path: base + spec.id + ".mp4", ...film };
          if (old) {
            item.restoredFrom = old.attempt;
            progress.restored++;
          }
          progress.completed++;
        } catch (error) {
          signal.throwIfAborted();
          item.error = String(error).slice(0, 1024);
          progress.failed++;
        }
        items.push(item);
        delete progress.current;
        progress.phase = "rendering";
        save();
      }
    }
    signal.throwIfAborted();
    const report = await publishFile(
      join(run, "report.json"),
      JSON.stringify(
        {
          schemaVersion: 1,
          id: status.id,
          attempt: progress.attempt,
          baseSha256: status.baseSha256,
          recordsSha256: status.recordsSha256,
          engine,
          chromium: renderer.chromiumVersion,
          render: status.render,
          workers: status.workers,
          total: status.total,
          completed: progress.completed,
          failed: progress.failed,
          restored: progress.restored,
          restoredFrames: progress.restoredFrames,
          items,
        },
        null,
        2,
      ) + "\n",
    );
    const page = await publishFile(
      join(run, "index.html"),
      gallery(items, progress.completed, progress.failed),
    );
    return { page, report };
  } finally {
    await renderer.close();
  }
}
