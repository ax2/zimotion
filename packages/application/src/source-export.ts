import { constants, realpathSync } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  rm,
  rmdir,
  writeFile,
  copyFile,
  unlink,
} from "node:fs/promises";
import { dirname, join, posix, resolve } from "node:path";
import { isProjectFilePath } from "../../core/src/assets.js";
import { parseProject } from "../../core/src/project.js";
import { AuthoringError, assertAuthoringActive } from "./diagnostics.js";
import {
  assertOutputOutsideProject,
  projectReader,
  resolveProjectPath,
} from "./files.js";
import { openProject } from "./project.js";
import type { ProjectSnapshot } from "./project.js";

export type Template = "html" | "typescript" | "mixed" | "program" | "page";

function existing(root: string) {
  return new AuthoringError(
    "OUTPUT_EXISTS",
    root,
    "Destination already exists or is not empty: " + root,
    "Choose a new directory. init also accepts an empty directory.",
  );
}

export async function publishSources(
  directory: string,
  files: ReadonlyMap<string, Buffer>,
  allowEmpty: boolean,
  reference?: ProjectSnapshot,
  changed?: readonly string[],
  signal?: AbortSignal,
) {
  assertAuthoringActive(signal);
  const root = resolve(directory);
  await mkdir(dirname(root), { recursive: true });
  let created = false;
  try {
    await mkdir(root);
    created = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    if (!allowEmpty || (await readdir(root)).length) throw existing(root);
  }
  // A fixed staging directory also arbitrates concurrent initializers of an empty directory.
  const stage = join(root, ".zimotion-write");
  try {
    await mkdir(stage);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw existing(root);
    throw error;
  }
  const published: string[] = [];
  const folders = new Set<string>();
  let done = false;
  try {
    // The manifest is published last, after verification of the portable source tree.
    const paths = [...files.keys()].filter((p) => p !== "zimotion.json").sort();
    paths.push("zimotion.json");
    for (const path of paths) {
      assertAuthoringActive(signal);
      if (
        !isProjectFilePath(path) ||
        path.split("/")[0]?.toLowerCase() === ".zimotion-write"
      )
        throw new Error("Invalid exported path: " + path);
      const target = join(stage, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, files.get(path)!, { flag: "wx" });
    }
    const used = changed ? new Map<string, Buffer>() : undefined;
    const rebuilt = openProject(stage, used);
    if (changed && used)
      for (const name of changed)
        if (!used.has(name))
          throw new AuthoringError(
            "SOURCE_UNREFERENCED",
            name,
            "Changed file is not an active project dependency",
            "Reference the module in the project or another scene file before submitting the change.",
          );
    if (
      reference &&
      (JSON.stringify(reference.project) !== JSON.stringify(rebuilt.project) ||
        reference.resources.size !== rebuilt.resources.size ||
        [...reference.resources].some(([url, a]) => {
          const b = rebuilt.resources.get(url);
          return (
            !b ||
            a.contentType !== b.contentType ||
            !Buffer.from(a.body).equals(Buffer.from(b.body))
          );
        }))
    )
      throw new Error("Exported project differs from its source snapshot");
    for (const path of paths) {
      assertAuthoringActive(signal);
      let parent = root;
      for (const part of path.split("/").slice(0, -1)) {
        parent = join(parent, part);
        if (!folders.has(parent)) {
          await mkdir(parent);
          folders.add(parent);
        }
      }
      const target = join(root, path);
      await copyFile(join(stage, path), target, constants.COPYFILE_EXCL);
      published.push(target);
    }
    assertAuthoringActive(signal);
    done = true;
    return {
      schemaVersion: 1 as const,
      directory: root,
      files: paths,
      projectVersion: rebuilt.project.schemaVersion,
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
    if (!done) {
      for (const path of published.reverse()) await unlink(path);
      for (const path of [...folders].reverse()) await removeEmpty(path);
      if (created) await removeEmpty(root);
    }
  }
}
async function removeEmpty(path: string) {
  try {
    await rmdir(path);
  } catch (error) {
    if (
      !["ENOENT", "ENOTEMPTY", "EEXIST"].includes(
        (error as NodeJS.ErrnoException).code ?? "",
      )
    )
      throw error;
  }
}

export async function initProject(
  directory: string,
  template: Template = "mixed",
  options: { readonly controls?: boolean } = {},
) {
  if (!["html", "typescript", "mixed", "program", "page"].includes(template))
    throw new RangeError("Unknown project template: " + template);
  const starter = template === "program" || template === "page";
  if (options.controls !== undefined && typeof options.controls !== "boolean")
    throw new TypeError("Expected boolean controls");
  if (options.controls && !starter)
    throw new RangeError("Use --controls with --template program or page");
  const examples = new URL(
    starter
      ? "../../../../packages/application/templates/"
      : "../../../../examples/m0/",
    import.meta.url,
  );
  let manifest = await readFile(
    new URL(template + ".zim/zimotion.json", examples),
  );
  if (options.controls) {
    const controls: unknown = JSON.parse(
      await readFile(new URL("controls.json", examples), "utf8"),
    );
    const base = parseProject(JSON.parse(manifest.toString("utf8")));
    manifest = Buffer.from(
      JSON.stringify({ ...base, controls }, null, 2) + "\n",
    );
  }
  const input: unknown = JSON.parse(manifest.toString("utf8"));
  const project = parseProject(input);
  const files = new Map([["zimotion.json", manifest]]);
  for (const scene of project.scenes) {
    if (scene.kind === "group") continue;
    const path =
      scene.kind === "html"
        ? scene.entry
        : scene.entry.replace(/\.js$/u, ".ts");
    files.set(
      path,
      await readFile(
        new URL((starter ? template : scene.kind) + ".zim/" + path, examples),
      ),
    );
  }
  return publishSources(directory, files, true);
}

export async function exportProject(
  directory: string,
  destination: string,
  include: readonly string[] = [],
) {
  assertOutputOutsideProject(directory, destination);
  const { files, snapshot } = await collectSources(directory, include);
  return publishSources(destination, files, false, snapshot);
}
export async function collectSources(
  directory: string,
  include: readonly string[] = [],
) {
  const root = realpathSync(directory);
  const files = new Map<string, Buffer>();
  const snapshot = openProject(root, files);
  const read = projectReader(root, files);
  for (const path of include) read(path);
  const directories = new Set(["."]);
  for (const path of files.keys()) {
    for (
      let dir = posix.dirname(path);
      !directories.has(dir);
      dir = posix.dirname(dir)
    )
      directories.add(dir);
  }
  for (const dir of directories) {
    for (const name of await readdir(resolveProjectPath(root, dir))) {
      if (/^(?:licen[cs]e|copying|notice|ofl)(?:\.(?:txt|md))?$/iu.test(name))
        read(posix.join(dir, name));
    }
  }
  return { files, snapshot };
}
