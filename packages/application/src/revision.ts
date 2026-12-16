import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  isProjectFilePath,
  parseAssetManifest,
} from "../../core/src/assets.js";
import { objectWithKeys } from "../../core/src/validation.js";
import { AuthoringError, assertAuthoringActive } from "./diagnostics.js";
import { assertOutputOutsideProject, parseJson } from "./files.js";
import schema from "./revision-v1.schema.json" with { type: "json" };
import type { ProgramOptions } from "../../core/src/outputs.js";
import { openProgram, selectSnapshot } from "./project.js";
import { collectSources, publishSources } from "./source-export.js";

export interface SourceRevision {
  readonly schemaVersion: 1;
  readonly baseSha256: string;
  readonly files: readonly { readonly path: string; readonly text: string }[];
}

const pathPattern = new RegExp(
  schema.properties.files.items.properties.path.pattern,
  "u",
);
export const sourceLimitBytes =
  schema.properties.files.items.properties.text.maxLength;
export function editable(path: string) {
  return (
    pathPattern.test(path) &&
    isProjectFilePath(path) &&
    !path.endsWith(".d.ts") &&
    !path.endsWith(".d.mts")
  );
}
function invalid(path: string, reason: string): never {
  throw new AuthoringError(
    "SOURCE_INVALID",
    path,
    reason,
    "Use source for baseSha256. Select active .ts, .mts or .html files under scenes/ or zimotion.json. Write whole files to a new destination.",
  );
}

export function parseRevision(input: unknown): SourceRevision {
  const record = objectWithKeys(input, "revision", schema.required);
  const { files, baseSha256 } = record;
  if (
    record.schemaVersion !== 1 ||
    typeof baseSha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(baseSha256)
  )
    invalid("revision", "Expected v1 and a SHA-256 base hash");
  if (!Array.isArray(files) || !files.length || files.length > 32)
    invalid("files", "Expected 1–32 files");
  const names = new Set<string>();
  const changes = Array.from(files, (item, index) => {
    const { path, text } = objectWithKeys(item, "files[" + index + "]", [
      "path",
      "text",
    ]);
    if (typeof path !== "string" || !editable(path))
      invalid("path", "Expected a portable editable scene path");
    if (names.has(path.toLowerCase())) invalid(path, "Duplicate source path");
    names.add(path.toLowerCase());
    if (
      typeof text !== "string" ||
      !text.trim() ||
      Buffer.byteLength(text) > sourceLimitBytes ||
      text.includes("\0")
    )
      invalid(path, "Expected nonempty UTF-8 text, at most 128 KiB");
    return { path, text };
  });
  return { schemaVersion: 1, baseSha256, files: changes };
}

export async function readSourceRevision(file: string) {
  return parseRevision(parseJson(await readFile(file), file));
}

export async function authoredProject(
  directory: string,
  expected?: string,
  location: "baseSha256" | "revisionSha256" = "baseSha256",
) {
  const { files, snapshot } = await collectSources(directory);
  const assets = new Set<string>();
  const manifest = files.get("assets/manifest.json");
  const entries = manifest
    ? parseAssetManifest(parseJson(manifest, "assets/manifest.json")).assets
    : [];
  for (const { path } of entries) assets.add(path.toLowerCase());
  const names = [...files.keys()].sort();
  const hash = createHash("sha256");
  for (const path of names) {
    const digest = createHash("sha256").update(files.get(path)!).digest("hex");
    hash.update(JSON.stringify([path, digest]));
  }
  const baseSha256 = hash.digest("hex");
  if (expected !== undefined && expected !== baseSha256)
    throw new AuthoringError(
      "SOURCE_STALE",
      location,
      "The source changed since the revision was prepared",
      "Read source again and reconcile the changes against the current version.",
    );
  return {
    files,
    assets,
    entries,
    names,
    project: snapshot.project,
    snapshot,
    baseSha256,
  };
}

export interface SnapshotOptions extends ProgramOptions {
  readonly baseSha256?: string;
}

// Keep the source check and rendering on the same read of the authored tree.
export async function openReviewedProgram(
  directory: string,
  options: SnapshotOptions,
) {
  if (options.baseSha256 === undefined) return openProgram(directory, options);
  const { snapshot } = await authoredProject(directory, options.baseSha256);
  return selectSnapshot(snapshot, options);
}

export function selectedSourceText(
  source: Pick<Awaited<ReturnType<typeof authoredProject>>, "files" | "assets">,
  path: string,
) {
  const bytes = source.files.get(path);
  if (
    typeof path !== "string" ||
    !bytes ||
    !editable(path) ||
    source.assets.has(path.toLowerCase())
  )
    invalid("file", "Unknown or non-editable source");
  if (bytes.length > sourceLimitBytes)
    invalid(path, "Use a local editor for files above 128 KiB");
  return bytes.toString("utf8");
}

// No ad hoc path reads. Only return active authored text from the compiled
// dependency graph, excluding asset bytes and the host SDK.
export async function readProgramSource(directory: string, file?: string) {
  const {
    files,
    names,
    assets,
    entries: declared,
    project,
    baseSha256,
  } = await authoredProject(directory);
  const available = names.filter(
    (path) => editable(path) && !assets.has(path.toLowerCase()),
  );
  const entries = available.map((path) => ({
    path,
    bytes: files.get(path)!.length,
  }));
  const result = {
    schemaVersion: 1 as const,
    baseSha256,
    project,
    files: entries,
    ...(declared.length && { assets: declared }),
  };
  if (file === undefined) return result;
  return { ...result, file, text: selectedSourceText({ files, assets }, file) };
}

export async function reviseProgram(
  directory: string,
  changes: SourceRevision,
  destination: string,
  signal?: AbortSignal,
) {
  assertAuthoringActive(signal);
  assertOutputOutsideProject(directory, destination);
  const request = parseRevision(changes);
  const { files, names, assets, baseSha256 } = await authoredProject(
    directory,
    request.baseSha256,
  );
  const changed: string[] = [];
  for (const { path, text } of request.files) {
    const key = path.toLowerCase();
    if (
      assets.has(key) ||
      names.some((old) => old.toLowerCase() === key && old !== path)
    )
      invalid(path, "Asset or differently cased path already in use");
    const bytes = Buffer.from(text);
    if (files.get(path)?.equals(bytes)) continue;
    files.set(path, bytes);
    changed.push(path);
  }
  if (!changed.length) invalid("files", "No source bytes changed");
  const result = await publishSources(
    destination,
    files,
    false,
    undefined,
    changed,
    signal,
  );
  return { ...result, baseSha256, changed };
}
