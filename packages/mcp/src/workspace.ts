import { lstat, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { isProjectFilePath } from "../../core/src/index.js";
import { AuthoringError } from "../../application/src/v1.js";

function badPath(path: string) {
  return new AuthoringError(
    "WORKSPACE_PATH",
    path,
    "Choose a relative path inside the ZiMotion workspace without links or device names",
    "Use a workspace-relative path such as projects/film.zim and use / between segments.",
  );
}

function notFound(path: string) {
  return new AuthoringError(
    "WORKSPACE_MISSING",
    path,
    "The workspace path does not exist",
    "Create the input first or check its workspace-relative spelling.",
  );
}

function inside(root: string, target: string) {
  const local = relative(root, target);
  return !isAbsolute(local) && local !== ".." && !local.startsWith(".." + sep);
}

export async function openWorkspace(directory: string) {
  if (!isAbsolute(directory)) throw badPath(directory);
  const root = await realpath(directory);
  if (!(await stat(root)).isDirectory()) throw badPath(directory);

  return async function workspacePath(path: string, allowNew = false) {
    const parts = path.split("/");
    if (
      !isProjectFilePath(path) ||
      parts.some((part) => /^(?:com|lpt)[¹²³](?:\.|$)/iu.test(part))
    )
      throw badPath(path);

    let current = root;
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      try {
        const entry = await lstat(current);
        if (entry.isSymbolicLink() || !inside(root, await realpath(current)))
          throw badPath(path);
        if (index < parts.length - 1 && !entry.isDirectory())
          throw badPath(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        if (!allowNew) throw notFound(path);
        return join(current, ...parts.slice(index + 1));
      }
    }
    return current;
  };
}
