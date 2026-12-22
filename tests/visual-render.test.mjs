import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import { openProject } from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions, loadDemo } from "../scripts/fixtures.mjs";

test(
  "a title keeps one clear position through a moving stripe and reflows on a light portrait",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-type-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "ink.ts"),
      `import {chooseTextPlacement} from "/@zimotion/v1/layout.js";
import {defineCanvas,measureTextBlock,fitText} from "/@zimotion/v1/canvas.js";
export default defineCanvas((c,{frame,view:{width:w,height:h}})=>{
 const wide=w>h;
 const cells=[0,1].map(i=>wide?{x:w*i/2,y:0,width:w/2,height:h}:{x:0,y:h*i/2,width:w,height:h/2});
 const style={family:"sans-serif",min:16,max:24,weight:700};
 const title="VIA";
 const boxes=cells.map(r=>measureTextBlock(c,title,r,style).ink);
 function paint(f:number){
  c.fillStyle=wide?"#101820":"#f1ddac"; c.fillRect(0,0,w,h);
  c.fillStyle=wide?"#fff":"#101820";
  if(wide)c.fillRect(w/4-f,0,2*f,h);
  else c.fillRect(0,3*h/4-f,w,2*f);
 }
 const refs=(frame%2?[3,0]:[0,3]).map(f=>{paint(f);return c.getImageData(0,0,w,h)});
 const pick=chooseTextPlacement(refs,{boxes,colors:["#101820","#fff"]});
 if(!pick || pick.index!==(wide?1:0))throw new Error("Unexpected title slot");
 paint(frame);
 c.fillStyle=pick.color;
 fitText(c,title,cells[pick.index]!,style);
});`,
    );
    for (const [width, height] of [
      [256, 128],
      [128, 256],
    ]) {
      await writeFile(
        join(root, "zimotion.json"),
        JSON.stringify({
          schemaVersion: 2,
          width,
          height,
          durationFrames: 4,
          fps: { numerator: 24, denominator: 1 },
          shots: [
            {
              id: "type",
              scene: "ink",
              startFrame: 0,
              endFrame: 4,
              sourceStartFrame: 0,
            },
          ],
          scenes: [
            {
              id: "ink",
              kind: "typescript",
              durationFrames: 4,
              entry: "ink.js",
            },
          ],
        }),
      );
      const { project, resources } = openProject(root);
      const workers = [];
      try {
        for (let i = 0; i < 2; i++)
          workers.push(
            await createBrowserRenderer(project, resources, browserOptions()),
          );
        const frames = [];
        for (let f = 0; f < 4; f++) frames.push(await workers[0].capture(f));
        const wide = width > height;
        const cut = (p) =>
          PNG.sync
            .read(p)
            .data.filter((_, i) =>
              wide
                ? Math.floor(i / 4) % width >= width / 2
                : i < 2 * width * height,
            );
        const title = cut(frames[0]);
        const ink = title.filter(
          (v, i) => i % 4 === 0 && (wide ? v > 210 : v < 45),
        );
        assert.ok(ink.length > 60);
        for (const f of [2, 0, 3, 1]) {
          assert.deepEqual(cut(frames[f]), title);
          if (f) assert.ok(!frames[f].equals(frames[f - 1]));
          for (const image of await Promise.all(
            workers.map((w) => w.capture(f)),
          ))
            assert.ok(image.equals(frames[f]));
        }
      } finally {
        await Promise.all(workers.map((w) => w.close()));
        for (const w of workers) assert.equal(w.isConnected(), false);
      }
    }
  },
);

