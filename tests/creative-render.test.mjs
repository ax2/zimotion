import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  editCreativePlan,
  readCreativeJson,
  buildCreativeProject,
  openProject,
} from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";
import fixture from "../examples/m2/afterlight-plan.json" with { type: "json" };

test(
  "the editable creative storyboard changes the requested shot and renders consistently across seek orders",
  { timeout: 120_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-creative-render-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    async function capture(plan, name, frames) {
      const { directory } = await buildCreativeProject(plan, join(root, name));
      const { project, resources } = openProject(directory);
      const renderer = await createBrowserRenderer(
        project,
        resources,
        browserOptions(),
      );
      try {
        const result = [];
        for (const frame of frames) result.push(await renderer.capture(frame));
        return result;
      } finally {
        await renderer.close();
      }
    }
    const [detail, closing, opening, repeat] = await capture(
      fixture,
      "original",
      [132, 250, 47, 132],
    );
    assert.deepEqual(detail, repeat);
    assert.notDeepEqual(detail, closing);
    assert.notDeepEqual(detail, opening);
    const report = await editCreativePlan(fixture, join(root, "edit.json"), {
      shot: "shot-2",
      title: "折叠的光",
      caption: "<script>VISIBLE, NOT CODE</script>",
    });
    const edit = await readCreativeJson(report.path);
    const [editOpening, editDetail, editClosing] = await capture(
      edit,
      "edit",
      [47, 132, 250],
    );
    assert.deepEqual(editOpening, opening);
    assert.notDeepEqual(editDetail, detail);
    assert.deepEqual(editClosing, closing);
    const portrait = structuredClone(fixture);
    portrait.request.format = "portrait";
    const [direct] = await capture(portrait, "portrait-direct", [250]);
    const [, , afterReveal] = await capture(
      portrait,
      "portrait-sequential",
      [180, 190, 250],
    );
    assert.deepEqual(direct, afterReveal);
    for (const [format, height] of [
      ["portrait", 1920],
      ["square", 1080],
    ]) {
      const variant = structuredClone(fixture);
      variant.request.format = format;
      variant.outline.brief.title = variant.outline.storyboard[2].title =
        "光的余响".repeat(8);
      variant.outline.storyboard[2].caption = "沿着光纹看见它折叠的方式".repeat(
        4,
      );
      const [first, still, same] = await capture(
        variant,
        format,
        [0, 250, 250],
      );
      assert.equal(still.readUInt32BE(16), 1080);
      assert.equal(still.readUInt32BE(20), height);
      assert.deepEqual(still, same);
      assert.notDeepEqual(first, still);
    }
  },
);
