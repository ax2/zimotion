import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  checkProject,
  exportProject,
  initProject,
  openProject,
} from "../dist/packages/application/src/v1.js";
const cli = fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url));
const exec = promisify(execFile);
const run = (cwd, ...args) =>
  exec(process.execPath, [cli, ...args], { cwd, windowsHide: true });
async function rejects(command, code, reason) {
  await assert.rejects(command, (error) => {
    assert.equal(error.code, code, error.stderr);
    assert.equal(error.stdout, "");
    const report = JSON.parse(error.stderr);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.code, reason);
    assert.ok(report.location && report.hint);
    return true;
  });
}

test("v1 authoring creates editable starters and reports actionable CLI and asset errors", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-author-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "中文 工程");
  await mkdir(project);
  const start = JSON.parse((await run(project, "init", ".")).stdout);
  assert.equal(start.projectVersion, 1);
  assert.deepEqual(start.files.sort(), [
    "scenes/rings.html",
    "scenes/seek.ts",
    "zimotion.json",
  ]);
  await rejects(run(root, "init", project), 1, "OUTPUT_EXISTS");
  await rejects(run(root, "check", project, "--frame", "x"), 2, "CLI_USAGE");
  await rejects(
    run(root, "preview", project, "preview", "--frame", "4", "--all"),
    2,
    "CLI_USAGE",
  );
  await rejects(run(root, "jobs", "remove", project), 2, "CLI_USAGE");
  for (const kind of ["html", "typescript"]) {
    const dest = join(root, kind);
    await initProject(dest, kind);
    assert.equal((await checkProject(dest)).shots, 1);
  }
  const file = join(project, "zimotion.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  manifest.width = 321;
  await writeFile(file, JSON.stringify(manifest));
  await rejects(run(root, "check", project), 1, "VIDEO_SIZE");
  const image = JSON.parse(
    (await run(root, "check", project, "--target", "image")).stdout,
  );
  assert.deepEqual(image.sampledFrames, []);
  await mkdir(join(project, "assets"));
  await writeFile(
    join(project, "assets", "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      assets: [
        {
          id: "font",
          path: "assets/body.woff2",
          mimeType: "font/woff2",
          source: "fixture",
          license: "OFL",
          sha256: "0".repeat(64),
        },
      ],
    }),
  );
  await assert.rejects(run(root, "check", project), (error) => {
    const report = JSON.parse(error.stderr);
    assert.equal(error.code, 1);
    assert.equal(report.code, "FILE_MISSING");
    assert.equal(report.location, "assets/body.woff2");
    assert.match(report.hint, /Restore/);
    return true;
  });
  await writeFile(join(project, "assets", "body.woff2"), "changed");
  await rejects(run(root, "check", project), 1, "ASSET_DIGEST");
});

test("portable source export carries transitive authored bytes and notices and excludes unrelated files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-export-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "original"),
    out = join(root, "exported");
  await initProject(project);
  const entry = join(project, "scenes", "seek.ts");
  await writeFile(
    entry,
    'import {shade} from "./palette.js";\n' +
      (await readFile(entry, "utf8")).replace('"#141022"', "shade"),
  );
  await writeFile(
    join(project, "scenes", "palette.ts"),
    'export const shade="#141022";',
  );
  await mkdir(join(project, "assets"));
  const asset = Buffer.from("body{color:green}");
  await writeFile(join(project, "assets", "style.css"), asset);
  await writeFile(join(project, "assets", "OFL.txt"), "fixture notice");
  await writeFile(join(project, "notes.md"), "hand-off");
  await writeFile(join(project, ".env"), "private test marker");
  await writeFile(
    join(project, "assets", "manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      assets: [
        {
          id: "css",
          path: "assets/style.css",
          mimeType: "text/css",
          sha256: createHash("sha256").update(asset).digest("hex"),
          source: "test",
          license: "MIT",
        },
      ],
    }),
  );
  await assert.rejects(exportProject(project, join(project, "bad")), /outside/);
  await assert.rejects(
    exportProject(project, out, ["../secret"]),
    /Invalid project-relative/,
  );
  const source = openProject(project);
  const copy = await exportProject(project, out, ["notes.md"]);
  assert.ok(copy.files.includes("scenes/palette.ts"));
  assert.ok(copy.files.includes("assets/OFL.txt"));
  assert.ok(copy.files.includes("notes.md"));
  assert.ok(!copy.files.includes(".env"));
  assert.deepEqual(
    await readFile(join(out, "scenes", "seek.ts")),
    await readFile(entry),
  );
  await assert.rejects(exportProject(project, out), /exist/);
  const moved = join(root, "交付");
  await rename(out, moved);
  await rm(project, { recursive: true });
  const rebuilt = openProject(moved);
  assert.deepEqual(rebuilt, source);
  assert.equal((await readdir(moved)).includes(".zimotion-write"), false);
  await assert.rejects(access(join(moved, ".env")));
});

test("concurrent initialization has one publisher and preserves its complete project", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-empty-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const results = await Promise.allSettled([
    initProject(root, "html"),
    initProject(root, "typescript"),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal((await checkProject(root)).scenes, 1);
  assert.deepEqual((await readdir(root)).sort(), ["scenes", "zimotion.json"]);
});
