import { readFileSync, realpathSync, statSync } from "node:fs";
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

// All host reads of project-controlled paths pass through this boundary.
export function readProjectFile(root: string, path: string): Buffer;
export function readProjectFile(
  root: string,
  path: string,
  optional: true,
): Buffer | undefined;
export function readProjectFile(
  root: string,
  path: string,
  optional = false,
): Buffer | undefined {
  if (!isProjectFilePath(path))
    throw new Error("Invalid project-relative path: " + path);
  let target: string;
  try {
    target = realpathSync(resolve(root, path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (optional) return undefined;
    throw new Error("Missing project file: " + path, { cause: error });
  }
  const local = relative(root, target);
  if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep))
    throw new Error("Path resolves outside the project: " + path);
  if (!statSync(target).isFile())
    throw new Error("Expected a project file: " + path);
  return readFileSync(target);
}

export function parseJson(bytes: Buffer, path: string): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    throw new Error(path + ": " + String(error), { cause: error });
  }
}

export function resourceUrl(path: string): string {
  return new URL(path, "http://zimotion.invalid/").pathname;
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
