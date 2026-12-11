import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  rename,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openProject } from "../dist/packages/application/src/project.js";

const project = {
  schemaVersion: 1,
  width: 160,
  height: 90,
  fps: { numerator: 30, denominator: 1 },
  durationFrames: 2,
  scenes: [
    {
      id: "scene",
      kind: "typescript",
      entry: "scenes/a.mjs",
      startFrame: 0,
      endFrame: 2,
    },
  ],
};
const css = "h1 { color: tomato }";
const asset = {
  id: "style",
  path: "assets/标题 样式.css",
  mimeType: "text/css",
  sha256: createHash("sha256").update(css).digest("hex"),
  source: "fixture",
  license: "MIT",
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion directory "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "example.zim");
  await mkdir(join(dir, "scenes"), { recursive: true });
  await mkdir(join(dir, "assets"));
  const put = (path, text) => writeFile(join(dir, path), text);
  const manifest = (assets) =>
    put("assets/manifest.json", JSON.stringify({ schemaVersion: 1, assets }));
  await put("zimotion.json", JSON.stringify(project));
  await put(
    "scenes/a.mts",
    'import {value} from "./b.js"; export const result: number = value;',
  );
  await put("scenes/a.mjs", "outdated build");
  await put("scenes/b.ts", "export const value: number = 42;");
  await put(asset.path, css);
  await manifest([asset]);
  return { dir, root, put, manifest };
}

test("directory snapshots compile .mts and imported TS, prefer sources, and retain declared bytes", async (t) => {
  const { dir, root, put } = await fixture(t);
  await put("unused.txt", "private fixture");
  const first = openProject(dir);
  assert.deepEqual(
    [...first.resources.keys()].sort(),
    [
      "/scenes/a.mjs",
      "/scenes/b.js",
      "/assets/" + encodeURIComponent("标题 样式.css"),
    ].sort(),
  );
  assert.match(
    first.resources.get("/scenes/a.mjs").body,
    /export const result = value/,
  );
  await put("scenes/b.ts", "export const value = 7;");
  assert.match(first.resources.get("/scenes/b.js").body, /42/);
  const other = join(root, "different name");
  await rename(dir, other);
  assert.match(openProject(other).resources.get("/scenes/b.js").body, /7/);
});

test("directory loader reports source type errors, bad imports, missing entries and unknown versions", async (t) => {
  const { dir, put } = await fixture(t);
  await put("scenes/b.ts", 'export const value: number = "wrong";');
  assert.throws(() => openProject(dir), /scenes\/b\.ts\(1,\d+\).*TS2322/s);
  for (const specifier of ["../../outside.js", "node:fs", "./missing.js"]) {
    await put("scenes/a.mts", 'import "' + specifier + '"; export {};');
    assert.throws(
      () => openProject(dir),
      (error) =>
        error.message.includes("scenes/a.mts") &&
        error.message.includes(specifier),
    );
  }
  await put("scenes/a.mts", 'const path = "./b.js"; import(path);');
  assert.throws(() => openProject(dir), /literal module path/);
  await put("zimotion.json", JSON.stringify({ ...project, schemaVersion: 3 }));
  assert.throws(() => openProject(dir), /zimotion.json.*schemaVersion/);
});

test("asset manifest rejects missing, changed, conflicting and nonportable files", async (t) => {
  const { dir, manifest, put } = await fixture(t);
  for (const [assets, message] of [
    [[{ ...asset, path: "../outside.txt" }], /path/],
    [[{ ...asset, path: "assets/missing.css" }], /assets\/missing.css/],
    [[{ ...asset, sha256: "0".repeat(64) }], /SHA-256 mismatch.*style/],
    [[asset, asset], /duplicated/],
    [[asset, { ...asset, id: "other" }], /path.*duplicated/],
    [[{ ...asset, path: "scenes/a.mjs" }], /conflicting resource/],
    [[{ ...asset, license: "" }], /license/],
  ]) {
    await manifest(assets);
    assert.throws(() => openProject(dir), message);
  }
  await put("scenes/B.js", css);
  await manifest([{ ...asset, path: "scenes/B.js" }]);
  assert.throws(() => openProject(dir), /Inconsistent module path casing/);
  await put("assets/manifest.json", '{"schemaVersion":2,"assets":[]}');
  assert.throws(() => openProject(dir), /manifest.json.*schemaVersion/);
  await put("assets/manifest.json", "{");
  assert.throws(() => openProject(dir), /assets\/manifest.json/);
});

test("folder-backed assets and modules must resolve inside the selected project", async (t) => {
  const { dir, root, manifest, put } = await fixture(t);
  const elsewhere = join(root, "elsewhere");
  await mkdir(elsewhere);
  await writeFile(join(elsewhere, "style.css"), css);
  await symlink(
    elsewhere,
    join(dir, "link"),
    process.platform === "win32" ? "junction" : "dir",
  );
  await manifest([{ ...asset, path: "link/style.css" }]);
  assert.throws(() => openProject(dir), /outside the project: link\/style.css/);
  await manifest([]);
  await writeFile(join(elsewhere, "b.ts"), "export const value=12;");
  await put("scenes/a.mts", 'export {value} from "../link/b.js";');
  assert.throws(() => openProject(dir), /outside the project: link\/b.ts/);
});

test("compiled JS entries keep their bytes and include dependencies and shared modules once", async (t) => {
  const { dir, put, manifest } = await fixture(t);
  await rm(join(dir, "scenes/a.mts"));
  await rm(join(dir, "scenes/b.ts"));
  const entry =
    'import {value} from "./b.js"; export default { version:1, render(){return value} };';
  await put("scenes/a.mjs", entry);
  await put("scenes/b.js", 'export {n as value} from "./c.mjs";');
  await put("scenes/c.mjs", "export const n=42;");
  await manifest([]);
  const { resources } = openProject(dir);
  assert.equal(resources.get("/scenes/a.mjs").body.toString(), entry);
  assert.deepEqual([...resources.keys()].sort(), [
    "/scenes/a.mjs",
    "/scenes/b.js",
    "/scenes/c.mjs",
  ]);
});
