import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { openProject } from "../dist/packages/application/src/v1.js";
import { createBrowserRenderer } from "../dist/packages/browser/src/renderer.js";
import { browserOptions } from "../scripts/fixtures.mjs";

// Cross-check length and position with an independent browser implementation.
// The path module itself can also run without DOM or a browser.
const measured = `import {placeAvoiding} from "/@zimotion/v1/layout.js";
import {defineCanvas,paintPathText,measurePathText,measureTextBlock} from "/@zimotion/v1/canvas.js";
import {svgPaths,polyline,tracePath,morphPaths} from "/@zimotion/v1/paths.js";
const shapes=[
"M16 108C46 32 274 32 304 108",
"M15 118 Q65 30 160 104T303 94",
"M10 100 h40c40-60 60-60 110 0s80 30 120-30l30 0",
"M30 105 A 108 37 -14 1 1 210 75 L280 70",
"m 10 10 l40 5 30-8 L60 100Z"
];
for (const d of shapes){
 const original=document.createElementNS("http://www.w3.org/2000/svg","path");
 original.setAttribute("d",d);
 const path=svgPaths(d,{tolerance:.002})[0]!;
 const length=original.getTotalLength();
 if(Math.abs(length-path.length)>.08)throw Error("Length "+d+" "+length+" vs "+path.length);
 for(let i=0;i<=25;i++){
 const expected=original.getPointAtLength(i*length/25);
 const p=path.at(i/25);
 if(Math.hypot(expected.x-p.x,expected.y-p.y)>.14)throw Error("Point "+d+" at "+i+" "+[expected.x,expected.y,p.x,p.y]);
 }
}
const arc=svgPaths(shapes[0]!)[0]!;
const base=polyline([[16,100],[304,100]]);
const morph=morphPaths(base,arc);
export default defineCanvas((c,{frame})=>{
 c.fillStyle="#0b1018";c.fillRect(0,0,320,160);
 const path=morph.at(frame/4);
 c.lineCap="round";c.lineWidth=3;c.strokeStyle="#fa6c24";
 c.stroke(tracePath(path,0,frame/4));
 c.font="italic 12px serif";c.textAlign="right";c.textBaseline="bottom";c.letterSpacing="1px";
 const state=[c.font,c.textAlign,c.textBaseline,c.letterSpacing].join();
 const opts={family:"sans-serif",weight:700,min:12,max:30,tracking:2,offset:-8};
 const text="Á · 澄空 · 🌕";
 const check=measurePathText(c,text,path,opts);
 if(!check.fits||check.glyphs.length!==10||check.glyphs[0]!.text!=="Á"||!check.ink)throw Error("Grapheme measurement "+JSON.stringify(check));
 const line=measureTextBlock(c,"ÁBC",{x:10,y:130,width:300,height:25},{min:13,max:18,family:"sans-serif"});
 if(!line.ink||line.ink.width<=0||line.ink.y<130)throw Error("No measured straight text");
 const head=check.ink;
 const space=placeAvoiding(1,1,{x:95,y:0,width:130,height:160},[head,line.ink],{gap:4});
 if(space.width<=0||space.y<head.y+head.height+4&&space.y+space.height>head.y-4)throw Error("Ink collision");
 const shaped=measurePathText(c,["AV","ffi","👩‍🚀"],path,{...opts,from:1,to:0,orientation:"upright"});
 if(shaped.glyphs.length!==3||shaped.glyphs[0]!.x<=shaped.glyphs[2]!.x||shaped.glyphs.some(g=>g.angle))throw Error("Shaped groups");
 const tiny={...opts,from:0,to:.001};
 if(measurePathText(c,text,path,tiny).fits)throw Error("False fit");
 let thrown=0;
 for(const bad of [tiny,{...opts,max:0},{...opts,from:-1},{...opts,tracking:-100}]){
 try{paintPathText(c,text,path,bad)}catch(e){if(e instanceof RangeError)thrown++;else throw e}
 }
 if(thrown!==4)throw Error("Expected text rejection");
 if(c.getImageData(0,0,320,160).data.some((v,i)=>i%4===1&&v>180))throw Error("Measurement drew ink");
 c.fillStyle="#f4fff2";
 const drawn=paintPathText(c,text,path,opts);
 if(JSON.stringify(check)!==JSON.stringify(drawn))throw Error("Measure and draw differ");
 if(state!==[c.font,c.textAlign,c.textBaseline,c.letterSpacing].join())throw Error("Canvas state leaked");
 const {x,y,width,height}=drawn.ink!;
 const pixels=c.getImageData(0,0,320,160).data;
 for(let j=0;j<160;j++)for(let i=0;i<320;i++)
 if(pixels[4*(320*j+i)+1]!>180&&(i<x-3||i>x+width+3||j<y-3||j>y+height+3))throw Error("Ink exceeds measured envelope");
});`;

