import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import { browserOptions } from "../scripts/fixtures.mjs";
import {
  initProject,
  readProgramSource,
  startTuningSession,
  snapshotProject,
  startRenderJob,
  waitForJob,
} from "../dist/packages/application/src/v1.js";

const browser = browserOptions();
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-tune-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const request = (session, data) =>
  fetch(session.url + "frame", {
    method: "POST",
    headers: {
      Origin: new URL(session.url).origin,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ schemaVersion: 1, inputs: {}, frame: 0, ...data }),
  });
async function png(session, data) {
  const res = await request(session, data);
  if (!res.ok) assert.fail(await res.text());
  assert.equal(res.headers.get("content-type"), "image/png");
  return Buffer.from(await res.arrayBuffer());
}
async function download(p, id, pattern) {
  const [d] = await Promise.all([
    p.waitForEvent("download"),
    p.locator("#" + id).click(),
  ]);
  assert.match(d.suggestedFilename(), pattern);
  return readFile(await d.path());
}
async function fixture(root) {
  const project = join(root, "custom.zim");
  await initProject(project, "program");
  const manifest = join(project, "zimotion.json");
  const source = JSON.parse(await readFile(manifest, "utf8"));
  source.durationFrames =
    source.shots[0].endFrame =
    source.scenes[0].durationFrames =
      8;
  source.fps = { numerator: 24000, denominator: 1001 };
  source.outputs = [
    { id: "paper", kind: "image", width: 401, height: 211, frame: 3 },
    { id: "short", kind: "video", width: 208, height: 312, frame: 4 },
  ];
  source.inputs = {
    ink: "#3399FF",
    scale: 0.4,
    label: "字",
    layer: true,
    camera: 3,
    offset: 1,
    free: "",
    "label-hint": "原样",
  };
  source.controls = {
    ink: { type: "color", label: "颜色" },
    scale: {
      type: "range",
      min: 0,
      max: 1,
      step: 0.1,
      label: "大小",
      group: "动效",
    },
    layer: { type: "toggle", label: "投影", group: "动效" },
    label: {
      type: "text",
      label: "<i>文案</i>",
      minLength: 1,
      maxLength: 2,
      hint: "1–2 字",
    },
    camera: {
      type: "select",
      options: [
        { label: "近景", value: 3 },
        { label: "远景", value: 7 },
      ],
    },
    offset: { type: "number", step: 0.5 },
  };
  await writeFile(manifest, JSON.stringify(source));
  await writeFile(
    join(project, "scenes", "main.ts"),
    `import {defineCanvas} from "/@zimotion/v1/canvas.js";
 export default defineCanvas((c,{view,frame,inputs:p})=>{
   if(!p || p.label==="坏")throw new Error("Custom validation");
   c.fillStyle=String(p.ink);
   c.fillRect(0,0,view.width,view.height);
   c.fillStyle=p.layer?"#000":"#fff";
   c.fillRect(8+Number(p.offset)+2*frame,Number(p.camera),20+Math.round(Number(p.scale)*100),30);
   c.font="14px sans-serif"; c.fillText(String(p.label),20,80);
 });`,
  );
  return { project, source, manifest };
}

