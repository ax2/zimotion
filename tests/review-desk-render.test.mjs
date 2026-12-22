import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  rename,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { browserOptions } from "../scripts/fixtures.mjs";
import {
  checkVisualQuality,
  reviewProject,
  prepareProgramDraft,
  prepareVisualEvidence,
  produceProject,
} from "../dist/packages/application/src/v1.js";

const browser = browserOptions();
const digest = (b) => createHash("sha256").update(b).digest("hex");
const brief = {
  files: ["scenes/design.html"],
  modules: ["canvas"],
  instruction: "基于批注完善节奏，保留标题",
};
async function author(root, id, offset) {
  const dir = join(root, id);
  await mkdir(join(dir, "scenes"), { recursive: true });
  const program = {
    schemaVersion: 2,
    width: 224,
    height: 126,
    durationFrames: 16,
    fps: { numerator: 24, denominator: 1 },
    inputs: { title: "未显示的输入值" },
    scenes: [
      {
        id: "a",
        entry: "scenes/design.html",
        kind: "html",
        durationFrames: 16,
      },
    ],
    shots: [
      {
        id: "type",
        scene: "a",
        startFrame: 0,
        endFrame: 16,
        sourceStartFrame: 0,
      },
    ],
    outputs: [{ id: "wide", kind: "image", frame: 5, width: 303, height: 129 }],
    audio: [
      {
        id: "mid",
        source: { kind: "tone", frequency: 440 },
        startFrame: 6,
        endFrame: 10,
        gain: 2,
      },
    ],
  };
  await writeFile(join(dir, "zimotion.json"), JSON.stringify(program));
  await writeFile(
    join(dir, "scenes/design.html"),
    `<!doctype html><style>body{margin:0}</style><canvas width="320" height="180"></canvas>
 <script>const g=document.querySelector("canvas").getContext("2d");
 window.zimotion.onFrame(({frame})=>{
 g.fillStyle=frame===3?"#faf0df":"#1d1234";g.fillRect(0,0,320,180);
 g.fillStyle="#feb678";g.fillRect(25+(frame===5?${offset}:0),26,68,38);
 });</script>`,
  );
  return dir;
}

async function download(page, file) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#save").click(),
  ]);
  await download.saveAs(file);
  return JSON.parse(await readFile(file, "utf8"));
}
async function moveReport(root, result, name) {
  const moved = join(root, name);
  await rename(dirname(result.report), moved);
  const report = join(moved, basename(result.report));
  assert.equal(result.reportSha256, digest(await readFile(report)));
  const json = JSON.parse(await readFile(report, "utf8"));
  const page = join(moved, json.viewer);
  assert.equal(basename(result.viewer), json.viewer);
  const source = await readFile(page, "utf8");
  assert.ok(!source.includes("未显示的输入值") && !source.includes(root));
  return { url: pathToFileURL(page).href, report };
}

test("tilted canvas labels and explicit HTML breaks still collide with independent text", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-angled-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = await author(root, "labels", 0);
  await writeFile(
    join(dir, "scenes/design.html"),
    `<!doctype html>
  <style>body{margin:0;background:#ccdeeb}div,span{position:absolute;left:42px;top:30px;font:20px/.8 sans-serif}span{top:46px}
  canvas{width:224px;height:126px}</style>
  <div>ALPHA<br>BETA<br>GAMMA</div><span>OTHER</span>
  <canvas width="448" height="252"></canvas><script>
  const c=document.querySelector("canvas").getContext("2d");
  window.zimotion.onFrame(({frame})=>{
    document.querySelector("div").hidden=frame<2;
    document.querySelector("span").hidden=frame!==3;
    c.resetTransform();
    c.clearRect(0,0,448,252);
    if(frame<2){
      c.setTransform(2,1,-.25,2,100,76);
      c.font="18px sans-serif";
      c.fillText("SENSOR",0,0);
      c.fillText("SECOND",0,frame===0?24:4);
    }
  });
  </script>`,
  );
  const q = await checkVisualQuality(dir, join(root, "inspect"), [], browser, {
    start: 0,
    end: 4,
    verifySeek: true,
  });
  assert.ok(q.seek.matched);
  const hits = q.warnings.filter((w) => w.code === "text_overlap");
  assert.deepEqual(
    hits.map((w) => [w.frame, w.example.source, w.other.source]),
    [
      [1, "canvas", "canvas"],
      [3, "dom", "dom"],
    ],
  );
  assert.notEqual(hits[1].example.node, hits[1].other.node);
  assert.doesNotMatch(
    await readFile(q.report, "utf8"),
    /"corners"|"flow"|ALPHA|SENSOR/u,
  );
});

