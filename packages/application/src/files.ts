import { createHash } from "node:crypto";
import {
  constants,
  createReadStream,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { isProjectFilePath } from "../../core/src/assets.js";
import { AuthoringError } from "./diagnostics.js";

export function resolveProjectPath(root: string, path: string) {
  const target = realpathSync(resolve(root, path));
  const local = relative(root, target);
  if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep))
    throw new AuthoringError(
      "PATH_OUTSIDE",
      path,
      "Path resolves outside the project: " + path,
      "Put the referenced file inside the project and update its project-relative path.",
    );
  return target;
}

export function projectReader(root: string, sources?: Map<string, Buffer>) {
  function read(path: string): Buffer;
  function read(path: string, optional: true): Buffer | undefined;
  function read(path: string, optional = false): Buffer | undefined {
    if (!isProjectFilePath(path))
      throw new Error("Invalid project-relative path: " + path);
    let target: string;
    try {
      target = resolveProjectPath(root, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (optional) return undefined;
      throw new AuthoringError(
        "FILE_MISSING",
        path,
        "Missing project file: " + path,
        "Restore this file at the project-relative path or correct its reference and asset manifest.",
        { cause: error },
      );
    }
    if (!statSync(target).isFile())
      throw new Error("Expected a project file: " + path);
    const bytes = readFileSync(target);
    sources?.set(path, bytes);
    return bytes;
  }
  return read;
}

export function parseJson(bytes: Buffer, path: string): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Error(path + ": " + String(error), { cause: error });
  }
}

export { resourceUrl } from "../../core/src/assets.js";

export async function fileDigest(path: string, allowEmpty = false) {
  const info = await lstat(path);
  if (!info.isFile() || (!allowEmpty && !info.size))
    throw new Error("Missing or invalid deliverable");
  const sha = createHash("sha256");
  for await (const data of createReadStream(path)) sha.update(data);
  return { sha256: sha.digest("hex"), bytes: info.size };
}

export async function readJsonWithDigest(
  path: string,
  limit: number,
  invalid: (message: string) => never,
) {
  if (typeof path !== "string" || !path || !(await lstat(path)).isFile())
    invalid("Expected an ordinary local JSON file");
  const file = await open(path, "r");
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size < 1 || stats.size > limit)
      invalid("JSON file is empty or too large");
    const bytes = Buffer.alloc(stats.size + 1);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        read,
        bytes.length - read,
        read,
      );
      if (!bytesRead) break;
      read += bytesRead;
    }
    if (read !== stats.size) invalid("JSON changed while it was being read");
    const body = bytes.subarray(0, read);
    const data: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(body),
    );
    return { data, sha256: createHash("sha256").update(body).digest("hex") };
  } finally {
    await file.close();
  }
}

export async function publishFile(
  destination: string,
  contents: Buffer | string,
) {
  return publishGeneratedFile(destination, (file) => writeFile(file, contents));
}

export async function publishGeneratedFile(
  destination: string,
  generate: (file: string) => Promise<void>,
) {
  const path = resolve(destination);
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".zimotion-file-"));
  try {
    const file = join(staging, "content");
    await generate(file);
    // Publish complete bytes in one operation on filesystems with hard links.
    try {
      await link(file, path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        !code ||
        !["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EXDEV"].includes(code)
      )
        throw error;
      await copyFile(file, path, constants.COPYFILE_EXCL);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return path;
}

// Resolve links in the existing prefix even when the output itself is new.
export function assertOutputOutsideProject(project: string, output: string) {
  let prefix = resolve(output);
  let suffix = "";
  for (;;) {
    try {
      prefix = realpathSync(prefix);
      break;
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOENT" ||
        dirname(prefix) === prefix
      )
        throw error;
      suffix = join(basename(prefix), suffix);
      prefix = dirname(prefix);
    }
  }
  const local = relative(realpathSync(project), join(prefix, suffix));
  if (!isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep))
    throw new Error("Choose an output directory outside the source project");
}
