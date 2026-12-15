import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { contactSheet } from "../dist/packages/application/src/thumbnail.js";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  buildCreativeProject,
  createArtwork,
  createCreativePlan,
  openProject,
  parseCreativePlan,
} from "../dist/packages/application/src/v1.js";
import { selectionPage } from "../dist/packages/application/src/selection-page.js";
import example from "../examples/m2/afterlight-plan.json" with { type: "json" };

test("create rejects unknown controls or destinations before rendering and escapes page content", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-options-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, "new");
  for (const options of [
    {},
    { title: " " },
    { title: "花", seed: " " },
    { title: "海", style: "../x" },
    { title: "字".repeat(33) },
    { title: "雨", script: "missing" },
  ])
    await assert.rejects(createArtwork(dir, options));
  assert.deepEqual(await readdir(root), []);
  await writeFile(join(root, "mine"), "keep");
  await assert.rejects(createArtwork(root, { title: "海浪" }), {
    code: "OUTPUT_EXISTS",
  });
  assert.equal(await readFile(join(root, "mine"), "utf8"), "keep");
  const page = selectionPage("<script>notMarkup</script> & 天地", [
    { style: "bloom", name: "流光" },
  ]);
  assert.ok(!page.includes("<script>"));
  assert.ok(page.includes("&lt;script&gt;notMarkup&lt;/script&gt; &amp; 天地"));
  const cli = promisify(execFile);
  for (const args of [
    [],
    ["--title", "字".repeat(33)],
    ["--title", "万物有声", "--style", "unknown"],
  ])
    await assert.rejects(
      cli(process.execPath, ["scripts/zimotion.mjs", "create", dir, ...args], {
        windowsHide: true,
      }),
      { code: 2 },
    );
});

test("a provider and local builder share the typed artwork program, seeds, shot IDs and strict silent-shot rules", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-art-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const shot = { ...example.outline.storyboard[0], title: "", caption: "" };
  const plan = structuredClone(example);
  plan.outline.storyboard[0] = shot;
  assert.throws(() => parseCreativePlan(plan), { code: "CREATIVE_INPUT" });
  plan.request.seed = "ocean";
  for (const motif of ["bloom", "tide"]) {
    plan.outline.assetPlan.motif = motif;
    const parsed = await createCreativePlan(plan.request, {
      async generateOutline() {
        return plan.outline;
      },
    });
    assert.deepEqual(parsed, plan);
    const { directory, files } = await buildCreativeProject(
      parsed,
      join(root, motif),
    );
    assert.deepEqual(
      files,
      [
        "scenes/content.ts",
        "scenes/program.ts",
        "scenes/stage.ts",
        "scenes/" + motif + ".ts",
      ]
        .sort()
        .concat(["zimotion.json"]),
    );
    const { project, resources } = openProject(directory);
    assert.equal(project.shots[1].id, "shot-2");
    assert.equal(project.shots[1].scene, motif);
    assert.equal(project.durationFrames, 300);
    assert.ok(resources.has("/scenes/" + motif + ".js"));
    assert.equal(project.inputs.seed, "ocean");
  }
  for (const changes of [{ title: "  " }, { caption: "stray" }]) {
    plan.outline.storyboard[0] = { ...shot, ...changes };
    assert.throws(() => parseCreativePlan(plan), { code: "CREATIVE_INPUT" });
  }
});

test("contact sheets preserve global frame numbers, diagnostics and aspect even at the review limit", () => {
  const source = new PNG({ width: 1, height: 1 });
  source.data.fill(Buffer.from([40, 150, 180, 255]));
  const frames = Array.from({ length: 48 }, (_, i) => i * 5);
  for (const [width, height] of [
    [1920, 1080],
    [1, 2000],
    [1600, 1],
  ]) {
    const sheet = contactSheet(width, height, frames);
    assert.throws(() => sheet.add(3, source, true), /Unknown/);
    for (const frame of frames) sheet.add(frame, source, frame === 10);
    const image = PNG.sync.read(sheet.png());
    assert.ok(image.data.includes(Buffer.from([255, 171, 98, 255])));
    assert.ok(image.data.includes(Buffer.from([220, 222, 223, 255])));
    assert.ok(image.data.includes(source.data));
    assert.ok(image.width * image.height < 6500000);
  }
});
