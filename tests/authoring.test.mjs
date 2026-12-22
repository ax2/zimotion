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
  frameTextOverlap,
  overlapThresholds,
} from "../dist/packages/application/src/text-overlap.js";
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

test("text overlap compares complete frame coordinates, respects thresholds and keeps one stable example", () => {
  const a = {
    source: "canvas",
    node: 1,
    fontSize: 18,
    left: 0,
    top: 0,
    right: 100,
    bottom: 20,
    clip: { left: 0, top: 0, right: 300, bottom: 200 },
  };
  const b = { ...a, node: 2, left: 50, right: 150, top: 18, bottom: 38 };
  const check = (patch, other = "main") => {
    const scan = frameTextOverlap();
    scan.add("main", [a]);
    scan.add(other, [{ ...b, ...patch }]);
    return scan.result();
  };
  const edge = check({});
  assert.equal(edge.overlapRatio, 0.05);
  assert.deepEqual(edge.intersection, {
    left: 50,
    top: 18,
    right: 100,
    bottom: 20,
  });
  assert.equal(check({ left: 51, right: 151 }), undefined);
  assert.equal(
    check({ left: 0, right: 100, top: 18.1, bottom: 38.1 }),
    undefined,
  );
  assert.equal(
    check({ left: 99.2, right: 100.2, top: 0, bottom: 20 }),
    undefined,
  );
  assert.equal(check({ top: 20 }), undefined);
  assert.equal(check({ clipped: true }), undefined);
  assert.equal(check({ clip: { ...a.clip, right: 120 } }), undefined);
  assert.equal(check({ revealing: true }), undefined);
  assert.equal(check({ right: 50 }), undefined);
  assert.equal(check({ ...a, node: 2, repeatOf: 1 }), undefined);
  assert.equal(
    check({ ...a, node: 2, repeatOf: 1, left: 1, right: 101 }),
    undefined,
  );
  assert.equal(
    check({ ...a, node: 2, repeatOf: 1, left: 8, right: 108 }).code,
    "text_overlap",
  );
  assert.equal(check({ ...a, node: 2 }).overlapRatio, 1);
  assert.equal(check(a, "$captions").otherLayer, "$captions");
  const scan = frameTextOverlap();
  scan.add("top", [
    { ...a, source: "dom" },
    { ...b, node: 1, source: "dom", right: 125 },
  ]);
  assert.equal(scan.result(), undefined);
  scan.add("bottom", [b, { ...a, node: 3 }, { ...a, node: 4 }]);
  assert.equal(scan.result().other.node, 3);
  assert.equal(scan.result().layer, "top");
  assert.equal(scan.result().otherLayer, "bottom");
  assert.equal(frameTextOverlap().result(), undefined);
  const full = frameTextOverlap();
  assert.equal(
    full.add(
      "bounded",
      Array(overlapThresholds.maxLines).fill({ ...a, source: "dom" }),
    ).truncated,
    false,
  );
  assert.equal(full.add("overflow", [b]).truncated, true);
  assert.equal(full.result(), undefined);
});

test("tilted labels use the actual intersection across mirrored, clipped and collapsed shapes", () => {
  const label = (node, y) => ({
    source: "canvas",
    node,
    fontSize: 12,
    left: 10,
    right: 110,
    top: y,
    bottom: y + 60,
    corners: [
      [10, y],
      [110, y + 50],
      [110, y + 60],
      [10, y + 10],
    ],
    clip: { left: 0, top: 0, right: 240, bottom: 180 },
  });
  const check = (a, b) => {
    const scan = frameTextOverlap();
    scan.add("first", [a]);
    scan.add("second", [b]);
    return scan.result();
  };
  const a = label(1, 10);
  assert.equal(check(a, label(2, 22)), undefined);
  assert.equal(check(a, label(2, 20)), undefined);
  assert.equal(check(a, label(2, 19.6)), undefined);
  assert.equal(check(a, { ...label(2, 12), clipped: true }), undefined);
  const collapsed = [
    [10, 10],
    [110, 60],
    [110, 60],
    [10, 10],
  ];
  assert.equal(check(a, { ...a, corners: collapsed }), undefined);
  const b = label(2, 15);
  b.corners.reverse();
  for (const hit of [check(a, b), check(b, a)]) {
    assert.deepEqual(hit.intersection, {
      left: 10,
      top: 15,
      right: 110,
      bottom: 70,
    });
    assert.equal(hit.overlapRatio, 0.5);
    assert.ok(!("corners" in hit.example) && !("corners" in hit.other));
  }
  const title = {
    source: "dom",
    node: 1,
    fontSize: 12,
    clip: a.clip,
    left: 60,
    top: 10,
    right: 110,
    bottom: 70,
  };
  for (const hit of [check(a, title), check(title, a)]) {
    assert.equal(hit.overlapRatio, 0.5);
    assert.deepEqual(hit.intersection, {
      left: 60,
      top: 35,
      right: 110,
      bottom: 70,
    });
  }
});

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