test(
  "overlaps identify ink on a still, mixed text and captions, keep outlines clean and survive offline notes",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-labels-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const dir = await author(root, "figure", 0);
    const file = join(dir, "zimotion.json");
    const program = JSON.parse(await readFile(file, "utf8"));
    program.captions = [
      {
        id: "subtitle",
        language: "en",
        mode: "overlay",
        cues: [{ startFrame: 4, endFrame: 5, text: "Look here" }],
      },
    ];
    await writeFile(file, JSON.stringify(program));
    await writeFile(
      join(dir, "scenes/design.html"),
      `<!doctype html>
    <body style="margin:0;background:#dccbc3">
    <span style="font:20px sans-serif;position:absolute;top:30px;left:66px" hidden>DOM-PRIVATE</span>
    <canvas></canvas><script>
    const c=document.querySelector("canvas").getContext("2d");
    c.canvas.width=innerWidth;c.canvas.height=innerHeight;
    window.zimotion.onFrame(({frame})=>{
      c.clearRect(0,0,innerWidth,innerHeight);
      document.querySelector("span").hidden=frame!==2;
      c.font="18px sans-serif";
      c.textAlign="center";
      const x=innerWidth/2,y=frame===4?108:48;
      c.fillText("SENSOR",x,y);
      if(frame===0)c.strokeText("SENSOR",x,y);
      if(frame===1||innerWidth===303)c.fillText("SECOND",x,y);
    });
    </script>`,
    );
    const output = join(root, "inspect");
    const q = await checkVisualQuality(dir, output, [], browser, {
      start: 0,
      end: 6,
      verifySeek: true,
    });
    assert.ok(q.seek.matched);
    const overlaps = q.warnings.filter((w) => w.code === "text_overlap");
    assert.deepEqual(
      overlaps.map((w) => w.frame),
      [1, 2, 4],
    );
    assert.equal(overlaps[0].example.source, "canvas");
    assert.equal(overlaps[0].other.source, "canvas");
    assert.equal(overlaps[1].example.source, "dom");
    assert.equal(overlaps[1].other.source, "canvas");
    assert.equal(overlaps[2].otherLayer, "$captions");
    for (const artifact of [q.report, q.viewer])
      assert.doesNotMatch(
        await readFile(artifact, "utf8"),
        /DOM-PRIVATE|SENSOR|SECOND|Look here/u,
      );
    const [poster] = (
      await produceProject(dir, output, { checkProofs: true, browser })
    ).outputs;
    assert.ok(poster.quality.warningCodes.includes("text_overlap"));
    const evidence = await prepareVisualEvidence(
      dir,
      poster.quality.report,
      join(root, "evidence.png"),
      {
        instruction: "Check the labels",
        frames: [5],
      },
    );
    assert.ok(
      evidence.request.input.frames[0].warnings.includes("text_overlap"),
    );
    assert.doesNotMatch(
      JSON.stringify(evidence.request.input),
      /overlapRatio|otherLayer|SENSOR|SECOND/u,
    );
    const app = await chromium.launch(
      browser.executablePath ? browser : { channel: "chromium" },
    );
    try {
      const page = await app.newPage({
        viewport: { width: 320, height: 700 },
        offline: true,
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(pathToFileURL(q.viewer).href);
      const el = (selector) => page.locator(selector);
      await el("#issues")
        .getByText(/文字范围重叠/u)
        .last()
        .click();
      assert.equal(await el("#frameId").textContent(), "第 4 帧");
      const toggle = el("#overlapToggle");
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      const checkBoxes = async () => {
        const image = await el("#image").boundingBox();
        for (const [id, box] of [
          ["#firstBox", overlaps[2].example],
          ["#secondBox", overlaps[2].other],
        ]) {
          const rect = await el(id).boundingBox();
          assert.ok(
            Math.abs(
              rect.x - image.x - (box.left * image.width) / program.width,
            ) < 1,
          );
          assert.ok(
            Math.abs(
              rect.y - image.y - (box.top * image.height) / program.height,
            ) < 1,
          );
          assert.ok(
            Math.abs(
              rect.width -
                ((box.right - box.left) * image.width) / program.width,
            ) < 1,
          );
          assert.ok(
            Math.abs(
              rect.height -
                ((box.bottom - box.top) * image.height) / program.height,
            ) < 1,
          );
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      };
      await checkBoxes();
      await el("#zoom").click();
      await checkBoxes();
      await page.setViewportSize({ width: 1248, height: 860 });
      await el("#zoom").click();
      await checkBoxes();
      await toggle.click();
      assert.ok(await el("#firstBox").isHidden());
      await el('[data-decision="revise"]').click();
      await el("#noteText").fill("把图例移到字幕上方");
      await el("#editor button[type=submit]").click();
      const notes = join(root, "notes.json");
      await download(page, notes);
      const packet = await prepareProgramDraft(dir, {
        ...brief,
        notes,
        report: q.report,
      });
      assert.equal(
        packet.request.input.review.entries[0].issue,
        "text_overlap",
      );
      await el("#next").click();
      assert.ok(await toggle.isHidden());
      assert.ok(await el("#secondBox").isHidden());
      assert.deepEqual(errors, []);
    } finally {
      await app.close();
    }
  },
);

test(
  "offline review supports pixel pins, human exceptions, trusted notes replay, responsive frames and no server or network",
  { timeout: 210000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-desk-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const a = await author(root, "原稿", 0);
    const b = await author(root, "改稿", 6);
    const output = join(root, "audit");
    const r = await reviewProject(a, b, output, "type", [], browser, {
      start: 0,
      end: 12,
      audio: true,
    });
    const q = await checkVisualQuality(b, output, [], browser, {
      start: 0,
      end: 12,
      motion: true,
      audio: true,
    });
    const still = await checkVisualQuality(b, output, [], browser, {
      variant: "wide",
      motion: true,
      audio: true,
    });
    const cmp = await moveReport(root, r, "对比 页");
    const qual = await moveReport(root, q, "质量 页");
    const poster = await moveReport(root, still, "封面");
    const notes = join(root, "notes.json");
    const app = await chromium.launch(
      browser.executablePath ? browser : { channel: "chromium" },
    );
    try {
      const page = await app.newPage({
        viewport: { width: 1536, height: 1024 },
        acceptDownloads: true,
      });
      const errors = [];
      page.setDefaultTimeout(10000);
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      await page.route(/^https?:/u, (route) => {
        errors.push("Remote " + route.request().url());
        return route.abort();
      });
      const el = (s) => page.locator(s);
      await page.goto(cmp.url);
      await el("#split").waitFor();
      assert.ok(await el("#picks").isHidden());
      assert.equal(await el("#frameId").textContent(), "第 6 帧");
      assert.equal(await el("#audioSummary").textContent(), "混音一致");
      assert.equal(await el("#strip button").count(), 12);
      await el("#split").press("ArrowRight");
      assert.equal(await el("#split").inputValue(), "43");
      await el("#prev").click();
      await el('[data-mode="delta"]').click();
      assert.match(
        await el("#revision").getAttribute("src"),
        /delta-000005.png/,
      );
      await el("#next").click();
      assert.equal(await el("#unavailable").textContent(), "本帧像素一致");
      await el("#gapToggle").click();
      assert.match(await el("#gaps").textContent(), /12–15/);
      await el("#prev").click();
      await el('[data-mode="split"]').click();
      await el("#locate").click();
      await el("#target").press("ArrowRight");
      await el("#target").press("Enter");
      const text = "注意这一处 <img src=x onerror=alert(0)> & </script> 🎞";
      await el("#noteText").fill(text);
      await el("#next").click();
      assert.equal(await el("#noteText").inputValue(), "");
      await el("#save").click();
      assert.equal(await el("#noteText").inputValue(), text);
      assert.equal(await el("#frameId").textContent(), "第 5 帧");
      await el("#editor button[type=submit]").click();
      await el("#notesTab").click();
      assert.equal(await el("#notes img").count(), 0);
      assert.ok((await el("#notes").textContent()).includes(text));
      const doc = await download(page, notes);
      assert.equal(doc.reportSha256, r.reportSha256);
      assert.deepEqual(doc.entries, [
        {
          frame: 5,
          shot: "type",
          decision: "revise",
          text,
          point: { x: 113, y: 63 },
        },
      ]);
      const feedback = { ...brief, report: cmp.report, notes };
      assert.deepEqual(
        (await prepareProgramDraft(b, feedback)).request.input.review.entries,
        doc.entries,
      );
      await assert.rejects(prepareProgramDraft(a, feedback), {
        code: "REVIEW_FEEDBACK",
      });
      await page.reload();
      await el("#input").setInputFiles(notes);
      await el("#notes button").waitFor();
      assert.equal(await el("#noteText").inputValue(), text);
      assert.ok(await el("#pin").isVisible());
      // The frame must adapt in the layout that changed the available space.
      // A deferred ResizeObserver update still exposes stale bounds to clicks.
      const immediate = await el("#media").evaluate((media) => {
        const frame = document.getElementById("image");
        const sizes = [
          [362, 200],
          [298, 161],
          [177, 353],
          [810, 176],
        ];
        const result = sizes.map(([width, height]) => {
          media.style.width = width + "px";
          media.style.height = height + "px";
          return [
            frame.clientWidth,
            frame.clientHeight,
            media.scrollWidth - media.clientWidth,
            media.scrollHeight - media.clientHeight,
          ];
        });
        media.style.removeProperty("width");
        media.style.removeProperty("height");
        return result;
      });
      assert.deepEqual(immediate, [
        [356, 200, 0, 0],
        [286, 161, 0, 0],
        [177, 100, 0, 0],
        [313, 176, 0, 0],
      ]);
      for (const [width, height] of [
        [1536, 1024],
        [1280, 720],
        [1024, 768],
        [768, 1024],
        [390, 844],
        [320, 700],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(
          () => document.documentElement.scrollWidth <= innerWidth,
        );
        assert.ok(
          await el("#image").evaluate(
            (e) => e.getBoundingClientRect().width > 100,
          ),
        );
        const media = await el("#media").evaluate((e) => [
          e.scrollWidth - e.clientWidth,
          e.scrollHeight - e.clientHeight,
        ]);
        assert.ok(
          media.every((n) => n <= 1),
          JSON.stringify({ width, media }),
        );
      }
      await page.goto(qual.url);
      await el("#input").setInputFiles(notes);
      await el("#notice")
        .filter({ hasText: /不匹配/ })
        .waitFor();
      assert.equal(await el("#count").textContent(), "0");
      assert.ok(await el("#modes").isHidden());
      assert.ok(
        await el("#audioIssues")
          .getByText(/混音削波/)
          .isVisible(),
      );
      const issue = q.warnings.findIndex(
        (w) => w.code === "motion_pulse" && w.frame === 3,
      );
      assert.ok(issue >= 0);
      const flags = q.suggestedFrames
        .map((s) => "--frame " + s.frame)
        .join(" ");
      assert.ok(
        q.suggestedFrames.some(
          (s) => s.frame === 3 && s.codes.includes("motion_pulse"),
        ),
      );
      await el("#picks summary").click();
      assert.equal(await el("#pickFlags").inputValue(), flags);
      await el("#pickFlags").click();
      assert.ok(
        await el("#pickFlags").evaluate(
          (field) =>
            field.selectionStart === 0 &&
            field.selectionEnd === field.value.length &&
            field.scrollWidth <= field.clientWidth + 1,
        ),
      );
      assert.equal(
        await el("#pickList button").count(),
        q.suggestedFrames.length,
      );
      await el('#pickList [data-frame="3"]').click();
      assert.equal(await el("#frameId").textContent(), "第 3 帧");
      await el("#pickToggle").click();
      assert.equal(await el('#pickList [data-frame="3"]').count(), 0);
      const manual = q.frames.find(
        (f) => !q.suggestedFrames.some((s) => s.frame === f),
      );
      await el("#strip button").nth(q.frames.indexOf(manual)).click();
      await el("#pickToggle").click();
      assert.match(
        await el(`#pickList [data-frame="${manual}"]`).textContent(),
        /手动选择/,
      );
      assert.equal(
        await el("#pickFlags").inputValue(),
        q.suggestedFrames
          .map((s) => (s.frame === 3 ? manual : s.frame))
          .sort((a, b) => a - b)
          .map((n) => "--frame " + n)
          .join(" "),
      );
      await el("#pickReset").click();
      assert.equal(await el("#pickFlags").inputValue(), flags);
      assert.equal(await el("#count").textContent(), "0");
      await el("#picks summary").click();
      await el("#issues")
        .getByText(/单帧突变/)
        .first()
        .click();
      await el('[data-decision="intentional"]').click();
      await el("#noteText").fill("单帧脉冲属于有意设计");
      await el("#noteText").press("Control+Enter");
      const exc = await download(page, notes);
      assert.equal(exc.entries[0].frame, 3);
      assert.equal(exc.entries[0].warning, issue);
      assert.equal(exc.entries[0].decision, "intentional");
      const after = await prepareProgramDraft(b, {
        ...brief,
        report: qual.report,
        notes,
      });
      assert.equal(after.request.input.review.entries[0].issue, "motion_pulse");
      assert.equal(digest(await readFile(qual.report)), q.reportSha256);
      await page.goto(poster.url);
      await el("#frameId").filter({ hasText: "第 5 帧" }).waitFor();
      assert.equal(still.suggestedFrames[0].reason, "only");
      await el("#picks summary").click();
      assert.equal(await el("#pickFlags").inputValue(), "--frame 5");
      await el("#pickToggle").click();
      assert.ok(await el("#pickFlags").isDisabled());
      await el("#pickReset").click();
      await el("#picks summary").click();
      assert.ok(
        (await el("#strip").isHidden()) && (await el("#sound").isHidden()),
      );
      await el("#locate").click();
      const rect = await el("#target").boundingBox();
      await el("#target").click({
        position: { x: rect.width * 0.25, y: rect.height * 0.75 },
      });
      await el("#noteText").fill("公众号封面左下留空。");
      await el("#editor button[type=submit]").click();
      const pinned = await download(page, notes);
      assert.ok(
        Math.abs(pinned.entries[0].point.x - 75) <= 1 &&
          Math.abs(pinned.entries[0].point.y - 96) <= 1,
      );
      const ctx = await prepareProgramDraft(b, {
        ...brief,
        report: poster.report,
        notes,
      });
      assert.equal(ctx.request.input.review.variant, "wide");
      assert.equal(ctx.request.input.review.width, 303);
      assert.deepEqual(errors, []);
    } finally {
      await app.close();
    }
  },
);