const ribbonScene = `<!doctype html><body style="margin:0;background:black"><canvas width="320" height="160"></canvas>
<script type="module">
import {svgPaths} from "/@zimotion/v1/paths.js";
import {ribbon} from "/@zimotion/v1/geometry.js";
import {createStage} from "/@zimotion/v1/stage.js";
const c=document.querySelector("canvas").getContext("2d");
const stage=createStage({width:320,height:160});
const [h,v]=svgPaths("M-2 0 H2 M0 -1.3 V1.3");
window.zimotion.onFrame(({frame})=>{
 const a={geometry:ribbon({path:h,width:.46,elevation:u=>(frame<2?.3:-.3)*Math.sin(Math.PI*u),camber:.02}),material:{color:"#ff0000",emission:3}};
 const b={geometry:ribbon({path:v,width:.5,roll:u=>.3*(u-.5)}),material:{color:"#0000ff",emission:3}};
 const world={camera:{eye:[0,0,3.5],fov:42},sky:"#000",ground:"#000",lights:[],objects:frame%2?[a,b]:[b,a]};
 c.fillStyle="#000";c.fillRect(0,0,320,160);
 c.drawImage(stage.render(world),0,0);
});
</script>`;

test(
  "TS path layout vs native SVG and HTML ribbon depth agree after cuts, random seeks and worker changes",
  { timeout: 110000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-paths-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await writeFile(
      join(root, "zimotion.json"),
      JSON.stringify({
        schemaVersion: 2,
        width: 320,
        height: 160,
        fps: { numerator: 24000, denominator: 1001 },
        durationFrames: 9,
        scenes: [
          {
            id: "type",
            kind: "typescript",
            entry: "ink.js",
            durationFrames: 5,
          },
          { id: "depth", kind: "html", entry: "depth.html", durationFrames: 4 },
        ],
        shots: [
          {
            id: "letter",
            scene: "type",
            startFrame: 0,
            endFrame: 5,
            sourceStartFrame: 0,
          },
          {
            id: "weave",
            scene: "depth",
            startFrame: 5,
            endFrame: 9,
            sourceStartFrame: 0,
          },
        ],
      }),
    );
    await writeFile(join(root, "ink.ts"), measured);
    await writeFile(join(root, "depth.html"), ribbonScene);
    const { project, resources } = openProject(root);
    const start = () =>
      createBrowserRenderer(project, resources, browserOptions());
    const first = await start();
    const workers = [first];
    try {
      const images = [];
      for (let f = 0; f < 9; f++) images.push(await first.capture(f));
      assert.equal(
        new Set(images.slice(0, 5).map((p) => p.toString("base64"))).size,
        5,
      );
      const [startInk, endInk, front, back] = [0, 4, 5, 7].map(
        (i) => PNG.sync.read(images[i]).data,
      );
      function lit(data) {
        return data.filter((n, j) => j % 4 === 1 && n > 180).length;
      }
      function trace(data) {
        return data.filter(
          (n, j) =>
            j % 4 === 0 && n > 215 && data[j + 1] < 140 && data[j + 2] < 60,
        ).length;
      }
      assert.ok(lit(startInk) > 70 && lit(endInk) > 70);
      assert.ok(trace(endInk) > trace(startInk) + 250);
      const center = 4 * (80 * 320 + 160);
      assert.ok(
        front[center] > 230 &&
          front[center + 2] === 0 &&
          back[center] === 0 &&
          back[center + 2] > 230,
      );
      assert.ok(images[5].equals(images[6]) && images[7].equals(images[8]));
      const second = await start();
      workers.push(second);
      for (const [x, y] of [
        [0, 7],
        [8, 3],
        [5, 0],
        [2, 6],
        [4, 1],
        [0, 8],
      ]) {
        const pair = await Promise.all([first.capture(x), second.capture(y)]);
        assert.ok(
          pair[0].equals(images[x]) && pair[1].equals(images[y]),
          "seek " + x + "," + y,
        );
      }
    } finally {
      await Promise.all(workers.map((w) => w.close()));
      for (const w of workers) assert.ok(!w.isConnected());
    }
  },
);
