import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import { transition } from "../dist/packages/core/src/index.js";
import {
  openProject,
  checkVisualQuality,
  startRenderJob,
  waitForJob,
  inspectFrame,
} from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

const ref = (id, scene, startFrame, endFrame, composite, clip) => ({
  id,
  scene,
  startFrame,
  endFrame,
  sourceStartFrame: 0,
  ...(composite && { composite }),
  ...(clip && { clip }),
});
const group = (id, durationFrames, layers) => ({
  id,
  kind: "group",
  durationFrames,
  layers,
});
const src = (id, kind = "html") => ({
  id,
  kind,
  durationFrames: 24,
  entry: id + (kind === "html" ? ".html" : ".js"),
});
const crop = (left, right) => ({ left, right, top: 0, bottom: 1 });

async function fixture(t, fields, files) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-composite-"));
  const project = join(root, "source.zim");
  t.after(() => rm(root, { force: true, recursive: true }));

  await mkdir(project);
  await writeFile(
    join(project, "zimotion.json"),
    JSON.stringify({
      schemaVersion: 2,
      width: 96,
      height: 64,
      fps: { numerator: 24, denominator: 1 },
      ...fields,
    }),
  );
  for (const [file, text] of Object.entries(files))
    await writeFile(join(project, file), text);
  const snapshot = openProject(project);
  const workers = [];
  const open = async () => {
    const w = await createBrowserRenderer(
      snapshot.project,
      snapshot.resources,
      browserOptions(),
    );
    workers.push(w);
    return w;
  };
  t.after(async () => {
    for (const w of workers) {
      await w.close();
      assert.equal(w.isConnected(), false);
    }
  });
  return { root, project, snapshot, open };
}
const redProgram = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
export default defineCanvas(c=>{c.fillStyle="#f00";c.fillRect(0,0,innerWidth,innerHeight);});`;
const blue = '<body style="margin:0;background:#0000ff">';
const pixel = (p, x, y) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3),
];
function color(p, x, y, rgb, tolerance = 1) {
  const got = pixel(p, x, y);
  assert.ok(
    rgb.every((c, k) => Math.abs(got[k] - c) <= tolerance),
    [x, y, got, "wanted", rgb].join(","),
  );
}

test(
  "group alpha, clip and blending operate once at each isolation boundary in both workers",
  { timeout: 90000 },
  async (t) => {
    const frames = 9;
    const { open } = await fixture(
      t,
      {
        durationFrames: frames,
        shots: [ref("hero", "all", 0, frames)],
        scenes: [
          src("red", "typescript"),
          src("blue"),
          src("ink"),
          group("duet", 3, [
            ref("a", "red", 0, 3, undefined, crop(0, 0.75)),
            ref("b", "blue", 0, 3, undefined, crop(0.25, 1)),
          ]),
          group("insert", 1, [
            ref("inner", "red", 0, 1, { scaleX: 0.5, x: 0.25 }),
          ]),
          group("all", frames, [
            ref(
              "pair",
              "duet",
              0,
              3,
              transition("fade", 3),
              crop(0.125, 0.875),
            ),
            ref("base", "ink", 3, 5),
            ref("multiply", "red", 3, 4, { blend: "multiply" }),
            ref("screen", "red", 4, 5, { blend: "screen" }),
            ref("move", "insert", 5, 6, { x: -0.25 }, crop(0, 0.625)),
            ref("turn", "red", 6, 7, { rotation: Math.PI / 2 }),
            ref("top", "blue", 7, 9, { opacity: 0.25 }),
          ]),
        ],
      },
      {
        "red.ts": redProgram,
        "blue.html": blue,
        "ink.html": '<body style="background:#204080">',
      },
    );
    const a = await open(),
      b = await open();
    const refs = [];
    for (let i = 0; i < frames; i++) refs.push(await a.capture(i));
    const f = refs.map((bytes) => PNG.sync.read(bytes));
    color(f[0], 48, 32, [255, 255, 255]);
    color(f[1], 16, 32, [255, 127.5, 127.5], 1.5);
    color(f[1], 40, 32, [127.5, 127.5, 255], 1.5);
    color(f[1], 76, 32, [127.5, 127.5, 255], 1.5);
    assert.deepEqual(
      pixel(f[1], 40, 32),
      pixel(f[1], 76, 32),
      "overlap must not change group alpha",
    );
    color(f[1], 90, 32, [255, 255, 255]);
    color(f[2], 40, 32, [0, 0, 255]);
    color(f[3], 24, 24, [32, 0, 0]);
    color(f[4], 24, 24, [255, 64, 128]);
    color(f[5], 23, 32, [255, 255, 255]);
    color(f[5], 25, 32, [255, 0, 0]);
    color(f[5], 61, 32, [255, 255, 255]);
    color(f[6], 10, 32, [255, 255, 255]);
    color(f[6], 28, 32, [255, 0, 0]);
    color(f[7], 10, 32, [191, 191, 255]);
    for (const [l, r] of [
      [2, 8],
      [6, 5],
      [0, 1],
      [5, 3],
      [3, 6],
      [1, 4],
      [0, 0],
    ]) {
      const [x, y] = await Promise.all([a.capture(l), b.capture(r)]);
      assert.ok(x.equals(refs[l]) && y.equals(refs[r]), "seeks " + l + "," + r);
    }
  },
);

test(
  "feathered wipes, iris, clock and slide agree with an independently authored canvas program",
  { timeout: 95000 },
  async (t) => {
    const specs = [
      transition("wipe", 3, { feather: 0.5 }),
      transition("iris", 3, { feather: 0.3 }),
      transition("clock", 5, { easing: "linear" }),
      transition("slide", 3),
    ];
    const starts = [0, 3, 6, 11, 14];
    const canvas = `import {defineCanvas} from "/@zimotion/v1/canvas.js";
