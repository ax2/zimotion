import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { createStage } from "../dist/packages/core/src/stage.js";
import {
  meshBounds,
  sceneDepth,
} from "../dist/packages/core/src/stage-depth.js";
import { openProject } from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

// Inspect the same UV sphere under an isolated white light, card or sky.
// A red conductor cannot have a bright green specular peak without its coat.
const probe = `<!doctype html><body style="margin:0;background:black"><script type="module">
import {createStage} from "/@zimotion/v1/stage.js";
import {sphere} from "/@zimotion/v1/geometry.js";
const stage=createStage({width:192,height:192,shadowSize:64});
const ball=sphere(1,80);
function chart(mirror){
  const vertices=ball.vertices.slice();
  for(let i=6;i<vertices.length;i+=8){
    vertices[i]=mirror?1-vertices[i]:0;
    if(!mirror)vertices[i+1]=0;
  }
  return {vertices,indices:ball.indices};
}
const mirrored=chart(true),flat=chart(false);
const camera={eye:[0,0,4],fov:36};
const metal={color:"#fff",roughness:.28,metalness:1};
const red={color:"#f00",roughness:.72,metalness:1};
const axis={...metal,anisotropy:.78};
const cross={...axis,anisotropyRotation:Math.PI/2};
const diagonal={...axis,anisotropyRotation:Math.PI/4};
const lacquer={...red,clearcoat:1,clearcoatRoughness:.16};
const layers=[
 metal,{...metal,anisotropy:0,anisotropyRotation:3,clearcoat:0,clearcoatRoughness:0},
 axis,cross,axis,diagonal,diagonal,axis,
 red,lacquer,{...lacquer,clearcoatRoughness:.64},
 metal,axis,cross,red,lacquer,red,lacquer,axis,cross
];
function rejects(object,fragment) {
  try{stage.render({camera,objects:[object]});}
  catch(error){if(String(error).includes(fragment))return; throw error;}
  throw new Error("Missing diagnostic: "+fragment);
}
for(const field of ["clearcoat","anisotropy","clearcoatRoughness"])
  for(const value of [-.01,1.001,NaN,Infinity,"0"])
    rejects({geometry:ball,material:{[field]:value}},field);
rejects({geometry:ball,material:{anisotropyRotation:Infinity}},"anisotropyRotation");
for(const tangents of [new Float32Array(1),ball.tangents.map(()=>.1),ball.tangents.map(()=>NaN)])
  rejects({geometry:{...ball,tangents}},"tangent");
window.zimotion.onFrame(({frame:f})=>{
  const card=f>=11&&f<=15,env=f===16||f===17;
  const image=stage.render({camera,sky:env?"#fff":"#000",ground:env?"#fff":"#000",
    lights:card||env?[]:[{direction:[0,0,1],intensity:0.68,spread:.035}],
    reflectors:card?[{direction:[0,0,1],size:[.17,.17],intensity:4}]:[],
    objects:[{geometry:f===6?mirrored:f===7?flat:ball,rotation:[0,0,f===4?Math.PI/2:0],
       scale:f>=18?[1.09,.92,.88]:1, material:layers[f]}]});
  if(!image.isConnected)document.body.append(image);
});
</script>`;

// Brightness-weighted second moments suppress the low-contrast grazing rim.
function moments(pixels) {
  let xx = 0,
    yy = 0,
    xy = 0,
    energy = 0;
  for (let y = 0; y < 192; y++)
    for (let x = 0; x < 192; x++) {
      const q = (pixels[(192 * y + x) * 4] / 255) ** 4;
      xx += q * (x - 95.5) ** 2;
      yy += q * (y - 95.5) ** 2;
      xy += q * (x - 95.5) * (y - 95.5);
      energy += q;
    }
  return {
    width: Math.sqrt(xx / energy),
    height: Math.sqrt(yy / energy),
    tilt: xy / Math.sqrt(xx * yy),
  };
}