test(
  "HTML streaks track a rotating light axis while the foreground stays sharp in random-access renders",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-optics-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 201,
        height: 121,
        durationFrames: 4,
        fps: { numerator: 24, denominator: 1 },
        shots: [
          {
            id: "take",
            scene: "light",
            startFrame: 0,
            endFrame: 4,
            sourceStartFrame: 0,
          },
        ],
        scenes: [
          { id: "light", kind: "html", durationFrames: 4, entry: "light.html" },
        ],
      }),
    );
    await writeFile(
      join(root, "light.html"),
      `<!doctype html><body style="margin:0"><canvas width="201" height="121"></canvas>
<script type="module">
import {applyLight} from "/@zimotion/v1/light.js";
const c=document.querySelector("canvas").getContext("2d");
window.zimotion.onFrame(({frame})=>{
  c.fillStyle="#000";c.fillRect(0,0,201,121);
  c.fillStyle="#fff";c.fillRect(98,58,5,5);
  applyLight(c,{streaks:{axes:[{angle:frame*Math.PI/4,halfLength:19,strength:3,tint:[1,.25,0]}]}});
  c.fillStyle="#fff";c.fillRect(5,110,18,4);
});
</script>`,
    );
    const { project, resources } = openProject(root);
    const workers = [];
    try {
      for (let n = 0; n < 2; n++)
        workers.push(
          await createBrowserRenderer(project, resources, browserOptions()),
        );
      const samples = [];
      for (const [f, [x, y]] of [
        [0, [121, 60]],
        [1, [118, 78]],
        [2, [100, 82]],
        [3, [82, 78]],
      ]) {
        const png = await workers[0].capture(f);
        samples.push(png);
        const { data, width } = PNG.sync.read(png);
        const at = (x, y) =>
          Array.from(
            data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
          );
        const [r, g, b] = at(x, y);
        assert.ok(r > g && g > 15 && b === 0);
        assert.deepEqual(at(10, 110), [255, 255, 255, 255]);
        assert.deepEqual(at(10, 109), [0, 0, 0, 255]);
      }
      for (const f of [2, 0, 3, 1, 2])
        for (const image of await Promise.all(
          workers.map((worker) => worker.capture(f)),
        ))
          assert.deepEqual(image, samples[f]);
    } finally {
      await Promise.all(workers.map((worker) => worker.close()));
    }
  },
);

// Independent of all gallery fixtures. Check depth, reflected light, shadow and
// disposal in a plain HTML scene using only published browser modules.
const probe = `<!doctype html><body style="margin:0;background:#120917">
<canvas width="192" height="192"></canvas>
<script type="module">
import {createStage} from "/@zimotion/v1/stage.js";
import {sphere,surface} from "/@zimotion/v1/geometry.js";
import {applyLight} from "/@zimotion/v1/light.js";
import {onDispose} from "/@zimotion/v1/scene.js";
const context=document.querySelector("canvas").getContext("2d");
const camera={eye:[0,0,4],fov:45};
const geometry=sphere(.5,36);
const plane=surface({uSegments:1,vSegments:1,point:(u,v)=>[6*(u-.5),6*(v-.5),-1]});
const empty={camera,objects:[]};
const config={width:192,height:192,shadowSize:128};
function throws(run,word){
  try{run();}catch(e){if(String(e).includes(word))return;throw e}
  throw Error("Missing diagnostic: "+word);
}
throws(()=>createStage({...config,shadowSize:5000}),"shadowSize");
const ready=createStage(config);
ready.render(empty);
ready.dispose();
ready.dispose();
throws(()=>ready.render(empty),"disposed");
// Registered before the new stage, so the runtime must release that stage first.
onDispose(()=>throws(()=>stage.render(empty),"disposed"));
const stage=createStage(config);
const test=(patch,word)=>throws(()=>stage.render({...empty,...patch}),word);
test({objects:[{geometry,scale:[1,0,1]}]},"scales");
test({objects:[{geometry,material:{roughness:-.1}}]},"roughness");
test({objects:[{geometry:{...geometry,indices:new Uint32Array([0,1,999999])}}]},"index");
test({objects:[{geometry:{vertices:new Float32Array(24),indices:new Uint32Array([0,1,2])}}]},"normal");
test({lights:[{direction:[0,0,0]}]},"direction");
test({lights:Array(5).fill({direction:[1,1,1]})},"four");
test({reflectors:Array(5).fill({})},"four");
test({reflectors:[{direction:[0,1,0],size:[0,1]}]},"half-width");
test({shadow:{radius:1,softness:-1}},"softness");
test({shadow:{radius:0}},"radius");
const near={geometry,position:[-.13,0,.65],material:{emission:4,color:"#ff0000"}};
const far={geometry,position:[.34,0,-.4],material:{emission:4,color:"#0000ff"}};
window.zimotion.onFrame(({frame})=>{
  const unlit={camera,lights:[],ground:"#000",sky:"#000"};
  let world;
  if(frame<2)world={...unlit,objects:frame?[far,near]:[near,far]};
  else if(frame<6){
    world={...unlit,objects:[{geometry,material:{color:"#16d8fa"}},{geometry:plane,castShadow:false,material:{color:"#ccc",roughness:.8}}],
     lights:[{direction:[frame===5?-1:1,.04,1],intensity:4}],
     shadow:frame===2?false:{radius:3,softness:frame===4?2:0}};
  }else if(frame<11){
    world={...unlit,objects:[{geometry,scale:1.85,material:{color:"#fff",roughness:frame===9?.9:.04,metalness:1}}],
      reflectors:frame===6?[]:[{direction:[0,0,1],size:[.68,.08],rotation:frame===8?Math.PI/2:0,intensity:5}]};
  } else world=empty;
  context.clearRect(0,0,192,192);
  context.drawImage(stage.render(world),0,0);
  if(frame===10)applyLight(context,{bloom:1,threshold:.4,grain:.002});
});
</script>`;

