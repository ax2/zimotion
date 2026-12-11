import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { parseAssetManifest } from "../../core/src/assets.js";
import { parseProject } from "../../core/src/project.js";
import type { Project } from "../../core/src/project.js";
import type { Resource, Resources } from "../../browser/src/renderer.js";
import { compileModules } from "./modules.js";
import { parseJson, readProjectFile, resourceUrl } from "./files.js";

export interface ProjectSnapshot {
  readonly project: Project;
  readonly resources: Resources;
}

// Take the full snapshot before starting a browser or creating output.
export function openProject(directory: string): ProjectSnapshot {
  const root = realpathSync(directory);
  const filename = "zimotion.json";
  let project: Project;
  try {
    project = parseProject(
      parseJson(readProjectFile(root, filename), filename),
    );
  } catch (error) {
    throw new Error(filename + ": " + String(error), { cause: error });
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
        body: readProjectFile(root, scene.entry),
        contentType: "text/html; charset=utf-8",
      });
  }
  const manifestPath = "assets/manifest.json";
  const bytes = readProjectFile(root, manifestPath, true);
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
      const data = readProjectFile(root, asset.path);
      if (createHash("sha256").update(data).digest("hex") !== asset.sha256)
        throw new Error(
          manifestPath +
            ": SHA-256 mismatch for " +
            asset.id +
            " (" +
            asset.path +
            ")",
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
  compileModules(root, [...modules], resources, declaredScripts);
  return { project, resources };
}