import {compileComposite,paintComposite} from "/@zimotion/v1/composite.js";
const samples=${JSON.stringify(specs)}.map(item=>compileComposite(item));
const starts=${JSON.stringify(starts)};
const plane=document.createElement("canvas");
plane.width=96;plane.height=64;
const brush=plane.getContext("2d")!;
brush.fillStyle="#f00";brush.fillRect(0,0,96,64);
export default defineCanvas((c,{frame})=>{
 c.fillStyle="white";c.fillRect(0,0,96,64);
 const k=starts.findIndex(x=>x>frame)-1;
 const state=samples[k]!.sample(frame-starts[k]!,96,64);
 paintComposite(c,plane,state);
 if(c.globalAlpha!==1||c.globalCompositeOperation!=="source-over"||!c.getTransform().isIdentity)throw Error("Composite state leaked");
});`;
    const { open } = await fixture(
      t,
      {
        durationFrames: 28,
        shots: [
          ref("manifest", "stack", 0, 14),
          ref("program", "canvas", 14, 28),
        ],
        scenes: [
          src("red", "typescript"),
          src("canvas", "typescript"),
          group(
            "stack",
            14,
            specs.map((spec, k) =>
              ref("c" + k, "red", starts[k], starts[k + 1], spec),
            ),
          ),
        ],
      },
      { "red.ts": redProgram, "canvas.ts": canvas },
    );
    const worker = await open(),
      refs = [];
    for (let i = 0; i < 14; i++) refs.push(await worker.capture(i));
    const f = refs.map((bytes) => PNG.sync.read(bytes));
    for (const i of [0, 3, 6, 11]) color(f[i], 48, 32, [255, 255, 255]);
    for (const i of [2, 5, 10, 13]) color(f[i], 48, 32, [255, 0, 0]);
    color(f[1], 10, 32, [255, 0, 0]);
    color(f[1], 48, 32, [255, 130, 130], 4);
    color(f[1], 80, 32, [255, 255, 255]);
    color(f[4], 48, 32, [255, 0, 0]);
    color(f[4], 2, 2, [255, 255, 255]);
    const edge = pixel(f[4], 76, 32)[1];
    assert.ok(edge > 50 && edge < 208, "iris feather: " + edge);
    color(f[7], 75, 16, [255, 0, 0]);
    color(f[7], 30, 16, [255, 255, 255]);
    color(f[7], 75, 42, [255, 255, 255]);
    color(f[12], 24, 16, [255, 255, 255]);
    color(f[12], 73, 16, [255, 0, 0]);
    for (let i = 13; i >= 0; i--) {
      const raw = PNG.sync.read(await worker.capture(i + 14));
      assert.ok(raw.data.equals(f[i].data), "canvas frame " + i);
    }
  },
);

test(
  "inspect, transformed text warnings, captions, sound and dual-worker film share the same layer clock",
  { timeout: 145000 },
  async (t) => {
    const fx = {
      ...transition("wipe", 5, { easing: "linear", feather: 0.15 }),
      x: {
        kind: "keyframes",
        points: [
          { frame: 0, value: 0 },
          { frame: 4, value: 0.4 },
        ],
      },
    };
    const { project, root, snapshot } = await fixture(
      t,
      {
        width: 320,
        height: 180,
        durationFrames: 7,
        scenes: [
          src("bg"),
          src("title", "typescript"),
          group("page", 7, [
            ref("screen", "bg", 0, 7),
            { ...ref("moving", "title", 1, 7, fx), sourceStartFrame: 4 },
          ]),
        ],
        shots: [ref("main", "page", 0, 7)],
        captions: [
          {
            id: "subtitle",
            mode: "overlay",
            cues: [{ startFrame: 2, endFrame: 5, text: "Cue" }],
          },
        ],
        audio: [
          {
            id: "chime",
            startFrame: 1,
            endFrame: 7,
            gain: 0.15,
            source: { kind: "tone", frequency: 440 },
          },
        ],
      },
      {
        "bg.html": '<body style="background:#061522">',
        "title.ts": `import {defineCanvas} from "/@zimotion/v1/canvas.js";
 export default defineCanvas((c,f)=>{
 if(f.frame!==f.audio!.globalFrame+3)throw new Error("Wrong trim");
 c.fillStyle="#ff781b";c.fillRect(0,5,150,9);
 c.font="18px sans-serif";c.fillStyle="white";
 c.fillText("MARK",184,65);
 });`,
      },
    );
    const info = inspectFrame(snapshot.project, 3);
    assert.equal(info.layers[1].frame, 6);
    const effect = info.layers[1].stack[0].effect;
    nearNumber(effect.matrix[4], 64);
    nearNumber(effect.reveal.progress, 0.5);
    function nearNumber(x, y) {
      assert.ok(Math.abs(x - y) < 1e-6);
    }

    const quality = await checkVisualQuality(
      project,
      join(root, "checks"),
      [1, 2, 3, 4, 5],
      browserOptions(),
      { verifySeek: true },
    );
    assert.ok(quality.seek.matched);
    assert.equal(quality.composites.sampledPlacements, 1);
    assert.equal(
      quality.composites.landmarks,
      quality.composites.sampledLandmarks,
    );
    const report = JSON.parse(await readFile(quality.report, "utf8"));
    assert.ok(
      !report.textLayers.some((l) => l.layer === "main/moving" && l.frame <= 1),
    );
    assert.ok(
      report.warnings.some(
        (w) =>
          w.code === "text_revealing" &&
          w.frame === 3 &&
          w.layer === "main/moving",
      ),
      JSON.stringify(report.warnings),
    );
    assert.ok(
      report.warnings.some(
        (w) =>
          w.code === "text_clipped" && w.frame === 6 && w.example.right > 320,
      ),
      JSON.stringify(report.warnings),
    );
    assert.deepEqual(
      report.textLayers
        .filter((l) => l.layer === "$captions")
        .map((l) => l.frame),
      [2, 3, 4],
    );
    const start = await startRenderJob(project, join(root, "render"), 2);
    const status = await waitForJob(
      start.directory,
      AbortSignal.timeout(90000),
    );
    assert.equal(status.phase, "succeeded", status.diagnostic);
    assert.equal(status.output.stream.nb_read_frames, 7);
    assert.equal(status.output.stream.audio.samples, 14000);
    for (const f of report.samples) {
      const reference = await readFile(join(quality.report, "..", f.image));
      const film = await readFile(
        join(status.output.frames, String(f.frame).padStart(6, "0") + ".png"),
      );
      assert.ok(film.equals(reference), "frame " + f.frame);
    }
  },
);