test(
  "WebGL depth, shadow maps, analytic reflectors and bloom survive HTML seeks and independent workers",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-geometry-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 192,
        height: 192,
        durationFrames: 12,
        fps: { numerator: 24, denominator: 1 },
        shots: [
          {
            id: "probe",
            scene: "surface",
            startFrame: 0,
            endFrame: 12,
            sourceStartFrame: 0,
          },
        ],
        scenes: [
          {
            id: "surface",
            kind: "html",
            entry: "probe.html",
            durationFrames: 12,
          },
        ],
      }),
    );
    await writeFile(join(root, "probe.html"), probe);
    const { project, resources } = openProject(root);
    const first = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    const workers = [first];
    try {
      const captures = [];
      for (let i = 0; i < 12; i++) captures.push(await first.capture(i));
      assert.ok(
        captures[0].equals(captures[1]),
        "depth must be independent of draw order",
      );
      const frames = captures.map((b) => PNG.sync.read(b).data);
      const rgb = (frame, x, y) =>
        Array.from(
          frames[frame].subarray((192 * y + x) * 4, (192 * y + x) * 4 + 3),
        );
      const red = (frame, x, y = 96) => rgb(frame, x, y)[0];
      assert.ok(red(0, 96) > 240 && rgb(0, 96, 96)[2] === 0);
      assert.ok(rgb(0, 133, 96)[2] > 240);
      assert.deepEqual(rgb(11, 96, 96), [18, 9, 23]);
      assert.deepEqual(rgb(6, 96, 96), [0, 0, 0]);
      // The sphere cannot cover either wall sample. Only the light can move its shadow.
      assert.ok(
        red(2, 50) > 100 && red(3, 50) < 30 && red(5, 50) > 100,
        JSON.stringify([red(2, 50), red(3, 50), red(5, 50)]),
      );
      assert.ok(red(5, 142) < 30 && red(3, 142) > 100);
      const changed = frames[3].filter(
        (v, i) => Math.abs(v - frames[4][i]) > 3,
      ).length;
      assert.ok(changed > 100, "PCF softness must affect the shadow edge");
      assert.ok(red(7, 96) > 240 && red(7, 108) > 200 && red(7, 96, 108) < 20);
      assert.ok(red(8, 96) > 240 && red(8, 108) < 20 && red(8, 96, 108) > 200);
      assert.ok(red(9, 96) < red(7, 96) - 50);
      assert.ok(red(10, 96, 103) > red(7, 96, 103) + 3);
      const second = await createBrowserRenderer(
        project,
        resources,
        browserOptions(),
      );
      workers.push(second);
      for (const [l, r] of [
        [5, 10],
        [0, 7],
        [8, 4],
        [3, 11],
        [5, 0],
        [11, 10],
      ]) {
        const pair = await Promise.all([first.capture(l), second.capture(r)]);
        for (const [i, f] of [l, r].entries())
          assert.ok(
            pair[i].equals(captures[f]),
            "seek " + f + " on worker " + i,
          );
      }
    } finally {
      await Promise.all(workers.map((w) => w.close()));
      for (const w of workers) assert.equal(w.isConnected(), false);
    }
  },
);

