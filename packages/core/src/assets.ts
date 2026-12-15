export interface ProjectAsset {
  readonly id: string;
  readonly path: string;
  readonly mimeType: string;
  readonly sha256: string;
  readonly source: string;
  readonly license: string;
}

export interface AssetManifest {
  readonly schemaVersion: 1;
  readonly assets: readonly ProjectAsset[];
}

function record(
  input: unknown,
  keys: string[],
  where: string,
): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new TypeError(where + " must be an object");
  for (const key of Object.keys(input)) {
    if (!keys.includes(key))
      throw new TypeError(where + "." + key + " is unsupported");
  }
  return input as Record<string, unknown>;
}

export function parseAssetManifest(input: unknown): AssetManifest {
  const name = "assets/manifest.json";
  const manifest = record(input, ["schemaVersion", "assets"], name);
  if (manifest.schemaVersion !== 1)
    throw new TypeError(name + ": expected schemaVersion 1");
  if (!Array.isArray(manifest.assets))
    throw new TypeError(name + ": expected an assets array");
  const ids = new Set<string>();
  const paths = new Set<string>();
  const assets = manifest.assets.map((item: unknown, i: number) => {
    const where = name + " assets[" + i + "]";
    const { id, path, mimeType, sha256, source, license } = record(
      item,
      ["id", "path", "mimeType", "sha256", "source", "license"],
      where,
    );
    if (
      typeof id !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(id) ||
      ids.has(id)
    )
      throw new TypeError(
        where + ".id is invalid or duplicated: " + String(id),
      );
    if (
      typeof path !== "string" ||
      !isProjectFilePath(path) ||
      paths.has(path.toLowerCase())
    )
      throw new TypeError(
        where + ".path is invalid or duplicated: " + String(path),
      );
    if (
      typeof mimeType !== "string" ||
      !/^[a-z0-9][a-z0-9+.-]*\/[a-z0-9][a-z0-9+.-]*$/u.test(mimeType)
    )
      throw new TypeError(where + ".mimeType must be a lowercase media type");
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(sha256))
      throw new TypeError(where + ".sha256 must be a lowercase SHA-256 digest");
    if (
      typeof source !== "string" ||
      !source.trim() ||
      typeof license !== "string" ||
      !license.trim()
    )
      throw new TypeError(where + " needs a source and license");
    ids.add(id);
    paths.add(path.toLowerCase());
    return Object.freeze({ id, path, mimeType, sha256, source, license });
  });
  return Object.freeze({ schemaVersion: 1, assets: Object.freeze(assets) });
}

// Portable project-relative filenames, also used for compiled module URLs.
export function isProjectFilePath(path: string): boolean {
  return path
    .split("/")
    .every(
      (part) =>
        /^[\p{L}\p{M}\p{N}_. -]+$/u.test(part) &&
        !/[. ]$/u.test(part) &&
        !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    );
}

export function resourceUrl(path: string): string {
  return new URL(path, "http://zimotion.invalid/").pathname;
}