test(
  "material highlights follow smooth, mirrored, missing and scaled UV axes while the dielectric coat responds separately",
  { timeout: 90000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-material-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const model = {
      schemaVersion: 2,
      width: 192,
      height: 192,
      durationFrames: 20,
      fps: { numerator: 24, denominator: 1 },
      shots: [
        {
          id: "check",
          scene: "part",
          startFrame: 0,
          endFrame: 20,
          sourceStartFrame: 0,
        },
      ],
      scenes: [
        { id: "part", entry: "surface.html", kind: "html", durationFrames: 20 },
      ],
    };
    await writeFile(join(root, "zimotion.json"), JSON.stringify(model));
    await writeFile(join(root, "surface.html"), probe);
    const { project, resources } = openProject(root);
    const worker = () =>
      createBrowserRenderer(project, resources, browserOptions());
    const first = await worker();
    const workers = [first];
    try {
      const captures = [];
      for (let f = 0; f < model.durationFrames; f++)
        captures.push(await first.capture(f));
      const frames = captures.map((b) => PNG.sync.read(b).data);
      const glow = frames.map(moments);
      assert.deepEqual(frames[1], frames[0]);
      assert.deepEqual(frames[7], frames[0]);
      const horizontal = (f, factor) =>
        assert.ok(
          glow[f].width > glow[f].height * factor,
          JSON.stringify({ f, ...glow[f] }),
        );
      const vertical = (f, factor) =>
        assert.ok(
          glow[f].height > glow[f].width * factor,
          JSON.stringify({ f, ...glow[f] }),
        );
      horizontal(2, 5);
      vertical(3, 5);
      vertical(4, 5);
      assert.ok(glow[5].tilt < -0.8 && glow[6].tilt > 0.8);
      horizontal(12, 1.45);
      vertical(13, 1.45);
      horizontal(18, 4);
      vertical(19, 4);
      // A single tangent per triangle produced discrete bands across a curved object.
      let discontinuity = 0;
      for (let y = 36; y < 156; y++)
        for (let x = 36; x < 156; x++) {
          const k = (192 * y + x) * 4,
            p = frames[3];
          discontinuity = Math.max(
            discontinuity,
            Math.abs(2 * p[k] - p[k - 4] - p[k + 4]),
          );
        }
      assert.ok(
        discontinuity <= 12,
        "Uneven specular highlight: " + discontinuity,
      );
      const green = (f, x = 0) => frames[f][(192 * 96 + 96 + x) * 4 + 1];
      for (const [bare, coated] of [
        [8, 9],
        [14, 15],
        [16, 17],
      ]) {
        assert.equal(green(bare), 0);
        assert.ok(green(coated) > 35);
      }
      assert.ok(green(9) > green(10) + 120);
      assert.ok(green(10, 28) > green(9, 28) + 8);
      const second = await worker();
      workers.push(second);
      for (const [a, b] of [
        [17, 5],
        [7, 15],
        [13, 0],
        [4, 7],
        [3, 2],
        [2, 3],
        [5, 18],
        [3, 9],
      ]) {
        const results = await Promise.all([
          first.capture(a),
          second.capture(b),
        ]);
        for (const [index, f] of [a, b].entries())
          assert.ok(
            results[index].equals(captures[f]),
            "worker " + index + " frame " + f,
          );
      }
    } finally {
      await Promise.all(workers.map((w) => w.close()));
      for (const w of workers) assert.equal(w.isConnected(), false);
    }
  },
);

test("supersampling fails early outside the grid and attachment budget", () => {
  for (const supersample of [0, 1.5, 5, NaN, "2", Infinity])
    assert.throws(
      () => createStage({ width: 32, height: 32, supersample }),
      /supersample/,
    );
  assert.throws(
    () => createStage({ width: 2048, height: 2049, supersample: 2 }),
    /16,777,216/,
  );
});

test(
  "odd-sized stages resolve black and white in linear light and return straight white at partial coverage",
  { timeout: 60000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-grid-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 128,
        height: 64,
        durationFrames: 6,
        fps: { numerator: 24, denominator: 1 },
        shots: [
          {
            id: "sample",
            scene: "part",
            startFrame: 0,
            endFrame: 6,
            sourceStartFrame: 0,
          },
        ],
        scenes: [
          { id: "part", entry: "grid.html", kind: "html", durationFrames: 6 },
        ],
      }),
    );
    await writeFile(
      join(root, "grid.html"),
      `<!doctype html><body style="margin:0;background:#000">
 <canvas width=128 height=64></canvas>
 <script type="module">
 import {createStage} from "/@zimotion/v1/stage.js";
 import {surface} from "/@zimotion/v1/geometry.js";
 const stages=[2,3,4].map(supersample=>createStage({width:17,height:15,shadowSize:32,supersample}));
 const c=document.querySelector('canvas').getContext('2d',{willReadFrequently:true});
 const plane=(left,right,color)=>({geometry:surface({uSegments:1,vSegments:1,point:(u,v)=>[left+(right-left)*u,6*v-3,0]}),material:{color,emission:128}});
 window.zimotion.onFrame(({frame})=>{
   const stage=stages[frame%3];
   const opaque=frame<3;
   const weight=frame%3===1?1/3:.5;
   const split=(weight-.5)*4/15;
   const objects=[plane(-3,split,'#fff')];
   if(opaque)objects.push(plane(split,3,'#000'));
   const result=stage.render({camera:{eye:[0,0,2],fov:90},sky:'#000',ground:'#000',
     lights:[{direction:[0,0,1],intensity:0}],shadow:opaque?{radius:4}:false,objects});
   if(result.width!==17||result.height!==15)throw new Error("Changed logical dimensions");
   c.clearRect(0,0,128,64);
   c.drawImage(result,0,0);
   const [r,g,b,a]=c.getImageData(8,7,1,1).data;
   const target=opaque?(1.055*Math.pow(weight,1/2.4)-.055)*255:255;
   if(Math.abs(r-target)>2||r!==g||g!==b||Math.abs(a-(opaque?255:255*weight))>2)
     throw new Error('Incorrect coverage '+frame+' '+[r,g,b,a]);
 });
 </script>`,
    );
    const { project, resources } = openProject(root);
    const worker = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    const images = new Map();
    try {
      for (const frame of [5, 1, 4, 2, 3, 0, 5, 0, 1, 3, 2, 4]) {
        const image = await worker.capture(frame);
        if (images.has(frame)) assert.ok(image.equals(images.get(frame)));
        images.set(frame, image);
      }
      assert.ok(!images.get(1).equals(images.get(0)));
    } finally {
      await worker.close();
    }
    assert.equal(worker.isConnected(), false);
  },
);

