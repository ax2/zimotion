import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseProject } from "../../core/src/project.js";
import { integer, objectWithKeys } from "../../core/src/validation.js";
import {
  claimAttempt,
  currentAttempt,
  publish,
  read,
  requestCancellation,
  write,
  type Attempt,
  type Phase,
} from "./attempts.js";
import {
  batchRows,
  prepareBatch,
  type BatchRecords,
  type BatchCheckOptions,
} from "./batch-records.js";
import { renderBatch } from "./batch-render.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject } from "./files.js";
import { launchWorker } from "./job-client.js";
import { productionSpecs } from "./production.js";
import { checkWorkers } from "./render.js";
import {
  videoEncoding,
  type VideoEncoding,
} from "../../browser/src/video-encoding.js";
import { prepareResources, restoreResources } from "./snapshot-resources.js";

export interface BatchOptions extends BatchCheckOptions {
  readonly workers?: number;
}
interface BatchDefinition extends VideoEncoding {
  schemaVersion: 1;
  kind: "batch";
  id: string;
  snapshotSha256: string;
  baseSha256: string;
  recordsSha256: string;
  workers: number;
  rows: number;
  total: number;
  render: boolean;
}
export interface BatchProgress extends Attempt {
  completed: number;
  restored: number;
  failed: number;
  restoredFrames: number;
  retries: number;
  current?: {
    row: number;
    id: string;
    variant: string;
    frames: number;
    totalFrames: number;
  };
  report?: string;
  page?: string;
}
export interface BatchStatus extends BatchDefinition, BatchProgress {
  directory: string;
  cancelRequested: boolean;
}
const hash = (input: Buffer | string) =>
  createHash("sha256").update(input).digest("hex");
const definitionPath = "batch.json";
const snapshotPath = "snapshot.json";
const initial = (attempt: number, phase: Phase): BatchProgress => ({
  phase,
  attempt,
  pid: attempt ? process.pid : 0,
  completed: 0,
  restored: 0,
  failed: 0,
  restoredFrames: 0,
  retries: 0,
});

export async function createBatch(
  directory: string,
  records: string | BatchRecords,
  output: string,
  options: BatchOptions = {},
) {
  const workers = checkWorkers(options.workers ?? 1);
  assertOutputOutsideProject(directory, output);
  const { report, snapshot, rows } = await prepareBatch(
    directory,
    records,
    options,
  );
  if (!report.valid) {
    const { row, field, message } = report.issues[0]!;
    throw new AuthoringError(
      "BATCH_INPUT",
      "rows[" + row + "]." + field,
      "Record " + row + " (" + field + "): " + message,
      "Run batch-check and resolve all " +
        report.issueCount +
        " issue(s) before submitting.",
    );
  }
  const { baseSha256, recordsSha256, render, total } = report;
  const encoding = videoEncoding(report.crf, render);
  const id = randomUUID();
  const store = prepareResources(snapshot.resources);
  const contents = JSON.stringify({
    schemaVersion: 1,
    id,
    baseSha256,
    recordsSha256,
    workers,
    render,
    ...encoding,
    variants: report.outputs.map((s) => s.id),
    rows,
    project: snapshot.project,
    ...store.index,
  });
  const def: BatchDefinition = {
    schemaVersion: 1,
    kind: "batch",
    id,
    snapshotSha256: hash(contents),
    baseSha256,
    recordsSha256,
    workers,
    rows: rows.length,
    total,
    render,
    ...encoding,
  };
  const root = resolve(output),
    name = "batch-" + id;
  mkdirSync(root, { recursive: true });
  if (
    !publish(root, name, (temp) => {
      store.write?.(temp);
      writeFileSync(join(temp, snapshotPath), contents, { flag: "wx" });
      write(join(temp, definitionPath), def);
    })
  )
    throw new Error("Batch ID already exists");
  return join(root, name);
}
function readDefinition(directory: string) {
  const file = join(directory, definitionPath);
  if (!lstatSync(file).isFile()) throw new Error("Invalid batch definition");
  const d = objectWithKeys(
    read(file),
    "batch",
    [
      "schemaVersion",
      "kind",
      "id",
      "snapshotSha256",
      "baseSha256",
      "recordsSha256",
      "workers",
      "rows",
      "total",
      "render",
    ],
    ["crf"],
  );
  const rows = integer(d.rows, "rows"),
    total = integer(d.total, "total");
  if (
    d.schemaVersion !== 1 ||
    d.kind !== "batch" ||
    typeof d.id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      d.id,
    ) ||
    [d.snapshotSha256, d.baseSha256, d.recordsSha256].some(
      (s) => typeof s !== "string" || !/^[a-f0-9]{64}$/u.test(s),
    ) ||
    typeof d.render !== "boolean" ||
    rows > 1000 ||
    total > 4096 ||
    total % rows !== 0 ||
    total / rows > 16
  )
    throw new Error("Invalid v1 batch definition");
  checkWorkers(integer(d.workers, "workers"));
  videoEncoding(d.crf, d.render);
  return d as unknown as BatchDefinition;
}