test(
  "off-axis WebGL framing preserves title and subtitle space with supersampling and random seeks",
  { timeout: 45000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-fit-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const width = 320,
      height = 180;
    const box = { x: 145, y: 16, width: 154, height: 109 };
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width,
        height,
        durationFrames: 3,
        fps: { numerator: 30, denominator: 1 },
        shots: [
          {
            id: "fit",
            scene: "test",
            startFrame: 0,
            endFrame: 3,
            sourceStartFrame: 0,
          },
        ],
        scenes: [
          { id: "test", kind: "html", entry: "probe.html", durationFrames: 3 },
        ],
      }),
    );
    await writeFile(
      join(root, "probe.html"),
      `<!doctype html><body style="margin:0;background:#000">
    <canvas width="320" height="180"></canvas><script type="module">
    import {createStage,fitStageCamera} from "/@zimotion/v1/stage.js";
    import {surface} from "/@zimotion/v1/geometry.js";
    const ctx=document.querySelector("canvas").getContext("2d");
    const settings={width:320,height:180};
    const stage=createStage({...settings,supersample:2,depthRange:"scene",shadowSize:64});
    const geometry=surface({uSegments:9,vSegments:9,point:(u,v)=>[u-.5,v-.5,0.23*Math.cos(4*u)*v]});
    window.zimotion.onFrame(({frame})=>{
      const objects=[{geometry,rotation:[0.18,0.32,frame*.5],scale:[2.2,1,1],position:[1,2,-2],material:{color:"#fff",emission:4}}];
      const camera=fitStageCamera(objects,{...settings,eye:[-1,1,4],fov:35,box:${JSON.stringify(box)}});
      ctx.clearRect(0,0,320,180);ctx.drawImage(stage.render({camera,objects}),0,0);
    });
  </script>`,
    );
    const { project, resources } = openProject(root);
    const worker = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    const saved = new Map();
    try {
      for (const frame of [1, 2, 0, 2, 1]) {
        const png = await worker.capture(frame);
        if (saved.has(frame)) assert.ok(png.equals(saved.get(frame)));
        saved.set(frame, png);
        const { data } = PNG.sync.read(png);
        let left = width,
          right = -1,
          top = height,
          bottom = -1,
          area = 0;
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4] < 8) continue;
            area++;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        assert.ok(area > 2000);
        assert.ok(
          left >= box.x &&
            right < box.x + box.width &&
            top >= box.y &&
            bottom < box.y + box.height,
        );
        // At least one dimension should be tight, up to coverage at a corner.
        assert.ok(
          right - left >= box.width - 3 || bottom - top >= box.height - 3,
        );
      }
    } finally {
      await worker.close();
    }
  },
);

test(
  "scene cleanup runs all live callbacks in reverse order on a cut, an error and final close",
  { timeout: 50000 },
  async (t) => {
    const { project, resources } = await loadDemo("mixed");
    resources.set("/scenes/rings.html", {
      contentType: "text/html",
      body: `<script>
 const bridge=window.zimotion;
 bridge.onFrame(({frame})=>{if(frame===3)throw Error("draw-bad")});
 const off=bridge.onDispose(()=>{throw Error("unregistered")});
 off();off();
 bridge.onDispose(()=>{throw Error("cleanup-a")});
 bridge.onDispose(async()=>{await Promise.resolve();throw Error("cleanup-b")});
 </script>`,
    });
    const worker = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => worker.close());
    const validate = (err) => {
      assert.match(String(err), /cleanup-b.*cleanup-a/s);
      assert.doesNotMatch(String(err), /unregistered/);
      return true;
    };
    const before = await worker.capture(24);
    await assert.rejects(worker.capture(10), validate);
    await worker.capture(10);
    await assert.rejects(worker.capture(27), (e) => {
      assert.match(String(e), /draw-bad/);
      return validate(e);
    });
    assert.ok(before.equals(await worker.capture(24)));
    await assert.rejects(worker.close(), validate);
    assert.equal(worker.isConnected(), false);
    await worker.close();
  },
);

test(
  "a pending scene destructor cannot leave a browser alive indefinitely",
  { timeout: 30000 },
  async (t) => {
    const { project, resources } = await loadDemo("html");
    resources.set("/scenes/rings.html", {
      contentType: "text/html",
      body: `<script>
 window.zimotion.onFrame(()=>{});
 window.zimotion.onDispose(()=>new Promise(()=>{}));
 </script>`,
    });
    const worker = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    t.after(() => worker.close());
    await worker.capture(0);
    await assert.rejects(worker.close(), /Scene disposal timed out/);
    assert.equal(worker.isConnected(), false);
  },
);