test(
  "tune coalesces changes, validates all controls, recovers and exports the exact CLI and two-worker frames",
  { timeout: 180000 },
  async (t) => {
    const root = await workspace(t);
    const { project, source, manifest } = await fixture(root);
    const before = await readFile(manifest);
    const { baseSha256 } = await readProgramSource(project);
    const session = await startTuningSession(project, {
      browser,
      baseSha256,
      inputs: { offset: 2 },
    });
    const client = await chromium.launch(
      browser.executablePath ? browser : { channel: "chromium" },
    );
    try {
      const p = await client.newPage({
        viewport: { width: 1280, height: 720 },
      });
      const unexpected = [],
        exceptions = [];
      p.on("request", (r) => {
        if (!r.url().startsWith(session.url) && !r.url().startsWith("blob:"))
          unexpected.push(r.url());
      });
      p.on("pageerror", (e) => exceptions.push(e.message));
      const state = async (expected) =>
        p.waitForFunction((s) => document.body.dataset.state === s, expected, {
          timeout: 35000,
        });
      const ready = async () => {
        await p.waitForFunction(
          () => ["ready", "error"].includes(document.body.dataset.state),
          null,
          { timeout: 35000 },
        );
        assert.equal(await p.innerText("#status"), "已更新");
        assert.equal(await p.isEnabled("#png"), true);
      };
      await p.goto(session.url);
      await ready();
      assert.equal(await p.inputValue("#param-offset"), "2");
      assert.equal(await p.locator("#controls i").count(), 0);
      assert.equal(await p.getByText("<i>文案</i>").count(), 1);
      assert.equal(await p.inputValue("#param-label-hint"), "原样");
      assert.equal(await p.innerText("#fps"), "23.976 fps");
      assert.equal(await p.inputValue("#frame"), "3");
      assert.equal(await p.innerText("#size"), "401 × 211");
      assert.equal(
        await p.locator(".param").count(),
        Object.keys(source.inputs).length,
      );
      for (const [name, bad, good] of [
        ["scale", "0.25", "0.5"],
        ["offset", "0.25", "-0.5"],
        ["ink", "oops", "#ADf111"],
        ["label", "多余字", "风🔅"],
      ]) {
        const id = "#param-" + name;
        await p.fill(id, bad);
        await state("error");
        assert.equal(await p.getAttribute(id, "aria-invalid"), "true");
        assert.ok(
          await p.locator('[data-input="' + name + '"] .issue').isVisible(),
        );
        for (const action of ["#data", "#png"])
          assert.ok(await p.isDisabled(action));
        assert.ok(await p.isHidden("#picture"));
        await p.fill(id, good);
      }
      await p.fill("#frame", "8");
      await state("error");
      assert.ok(await p.isDisabled("#png"));
      await p.keyboard.press("Escape");
      assert.equal(await p.inputValue("#frame"), "3");
      await p.fill("#param-label", "坏");
      await state("error");
      assert.match(await p.innerText("#status"), /Custom validation/);
      assert.ok(await p.isVisible("#retry"));
      await p.click("#retry");
      await state("error");
      await p.fill("#param-label", "风🔅");
      await ready();
      // Hold one actual HTTP reply to force a late success after a new edit.
      const started = Promise.withResolvers(),
        release = Promise.withResolvers();
      await p.route(
        session.url + "frame",
        async (route) => {
          const response = await route.fetch();
          started.resolve();
          await release.promise;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      try {
        await p.click("#next");
        await started.promise;
        await p.fill("#param-scale", "0.8");
        await p.getByRole("slider", { name: "大小滑杆" }).press("ArrowRight");
        await p.selectOption("#param-camera", { label: "远景" });
        await p.click("#param-layer");
        await p.getByRole("button", { name: "short" }).click();
        assert.equal(await p.inputValue("#frame"), "4");
        await p.click("#next");
        await p.click("#prev");
        await p.fill("#frame", "6");
        assert.ok(await p.isDisabled("#png"));
        assert.ok(await p.isDisabled("#data"));
      } finally {
        release.resolve();
      }
      await ready();
      assert.equal(await p.innerText("#size"), "208 × 312");
      assert.equal(await p.getAttribute("#picture", "alt"), "short · 第 6 帧");
      const data = JSON.parse(
        await download(p, "data", /^zimotion-[a-f0-9]{12}\.json$/u),
      );
      assert.deepEqual(data, {
        ...source.inputs,
        offset: -0.5,
        camera: 7,
        layer: false,
        scale: 0.9,
        label: "风🔅",
        ink: "#ADf111",
      });
      const final = await download(p, "png", /-short-6\.png$/u);
      assert.equal(PNG.sync.read(final).height, 312);
      await p.fill("#frame", "0");
      await ready();
      assert.ok(await p.isDisabled("#prev"));
      await p.locator("#scrub").press("End");
      await ready();
      assert.ok(await p.isDisabled("#next"));
      await p.click("#prev");
      await ready();
      assert.deepEqual(await download(p, "png", /-short-6\.png$/u), final);
      const normal = await p.locator("#screen").boundingBox();
      await p.click("#expand");
      assert.equal(await p.isVisible("aside"), false);
      assert.ok(
        (await p.locator("#screen").boundingBox()).height > normal.height,
      );
      await p.keyboard.press("Escape");
      assert.ok(await p.isVisible("aside"));
      await p.setViewportSize({ width: 320, height: 590 });
      await p.click("#reset");
      await ready();
      assert.equal(await p.inputValue("#param-offset"), "1");
      assert.equal(await p.inputValue("#frame"), "6");
      assert.deepEqual(
        JSON.parse(await download(p, "data", /\.json$/u)),
        source.inputs,
      );
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(exceptions, []);
      assert.deepEqual(unexpected, []);
      const file = join(root, "choice.json");
      await writeFile(file, JSON.stringify(data));
      const target = join(root, "independent.png");
      await promisify(execFile)(
        process.execPath,
        [
          "scripts/zimotion.mjs",
          "snapshot",
          project,
          target,
          "--variant",
          "short",
          "--frame",
          "6",
          "--data",
          file,
          "--base-sha256",
          baseSha256,
        ],
        { windowsHide: true },
      );
      assert.deepEqual(await readFile(target), final);
      const job = await startRenderJob(
        project,
        join(root, "render"),
        2,
        false,
        { variant: "short", inputs: data },
      );
      const result = await waitForJob(job.directory);
      assert.equal(result.phase, "succeeded", result.diagnostic);
      assert.equal(result.output.stream.nb_read_frames, 8);
      assert.deepEqual(
        await readFile(join(result.output.frames, "000006.png")),
        final,
      );
      assert.deepEqual(await readFile(manifest), before);
      await session.close();
      await p.click("#next");
      await state("error");
      assert.ok(await p.isDisabled("#png"));
      assert.match(await p.innerText("#status"), /未连接/);
    } finally {
      await client.close();
      await session.close();
    }
  },
);

test(
  "HTML sessions retain reviewed bytes, screen overlapping requests, and preserve projects without inputs or outputs",
  { timeout: 90000 },
  async (t) => {
    const root = await workspace(t),
      project = join(root, "scene.zim");
    await initProject(project, "page");
    const manifest = join(project, "zimotion.json"),
      entry = join(project, "scenes", "main.html");
    const source = JSON.parse(await readFile(manifest, "utf8"));
    delete source.outputs;
    delete source.inputs;
    source.width = 223;
    source.height = 166;
    await writeFile(manifest, JSON.stringify(source));
    const html = `<!doctype html><html><body><script>
 window.zimotion.onFrame(({frame,inputs})=>{document.body.style.background=inputs?"red":frame===1?"blue":"green"});
 </script></body></html>`;
    await writeFile(entry, html);
    const session = await startTuningSession(project, { browser });
    const c = new AbortController();
    try {
      const independent = await snapshotProject(
        project,
        join(root, "baseline.png"),
        1,
        browser,
        { baseSha256: session.baseSha256 },
      );
      await writeFile(entry, html.replace("blue", "yellow"));
      const requests = await Promise.all([
        request(session, { frame: 1 }),
        request(session, { frame: 1 }),
      ]);
      assert.deepEqual(requests.map((r) => r.status).sort(), [200, 409]);
      const a = Buffer.from(await requests.find((r) => r.ok).arrayBuffer());
      assert.deepEqual(a, await readFile(independent.path));
      assert.notDeepEqual(a, await png(session, { frame: 7 }));
      assert.deepEqual(a, await png(session, { frame: 1 }));
      assert.equal((await request(session, { inputs: { x: 42 } })).status, 400);
      assert.equal((await request(session, { variant: "bad" })).status, 400);
      await assert.rejects(
        startTuningSession(project, { baseSha256: session.baseSha256 }),
        { code: "SOURCE_STALE" },
      );
      const replacement = await startTuningSession(project, {
        browser,
        signal: c.signal,
      });
      try {
        assert.notDeepEqual(a, await png(replacement, { frame: 1 }));
      } finally {
        c.abort();
        await replacement.closed;
      }
    } finally {
      await session.close();
    }
  },
);
