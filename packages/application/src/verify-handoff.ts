import { lstat, opendir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isProjectFilePath } from "../../core/src/assets.js";
import { isCrf } from "../../browser/src/video-encoding.js";
import { AuthoringError } from "./diagnostics.js";
import { fileDigest, readJsonWithDigest } from "./files.js";

function mismatch(location: string, message: string): never {
  throw new AuthoringError(
    "HANDOFF_INTEGRITY",
    location,
    message,
    "Check against the sender's original handoff.json digest and copy the complete directory again. Keep edits in a separate directory.",
  );
}

export async function readDeliveryJson(
  path: string,
  expected: string | undefined,
  mode: "production" | "handoff",
) {
  const fail = (message: string): never => {
    if (mode === "handoff") mismatch(path, message);
    throw new AuthoringError(
      "HANDOFF_INVALID",
      path,
      message,
      "Choose the original production.json from produce --check-proofs.",
    );
  };
  try {
    const parsed = await readJsonWithDigest(path, 16 * 1024 * 1024, fail);
    if (expected !== undefined && parsed.sha256 !== expected)
      fail("The " + mode + " report changed");
    return parsed;
  } catch (error) {
    if (error instanceof AuthoringError) throw error;
    return fail("Missing or unreadable " + mode + " JSON file");
  }
}

function fields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Only inspect names actually enumerated within the received directory.
// Never resolve a path from the manifest, follow a link, load a scene or open a web page.
export async function verifyHandoff(
  directory: string,
  options: { readonly reportSha256?: string } = {},
) {
  const root = resolve(directory);
  if (!(await lstat(root)).isDirectory())
    mismatch(root, "Expected an ordinary handoff directory");
  const report = join(root, "handoff.json");
  const { data, sha256 } = await readDeliveryJson(
    report,
    options.reportSha256,
    "handoff",
  );
  if (
    !fields(data) ||
    data.schemaVersion !== 1 ||
    !Array.isArray(data.files) ||
    !Array.isArray(data.outputs) ||
    data.outputs.length < 1 ||
    data.outputs.length > 16 ||
    !Array.isArray(data.captions)
  )
    mismatch(report, "Expected a v1 handoff manifest");
  const files = new Map<string, { bytes: number; sha256: string }>();
  const folders = new Set<string>();
  for (const item of data.files as unknown[]) {
    if (
      !fields(item) ||
      typeof item.path !== "string" ||
      !isProjectFilePath(item.path) ||
      item.path.toLowerCase() === "handoff.json" ||
      typeof item.bytes !== "number" ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes < 0 ||
      typeof item.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/u.test(item.sha256)
    )
      mismatch(report, "Invalid handoff file record");
    const path = item.path.normalize("NFC");
    if (files.has(path)) mismatch(path, "Duplicate handoff file record");
    files.set(path, { bytes: item.bytes, sha256: item.sha256 });
    let parent = "";
    for (const part of path.split("/").slice(0, -1)) {
      parent += part + "/";
      folders.add(parent);
    }
  }
  const requireFile = (name: unknown) => {
    if (typeof name !== "string" || !files.has(name.normalize("NFC")))
      mismatch(report, "Unlisted handoff file reference");
  };
  requireFile("index.html");
  for (const item of data.outputs as unknown[]) {
    if (!fields(item) || (item.kind !== "image" && item.kind !== "video"))
      mismatch(report, "Invalid output reference");
    requireFile(item.image);
    if (item.crf !== undefined && (item.kind !== "video" || !isCrf(item.crf)))
      mismatch(report, "Invalid video crf");
    if (item.kind === "video") requireFile(item.movie);
  }
  for (const track of data.captions as unknown[]) {
    if (!fields(track)) mismatch(report, "Invalid caption reference");
    requireFile(track.srt);
    requireFile(track.vtt);
  }
  if (data.story !== undefined) requireFile(data.story);
  if (data.editable !== undefined) {
    if (!fields(data.editable) || data.editable.project !== "project.zim")
      mismatch(report, "Invalid program reference");
    requireFile("project.zim/zimotion.json");
    requireFile(data.editable.inputs);
  }

  const count = files.size;
  let bytes = 0;
  const queue = [{ dir: root, prefix: "" }];
  while (queue.length) {
    const { dir, prefix } = queue.pop()!;
    for await (const entry of await opendir(dir)) {
      if (!prefix && entry.name === "handoff.json") continue;
      const local = prefix + entry.name.normalize("NFC");
      const path = join(dir, entry.name);
      const info = await lstat(path);
      if (info.isDirectory()) {
        if (!folders.delete(local + "/"))
          mismatch(local, "Unexpected directory in handoff");
        queue.push({ dir: path, prefix: local + "/" });
        continue;
      }
      const expected = files.get(local);
      if (!expected || !info.isFile())
        mismatch(local, "Unexpected file or link in handoff");
      if (
        info.size !== expected.bytes ||
        (await fileDigest(path, true)).sha256 !== expected.sha256
      )
        mismatch(local, "File differs from handoff manifest");
      files.delete(local);
      bytes += info.size;
    }
  }
  for (const missing of files.keys()) mismatch(missing, "Missing handoff file");
  return {
    schemaVersion: 1 as const,
    directory: root,
    report,
    reportSha256: sha256,
    pinned: options.reportSha256 !== undefined,
    files: count,
    bytes,
  };
}
