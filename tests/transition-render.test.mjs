import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import {
  setShotTransition,
  openProject,
  inspectFrame,
  reviewProject,
  startRenderJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";
const ref = (id, scene, startFrame, endFrame, sourceStartFrame = 0) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame,
});
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-transition-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const dir = join(root, "old.zim"),
    dest = join(root, "new.zim");
  const project = {
    schemaVersion: 2,
    width: 192,
    height: 108,
    durationFrames: 14,
    fps: { numerator: 24, denominator: 1 },
    scenes: [
      { id: "red", kind: "typescript", entry: "ink.js", durationFrames: 6 },
      {
        id: "card",
        kind: "group",
        durationFrames: 6,
        layers: [ref("to", "red", 0, 6)],
      },
      { id: "blue", kind: "html", entry: "label.html", durationFrames: 12 },
    ],
    shots: [
      ref("one", "card", 0, 4, 2),
      ref("two", "blue", 4, 10, 1),
      {
        ...ref("three", "card", 10, 14),
        transition: {
          kind: "wipe",
          frames: 4,
          tail: "continue",
          easing: "linear",
        },
      },
    ],
    captions: [
      {
        id: "text",
        mode: "overlay",
        cues: [{ startFrame: 4, endFrame: 8, text: "Voice" }],
      },
    ],
    audio: [
      {
        id: "music",
        startFrame: 0,
        endFrame: 14,
        gain: 0.14,
        source: { kind: "tone", frequency: 220 },
      },
    ],
  };
  await mkdir(dir);
  await writeFile(join(dir, "zimotion.json"), JSON.stringify(project));
  await writeFile(
    join(dir, "ink.ts"),
    `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,f)=>{
 const global=f.audio!.globalFrame;
 if ((global>=4 && global<8)!==Boolean(f.captions!.cues.length)) throw new Error("Wrong caption clock");
 c.fillStyle="rgb("+(120+10*f.frame)+","+(10*global)+",0)";
 c.fillRect(0,0,innerWidth,innerHeight);
});`,
  );
  await writeFile(
    join(dir, "label.html"),
    `<!doctype html><html><body><script>
window.zimotion.onFrame(({frame})=>{document.body.style.background="rgb(0,0,"+(100+10*frame)+")";});
</script></body></html>`,
  );
  const edit = await setShotTransition(dir, dest, {
    kind: "fade",
    frames: 5,
    easing: "linear",
    shot: "two",
  });
  return { root, dir, dest, edit };
}
test(
  "editing one cut holds a group while the live sound advances, continues the next cut and preserves every other frame",
  { timeout: 120000 },
  async (t) => {
    const { root, dir, dest, edit } = await fixture(t);
    assert.equal(edit.transition.tail, "hold");
    const all = Array.from({ length: 14 }, (_, i) => i);
    const review = await reviewProject(
      dir,
      dest,
      join(root, "review"),
      "two",
      all,
      browserOptions(),
    );
    assert.equal(review.verdict, "target_only");
    assert.deepEqual(review.targetFrames, [4, 5, 6, 7]);
    assert.equal(review.composites.before.placements, 1);
    assert.equal(review.composites.after.sampledPlacements, 2);
    const { samples } = JSON.parse(await readFile(review.report, "utf8"));
    const source = openProject(dest);
    const job = await startRenderJob(dest, join(root, "jobs"), 2);
    const done = await waitForJob(job.directory, AbortSignal.timeout(90000));
    assert.equal(done.phase, "succeeded", done.diagnostic);
    assert.equal(done.output.stream.nb_read_frames, 14);
    assert.equal(done.output.stream.audio.samples, 28000);
    const renderer = await createBrowserRenderer(
      source.project,
      source.resources,
      browserOptions(),
    );
    try {
      for (const n of [13, 10, 11, 6, 3, 4, 8, 2, 5, 12, 9, 1, 7, 0, 6, 13]) {
        const image = await renderer.capture(n);
        const { after } = samples[n];
        const film = await readFile(
          join(done.output.frames, String(n).padStart(6, "0") + ".png"),
        );
        assert.ok(film.equals(image), "random seek to " + n);
        assert.ok(
          film.equals(await readFile(join(review.report, "..", after.image))),
          "review " + n,
        );
        const expected = {
          3: [170, 30, 0],
          4: [170, 40, 0],
          6: [85, 30, 65],
          8: [0, 0, 150],
          10: [0, 0, 170],
          11: [130, 110, 0],
          12: [140, 120, 0],
          13: [150, 130, 0],
        }[n];
        if (expected) {
          const { data, width } = PNG.sync.read(image);
          const offset = (4 * width + 4) * 4;
          const rgba = [...data.slice(offset, offset + 4)];
          assert.ok(
            [...expected, 255].every((x, i) => Math.abs(rgba[i] - x) <= 2),
            n + ":" + rgba,
          );
          if (n === 11)
            assert.deepEqual(
              [...data.slice(offset + 4 * 168, offset + 4 * 169)],
              [0, 0, 180, 255],
            );
        }
      }
    } finally {
      await renderer.close();
    }
    assert.deepEqual(
      inspectFrame(source.project, 6).layers.map((x) => x.frame),
      [5, 3],
    );
    assert.deepEqual(
      inspectFrame(source.project, 11).layers.map((x) => x.frame),
      [8, 1],
    );
    assert.equal(inspectFrame(source.project, 13).layers[0].path, "three/to");
  },
);
