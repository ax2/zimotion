import { mixerFor } from "../../browser/src/audio.js";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { parseAssetManifest } from "../../core/src/assets.js";
import { selectProgramOutput } from "../../core/src/layered-project.js";
import { selectedOutput } from "../../core/src/outputs.js";
import type { ProgramOptions } from "../../core/src/outputs.js";
import { parseProject } from "../../core/src/project.js";
import type { Project } from "../../core/src/project.js";
import type { Resource, Resources } from "../../browser/src/renderer.js";
import { compileModules } from "./modules.js";
import { parseJson, projectReader, resourceUrl } from "./files.js";
import { AuthoringError } from "./diagnostics.js";

export interface ProjectSnapshot {
  readonly project: Project;
  readonly resources: Resources;
}

// Take the full snapshot before starting a browser or creating output.
export function openProject(
  directory: string,
  sources?: Map<string, Buffer>,
): ProjectSnapshot {
  const root = realpathSync(directory);
  const read = projectReader(root, sources);
  const filename = "zimotion.json";
  let project: Project;
  try {
    project = parseProject(parseJson(read(filename), filename));
  } catch (error) {
    if (error instanceof AuthoringError) throw error;
    throw new AuthoringError(
      "PROJECT_INVALID",
      filename,
      filename + ": " + String(error),
      "Correct the reported manifest field and check its project schema version.",
      { cause: error },
    );
  }
  const resources = new Map<string, Resource>();
  const modules = new Set<string>();
  const paths = new Map<string, string>();
  const declaredScripts = new Map<string, Buffer>();
  for (const scene of project.scenes) {
    if (scene.kind === "group") continue;
    const existing = paths.get(scene.entry.toLowerCase());
    if (existing === scene.entry) continue;
    if (existing)
      throw new Error("Inconsistent scene entry casing: " + scene.entry);
    paths.set(scene.entry.toLowerCase(), scene.entry);
    if (scene.kind === "typescript") modules.add(scene.entry);
    else
      resources.set(resourceUrl(scene.entry), {
        body: read(scene.entry),
        contentType: "text/html; charset=utf-8",
      });
  }
  const manifestPath = "assets/manifest.json";
  const bytes = read(manifestPath, true);
  if (bytes) {
    for (const asset of parseAssetManifest(parseJson(bytes, manifestPath))
      .assets) {
      if (
        paths.has(asset.path.toLowerCase()) ||
        ["zimotion.json", manifestPath, "__zimotion_scene__.html"].includes(
          asset.path.toLowerCase(),
        )
      )
        throw new Error(
          manifestPath + ": conflicting resource path " + asset.path,
        );
      const data = read(asset.path);
      if (createHash("sha256").update(data).digest("hex") !== asset.sha256)
        throw new AuthoringError(
          "ASSET_DIGEST",
          asset.path,
          manifestPath +
            ": SHA-256 mismatch for " +
            asset.id +
            " (" +
            asset.path +
            ")",
          "Restore the declared bytes, or update the SHA-256 in assets/manifest.json after an intentional edit.",
        );
      if (
        /\.m?js$/u.test(asset.path) &&
        ["text/javascript", "application/javascript"].includes(asset.mimeType)
      ) {
        declaredScripts.set(asset.path, data);
        modules.add(asset.path);
      }
      resources.set(resourceUrl(asset.path), {
        body: data,
        contentType: asset.mimeType,
      });
    }
  }
  try {
    mixerFor(project, resources);
  } catch (error) {
    throw new AuthoringError(
      "AUDIO_INVALID",
      "zimotion.json",
      String(error),
      "Check the declared audio/wav asset, sample rate, channels, offset and duration.",
      { cause: error },
    );
  }
  compileModules(read, [...modules], resources, declaredScripts);
  return { project, resources };
}

export function selectSnapshot(
  source: ProjectSnapshot,
  options: ProgramOptions,
): ProjectSnapshot {
  if (options.variant === undefined && options.inputs === undefined)
    return source;
  try {
    if (source.project.schemaVersion !== 2)
      throw new TypeError(
        "Use a v2 project to select declared outputs or change inputs",
      );
    return {
      project: selectProgramOutput(source.project, options),
      resources: source.resources,
    };
  } catch (error) {
    throw new AuthoringError(
      "PROGRAM_INPUT",
      "zimotion.json",
      String(error),
      "Use check to list outputs and default input types. Supply an existing output id and a JSON object with matching names and types.",
      { cause: error },
    );
  }
}

export function openProgram(directory: string, options: ProgramOptions = {}) {
  return selectSnapshot(openProject(directory), options);
}

export function activeOutput(project: Project) {
  return project.schemaVersion === 2 ? selectedOutput(project) : undefined;
}
