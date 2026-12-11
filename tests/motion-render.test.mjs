import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { openProject } from "../dist/packages/application/src/project.js";
import { browserOptions } from "../scripts/fixtures.mjs";

test(
  "HTML-only and TS-only scenes share a declared motion JSON module, exact reference pixels, and immutable snapshots",
  { timeout: 60000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-motion-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(join(root, "assets"));
    const put = (path, text) => writeFile(join(root, path), text);
    const project = {
      schemaVersion: 1,
      width: 24,
      height: 16,
      durationFrames: 12,
      fps: { numerator: 30000, denominator: 1001 },
      scenes: [
        {
          id: "colors",
          kind: "html",
          entry: "scene.html",
          startFrame: 0,
          endFrame: 12,
        },
      ],
    };
    async function open(kind) {
      const entry = kind === "html" ? "scene.html" : "scene.js";
      await put(
        "zimotion.json",
        JSON.stringify({
          ...project,
          scenes: [{ ...project.scenes[0], kind, entry }],
        }),
      );
      return openProject(root);
    }
    const path = "assets/节奏 score.json";
    const rise = {
      kind: "keyframes",
      points: [
        { frame: 0, value: 0 },
        { frame: 2, value: 200 },
      ],
    };
    const score = {
      schemaVersion: 1,
      tracks: [
        {
          id: "tone",
          count: 2,
          startFrame: 1,
          staggerFrames: 2,
          clip: {
            kind: "sequence",
            clips: [
              rise,
              { kind: "hold", frames: 1, value: 200 },
              { kind: "reverse", clip: rise },
            ],
          },
        },
      ],
    };
    const declare = async (mimeType = "application/json") => {
      const json = JSON.stringify(score);
      await put(path, json);
      await put(
        "assets/manifest.json",
        JSON.stringify({
          schemaVersion: 1,
          assets: [
            {
              id: "score",
              path,
              mimeType,
              source: "fixture",
              license: "MIT",
              sha256: createHash("sha256").update(json).digest("hex"),
            },
          ],
        }),
      );
    };
    const imports =
      'import {compileMotion} from "/@zimotion/v1/motion.js"; import data from "./' +
      path +
      '" with {type:"json"}; const motion=compileMotion(data);';
    const color =
      'document.body.style.backgroundColor="rgb("+motion.sample("tone",frame)+","+motion.sample("tone",frame,1)+",32)"';
    const ts =
      imports +
      ' import {defineScene} from "/@zimotion/v1/scene.js"; export default defineScene(({frame})=>{' +
      color +
      "});";
    await put(
      "scene.html",
      '<script type="module">' +
        imports +
        "window.zimotion.onFrame(({frame})=>{" +
        color +
        "});</script>",
    );
    await put("scene.ts", ts);
    await declare();
    const html = await open("html"),
      types = await open("typescript");
    const start = async (snapshot) => {
      const renderer = await createBrowserRenderer(
        snapshot.project,
        snapshot.resources,
        browserOptions(),
      );
      t.after(() => renderer.close());
      return renderer;
    };
    const a = await start(html),
      b = await start(types);
    const reference = await start({
      project,
      resources: new Map([
        [
          "/scene.html",
          {
            contentType: "text/html",
            body: '<script>const values=[0,100,200,200,200,100,0];const at=f=>values[Math.min(6,Math.max(0,f))];window.zimotion.onFrame(({frame})=>{document.body.style.backgroundColor="rgb("+at(frame-1)+","+at(frame-3)+",32)"});</script>',
          },
        ],
      ]),
    });
    for (const frame of [9, 2, 0, 8, 1, 3, 5, 4, 6, 11, 7, 2]) {
      const [first, second, expected] = await Promise.all([
        a.capture(frame),
        b.capture(frame),
        reference.capture(frame),
      ]);
      assert.deepEqual(first, expected);
      assert.deepEqual(second, expected);
    }
    // The edit comparison only needs the original HTML renderer.
    await Promise.all([b.close(), reference.close()]);
    const original = await a.capture(2);
    rise.points[1].value = 160;
    await put(path, JSON.stringify(score));
    await assert.rejects(open("typescript"), /SHA-256 mismatch/);
    await declare();
    const changed = await start(await open("typescript"));
    assert.notDeepEqual(await changed.capture(2), original);
    assert.deepEqual(await a.capture(2), original);
    await put("scene.ts", ts + " const invalid: number = data.tracks;");
    await assert.rejects(open("typescript"), /TS2322/);
    await put("scene.ts", ts);
    await declare("text/plain");
    await assert.rejects(open("typescript"), /Declare JSON module/);
    await put(
      "assets/manifest.json",
      JSON.stringify({ schemaVersion: 1, assets: [] }),
    );
    await assert.rejects(open("typescript"), /Declare JSON module/);
  },
);