test("scene clipping uses rotated box extents, preserves explicit limits and ignores unrelated far meshes", () => {
  const view = { forward: [0, 0, -1], origin: [0, 0, 8], near: 0.001, far: 25 };
  const box = meshBounds(
    new Float32Array([-1, -2, -3, 0, 1, 0, 0, 0, 2, 7, 4, 0, 0, 1, 1, 1]),
  );
  assert.deepEqual(box, { low: [-1, -2, -3], high: [2, 7, 4] });
  const a = {
    bounds: box,
    size: [2, 3, 0.5],
    rotation: new Float32Array([0, 0, -1, 0, 1, 0, 1, 0, 0]),
    position: [0, 0, 0],
  };
  const b = { ...a, position: [1, 2, 4] };
  const outside = { ...a, position: [0, 0, -30] };
  assert.deepEqual(sceneDepth(view, [a]), { near: 6 * 0.98, far: 12 * 1.02 });
  assert.deepEqual(sceneDepth(view, [outside, b, a]), {
    near: 2 * 0.98,
    far: 12 * 1.02,
  });
  assert.deepEqual(sceneDepth({ ...view, near: 7, far: 9 }, [a, b]), {
    near: 7,
    far: 9,
  });
  assert.deepEqual(sceneDepth(view, [{ ...b, position: [0, 0, 8] }]), {
    near: 0.001,
    far: 4 * 1.02,
  });
  for (const draws of [[], [outside]])
    assert.deepEqual(sceneDepth(view, draws), { near: 0.001, far: 25 });
});

test(
  "thin, nearly coincident details retain their order on a fitted depth interval, including empty and clipped frames",
  { timeout: 60000 },
  async (t) => {
    assert.throws(
      () => createStage({ width: 16, height: 16, depthRange: "unbounded" }),
      /depthRange/,
    );
    const root = await mkdtemp(join(tmpdir(), "zimotion-depth-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 128,
        height: 96,
        durationFrames: 6,
        fps: { numerator: 24, denominator: 1 },
        shots: [
          {
            id: "depth",
            scene: "thin",
            startFrame: 0,
            endFrame: 6,
            sourceStartFrame: 0,
          },
        ],
        scenes: [
          { id: "thin", entry: "thin.html", kind: "html", durationFrames: 6 },
        ],
      }),
    );
    await writeFile(
      join(root, "thin.html"),
      `<!doctype html><body style="margin:0;background:#080808"><script type="module">
 import {createStage} from "/@zimotion/v1/stage.js";
 import {surface} from "/@zimotion/v1/geometry.js";
 const stage=createStage({width:128,height:96,depthRange:"scene",supersample:2,shadowSize:64});
 const geometry=surface({uSegments:1,vSegments:1,point:(u,v)=>[u-.5,v-.5,0]});
 const far={geometry,scale:[6,4,1],material:{color:"#f00",emission:64}};
 const near={...far,position:[0,0,.00004],material:{color:"#00f",emission:64}};
 window.zimotion.onFrame(({frame})=>{
   const camera={eye:[0,0,8],fov:45};
   if(frame===2)camera.near=7.99998;
   if(frame===3)camera.far=7.9;
   if(frame===4)near.position=[0,0,-.00004];else near.position=[0,0,.00004];
   const canvas=stage.render({camera,sky:"#000",ground:"#000",lights:[],objects:frame===5?[]:frame===1?[near,far]:[far,near]});
   if(!canvas.isConnected)document.body.append(canvas);
 });
 </script>`,
    );
    const { project, resources } = openProject(root);
    const worker = await createBrowserRenderer(
      project,
      resources,
      browserOptions(),
    );
    try {
      const frames = [];
      for (const f of [0, 1, 2, 3, 4, 5, 0]) {
        const bytes = await worker.capture(f);
        const pixels = PNG.sync.read(bytes).data;
        const k = (48 * 128 + 64) * 4;
        const color = [...pixels.subarray(k, k + 3)];
        assert.deepEqual(
          color,
          [
            [0, 0, 255],
            [0, 0, 255],
            [255, 0, 0],
            [8, 8, 8],
            [255, 0, 0],
            [8, 8, 8],
          ][f],
          "frame " + f,
        );
        frames.push(bytes);
      }
      assert.ok(frames[0].equals(frames[1]));
      assert.ok(frames[0].equals(frames.at(-1)));
    } finally {
      await worker.close();
    }
  },
);