export function isBatchDirectory(directory: string) {
  return existsSync(join(directory, definitionPath));
}

export function batchStatus(directory: string): BatchStatus {
  const root = resolve(directory),
    def = readDefinition(root);
  const progress = currentAttempt(root, initial);
  return { ...progress, ...def, directory: root };
}
export function cancelBatch(directory: string) {
  requestCancellation(batchStatus(directory), initial);
  return batchStatus(directory);
}
export async function startBatch(
  directory: string,
  records: string | BatchRecords,
  output: string,
  options: BatchOptions = {},
) {
  return resumeBatch(await createBatch(directory, records, output, options));
}
export function resumeBatch(directory: string) {
  return launchWorker<BatchStatus>(resolve(directory), "batch");
}
export async function waitForBatch(
  directory: string,
  signal?: AbortSignal,
): Promise<BatchStatus> {
  for (;;) {
    signal?.throwIfAborted();
    const status = batchStatus(directory);
    if (!["queued", "rendering", "encoding"].includes(status.phase))
      return status;
    await wait(200, undefined, signal ? { signal } : {});
  }
}

function load(status: BatchStatus) {
  const path = join(status.directory, snapshotPath);
  if (!lstatSync(path).isFile()) throw new Error("Invalid batch snapshot file");
  const bytes = readFileSync(path);
  if (hash(bytes) !== status.snapshotSha256)
    throw new Error("Batch snapshot SHA-256 mismatch");
  const data = objectWithKeys(
    JSON.parse(bytes.toString("utf8")),
    "snapshot",
    [
      "schemaVersion",
      "id",
      "baseSha256",
      "recordsSha256",
      "workers",
      "render",
      "variants",
      "rows",
      "project",
      "resources",
    ],
    ["storage", "crf"],
  );
  for (const key of [
    "schemaVersion",
    "id",
    "baseSha256",
    "recordsSha256",
    "workers",
    "render",
    "crf",
  ] as const) {
    if (data[key] !== status[key])
      throw new Error("Batch definition mismatch: " + key);
  }
  if (!Array.isArray(data.resources) || !Array.isArray(data.variants))
    throw new Error("Invalid batch snapshot");
  const project = parseProject(data.project),
    resources = restoreResources(
      status.directory,
      data.storage,
      data.resources,
    );
  const snapshot = { project, resources };
  const specs = productionSpecs(snapshot, { variants: data.variants });
  videoEncoding(
    status.crf,
    status.render && specs.some((spec) => spec.kind === "video"),
  );
  const { rows, issueCount } = batchRows(snapshot, {
    schemaVersion: 1,
    rows: data.rows,
  });
  if (
    issueCount ||
    rows.length !== status.rows ||
    rows.length * specs.length !== status.total
  )
    throw new Error("Invalid batch records or output count");
  return { snapshot, specs, rows };
}

export async function executeBatch(
  directory: string,
  onClaim?: (status: BatchStatus) => void,
) {
  const status = batchStatus(directory);
  if (!["queued", "interrupted", "failed", "cancelled"].includes(status.phase))
    throw new Error("Cannot run batch in phase " + status.phase);
  const { progress, run } = claimAttempt(status, "rendering", initial);
  const c = new AbortController(),
    decision = join(run, "result", "decision.json");
  const checkCancel = () => {
    if (existsSync(decision)) c.abort();
  };
  const save = () =>
    appendFileSync(
      join(run, "progress.jsonl"),
      JSON.stringify(progress) + "\n",
    );
  const timer = setInterval(checkCancel, 100);
  try {
    onClaim?.(batchStatus(directory));
    const source = load(status);
    checkCancel();
    const paths = await renderBatch({
      ...source,
      run,
      status,
      progress,
      signal: c.signal,
      save: () => {
        save();
        checkCancel();
      },
    });
    delete progress.current;
    Object.assign(progress, paths);
    if (progress.failed || progress.completed !== status.total)
      throw new Error(
        progress.failed + " output(s) failed. Inspect " + paths.report,
      );
    publish(run, "result", (temp) =>
      write(join(temp, "decision.json"), { ...progress, phase: "succeeded" }),
    );
  } catch (error) {
    publish(run, "result", (temp) =>
      write(join(temp, "decision.json"), {
        ...progress,
        phase: "failed",
        diagnostic: String(error).slice(0, 850),
      }),
    );
  } finally {
    clearInterval(timer);
    if ("cancel" in (read(decision) as object)) {
      progress.phase = "cancelled";
      save();
    }
  }
  return batchStatus(directory);
}
