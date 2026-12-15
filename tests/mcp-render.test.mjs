import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { call, connectMcp, waitJob } from "../examples/m2/mcp-client.mjs";
import fixture from "../examples/m2/afterlight-plan.json" with { type: "json" };

test(
  "an external MCP client revises one shot, reviews rendered images and resumes a video job across connections",
  { timeout: 180000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-mcp-render-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    let client = await connectMcp(root);
    try {
      const draft = structuredClone(fixture);
      draft.request.durationSeconds = 6;
      draft.outline.storyboard.forEach((shot) => {
        shot.durationSeconds = 2;
      });
      const edit = structuredClone(draft);
      edit.outline.storyboard[1].title = "明暗的褶皱";
      for (const [name, plan] of [
        ["draft.zim", draft],
        ["edited.zim", edit],
      ]) {
        const { structuredContent: project } = await call(client, "build", {
          destination: name,
          plan,
        });
        // Use the same layout at lower resolution for continuous integration.
        const manifest = join(project.directory, "zimotion.json");
        const spec = JSON.parse(await readFile(manifest, "utf8"));
        await writeFile(
          manifest,
          JSON.stringify({ ...spec, width: 640, height: 360 }),
        );
      }
      const frames = [45, 105, 165];
      const { structuredContent: draftReview } = await call(client, "preview", {
        project: "draft.zim",
        output: "draft",
        frames,
      });
      const { structuredContent: editReview } = await call(client, "preview", {
        project: "edited.zim",
        output: "edited",
        frames,
      });
      const samples = [];
      for (const frame of frames) {
        const filename = String(frame).padStart(6, "0") + ".png";
        const before = await readFile(
          join(dirname(draftReview.page), "frames", filename),
        );
        const after = await readFile(
          join(dirname(editReview.page), "frames", filename),
        );
        if (frame === 105) assert.notDeepEqual(before, after);
        else assert.deepEqual(before, after);
        samples.push(after);
      }
      const image = await call(client, "snapshot", {
        project: "edited.zim",
        frame: 105,
        output: "review.png",
      });
      const png = Buffer.from(
        image.content.find((item) => item.type === "image").data,
        "base64",
      );
      assert.deepEqual(png, samples[1]);
      assert.deepEqual(png, await readFile(image.structuredContent.path));
      const cover = await call(client, "cover", {
        title: "光的余响",
        output: "cover.png",
        style: "ink",
        effect: "glow",
        format: "square",
      });
      assert.equal(cover.structuredContent.width, 1080);
      assert.equal(cover.structuredContent.height, 1080);
      assert.ok(cover.content.some((item) => item.type === "image"));
      const { structuredContent: job } = await call(client, "render", {
        project: "edited.zim",
        workers: 2,
      });
      await call(client, "job", { id: job.id, action: "cancel" });
      const cancelled = await waitJob(client, job.id);
      assert.equal(cancelled.phase, "cancelled");
      const { structuredContent: resumed } = await call(client, "job", {
        id: job.id,
        action: "resume",
      });
      assert.equal(resumed.attempt, 2);
      await client.close();
      client = await connectMcp(root, "legacy");
      const done = await waitJob(client, job.id);
      assert.equal(done.phase, "succeeded", done.diagnostic);
      assert.equal(done.output.stream.nb_read_frames, 180);
      assert.ok((await readFile(done.output.video)).length > 0);
      for (const [index, frame] of frames.entries()) {
        const path = join(
          done.output.frames,
          `${String(frame).padStart(6, "0")}.png`,
        );
        assert.deepEqual(await readFile(path), samples[index]);
      }
    } finally {
      await client.close();
    }
  },
);
