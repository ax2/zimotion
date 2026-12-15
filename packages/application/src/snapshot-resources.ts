import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Resource, Resources } from "../../browser/src/renderer.js";
import { objectWithKeys } from "../../core/src/validation.js";
import { resolveProjectPath } from "./files.js";

const inlineLimit = 4 * 1024 * 1024;
const scheme = "sha256-v1";
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

// Preserve the prior encoding for small jobs, avoiding the V8 string ceiling
// and repeated base64 copies with large assets or decoded video sequences.
export function prepareResources(resources: Resources) {
  let size = 0;
  for (const { body } of resources.values()) size += Buffer.byteLength(body);
  if (size <= inlineLimit)
    return {
      index: {
        resources: [...resources].map(([path, { contentType, body }]) => ({
          path,
          contentType,
          data: Buffer.from(body).toString("base64"),
        })),
      },
    };
  const blobs = new Map<string, Buffer>();
  const items = Array.from(resources, ([path, { contentType, body }]) => {
    const bytes = typeof body === "string" ? Buffer.from(body) : body;
    const sha256 = hash(bytes);
    blobs.set(sha256, bytes);
    return { path, contentType, sha256, bytes: bytes.length };
  });
  return {
    index: { storage: scheme, resources: items },
    write(directory: string) {
      const store = join(directory, "blobs");
      mkdirSync(store);
      for (const [key, bytes] of blobs)
        writeFileSync(join(store, key), bytes, { flag: "wx" });
    },
  };
}

export function restoreResources(
  directory: string,
  storage: unknown,
  items: readonly unknown[],
): Resources {
  if (storage !== undefined && storage !== scheme)
    throw new Error("Unknown snapshot storage");
  const resources = new Map<string, Resource>(),
    blobs = new Map<string, Buffer>();
  const external = storage === scheme;
  const root = realpathSync(directory);
  if (external && !lstatSync(join(root, "blobs")).isDirectory())
    throw new Error("Invalid snapshot blob directory");
  for (const entry of items) {
    const { path, contentType, data, bytes, sha256 } = objectWithKeys(
      entry,
      "snapshot resource",
      external
        ? ["path", "contentType", "sha256", "bytes"]
        : ["path", "contentType", "data"],
    );
    if (
      typeof path !== "string" ||
      typeof contentType !== "string" ||
      resources.has(path)
    )
      throw new Error("Invalid snapshot resource");
    if (!external) {
      if (typeof data !== "string")
        throw new Error("Invalid snapshot resource payload");
      resources.set(path, { contentType, body: Buffer.from(data, "base64") });
      continue;
    }
    if (
      typeof sha256 !== "string" ||
      !/^[a-f0-9]{64}$/u.test(sha256) ||
      typeof bytes !== "number" ||
      !Number.isSafeInteger(bytes) ||
      bytes < 0
    )
      throw new Error("Invalid snapshot blob descriptor for " + path);
    let body = blobs.get(sha256);
    if (!body) {
      const file = "blobs/" + sha256;
      const info = lstatSync(join(root, file), { throwIfNoEntry: false });
      if (!info?.isFile() || info.size !== bytes)
        throw new Error("Missing or invalid snapshot blob for " + path);
      body = readFileSync(resolveProjectPath(root, file));
      if (hash(body) !== sha256)
        throw new Error("Snapshot blob SHA-256 mismatch for " + path);
      blobs.set(sha256, body);
    }
    if (body.length !== bytes)
      throw new Error("Snapshot byte count mismatch for " + path);
    resources.set(path, { contentType, body });
  }
  return resources;
}
