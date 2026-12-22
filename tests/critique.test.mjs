import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  access,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PNG } from "pngjs";
import {
  createOpenAICritiqueProvider,
  createOpenAIProgramProvider,
  prepareVisualEvidence,
  critiqueProject,
  readProgramSource,
  prepareProgramDraft,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";

const hash = (data) => createHash("sha256").update(data).digest("hex");
const options = {
  instruction: "检查明暗层次和文案留位，保留其他场景",
  frames: [4, 1],
};
const entry = "scenes/main.html";
const html =
  "<!doctype html><body>PRIVATE CODE<script>throw Error('must never run')</script>";
const answer = {
  entries: [
    { frame: 1, decision: "intentional", text: "保留左侧光源" },
    {
      frame: 4,
      decision: "revise",
      text: "标题与背景反差低，压暗挡住数字的光晕",
    },
  ],
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zm-evidence-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = join(root, "project"),
    folder = join(root, "qa"),
    file = join(folder, "quality.json"),
    out = join(root, "notes.json");
  await mkdir(join(project, "scenes"), { recursive: true });
  await mkdir(join(folder, "frames"), { recursive: true });
  const layout = {
    width: 80,
    height: 48,
    durationFrames: 6,
    fps: { numerator: 30, denominator: 1 },
  };
  const inputs = { hidden: "unreleased value" };
  const manifest = {
    schemaVersion: 2,
    ...layout,
    inputs,
    scenes: [{ id: "scene", entry, kind: "html", durationFrames: 6 }],
    shots: [
      {
        id: "intro",
        scene: "scene",
        startFrame: 0,
        endFrame: 3,
        sourceStartFrame: 0,
      },
      {
        id: "turn",
        scene: "scene",
        startFrame: 3,
        endFrame: 6,
        sourceStartFrame: 3,
      },
    ],
  };
  await writeFile(join(project, "zimotion.json"), JSON.stringify(manifest));
  await writeFile(join(project, entry), html);
  const { baseSha256 } = await readProgramSource(project);
  const report = {
    schemaVersion: 1,
    ...layout,
    baseSha256,
    inputsSha256: hash(JSON.stringify(Object.entries(inputs))),
    frames: [1, 3, 4],
    samples: [],
    warnings: [
      {
        frame: 4,
        shot: "turn",
        code: "text_clipped",
        secret: "private notice",
      },
      { frame: 3, shot: "turn", code: "text_small" },
    ],
  };
  for (const frame of report.frames) {
    const png = new PNG(layout);
    png.data.fill(
      frame === 1
        ? Buffer.from([80, 120, 40, 255])
        : frame === 4
          ? Buffer.from([28, 37, 235, 255])
          : Buffer.from([255, 0, 0, 255]),
    );
    if (frame === 1) png.data.writeUInt32BE(0xff000000, 0);
    const image = "frames/00000" + frame + ".png";
    await writeFile(join(folder, image), PNG.sync.write(png));
    report.samples.push({
      frame,
      shot: frame === 1 ? "intro" : "turn",
      image,
      metrics: { rgbaSha256: hash(png.data) },
    });
  }
  await writeFile(file, JSON.stringify(report));
  const preview = await prepareVisualEvidence(
    project,
    file,
    join(root, "check.png"),
    options,
  );
  return {
    root,
    project,
    folder,
    file,
    out,
    report,
    preview,
    args: { ...options, evidenceSha256: preview.evidenceSha256 },
  };
}
test("selection binds measured pixels, excludes unrelated evidence and produces the same MCP image", async (t) => {
  const { root, project, file, preview } = await fixture(t);
  assert.deepEqual(preview.samples, [
    { frame: 1, shot: "intro", warnings: [] },
    { frame: 4, shot: "turn", warnings: ["text_clipped"] },
  ]);
  const body = JSON.stringify(preview.request);
  for (const word of [
    "PRIVATE CODE",
    "unreleased value",
    "private notice",
    "text_small",
    "intro",
    root,
    preview.baseSha256,
  ])
    assert.ok(!body.includes(word));
  const sheet = await readFile(preview.sheet);
  const { data } = PNG.sync.read(sheet);
  let visible = 0;
  for (let i = 0; i < data.length; i += 4) {
    assert.ok(data[i] !== 255 || data[i + 1] !== 0 || data[i + 2] !== 0);
    if (data[i] === 80 && data[i + 1] === 120) visible++;
  }
  assert.ok(visible > 100);
  const mcp = await connect(root);
  try {
    const receipt = await mcp.call("evidence", {
      project,
      report: file,
      output: "external.png",
      ...options,
      frames: [1, 4],
    });
    assert.ok(!receipt.isError, receipt.content[0].text);
    assert.equal(
      receipt.structuredContent.evidenceSha256,
      preview.evidenceSha256,
    );
    assert.equal(receipt.content[1].data, sheet.toString("base64"));
    const notes = {
      schemaVersion: 1,
      reportSha256: preview.reportSha256,
      entries: answer.entries.map((item, i) => ({
        ...item,
        shot: preview.samples[i].shot,
      })),
    };
    const revise = {
      project,
      report: file,
      instruction: options.instruction,
      files: [entry],
      modules: ["canvas"],
      notes,
    };
    const context = await mcp.run("context", revise);
    assert.deepEqual(context.request.input.review.entries, notes.entries);
    assert.equal(
      (
        await mcp.call("context", {
          ...revise,
          notes: { ...notes, reportSha256: "0".repeat(64) },
        })
      ).isError,
      true,
    );
    assert.equal(
      (
        await mcp.call("evidence", {
          project,
          report: "../qa.json",
          output: "refused.png",
          ...options,
        })
      ).structuredContent.code,
      "WORKSPACE_PATH",
    );
    assert.ok(
      !(await mcp.tools()).some((tool) => tool.name === "zimotion_critique"),
    );
  } finally {
    await mcp.close();
  }
});
test("mismatched inputs, forged selection, malformed PNG, stale code or changed evidence block the call", async (t) => {
  const { project, file, out, folder, report, args } = await fixture(t);
  let calls = 0;
  const provider = {
    async inspect() {
      calls++;
      return answer;
    },
  };
  const run = (extra) =>
    critiqueProject(project, file, out, { ...args, ...extra }, provider);
  for (const extra of [
    { frames: [] },
    { frames: [3] },
    { frames: [1, 2] },
    { frames: [1, 1] },
    { frames: [0, 1, 2, 3, 4, 5, 6] },
    { frames: [1.5] },
    { instruction: "changed" },
    { inputs: { hidden: "other" } },
    { evidenceSha256: "a".repeat(64) },
  ])
    await assert.rejects(run(extra));
  const original = await readFile(file);
  const image = join(folder, report.samples[0].image);
  const bytes = await readFile(image);
  await writeFile(image, await readFile(join(folder, report.samples[1].image)));
  await assert.rejects(run({}), /pixels changed/);
  await writeFile(image, Buffer.alloc(36));
  await assert.rejects(run({}), /dimensions changed/);
  await writeFile(image, bytes);
  const redirect = structuredClone(report);
  redirect.samples[0].image = "../other.png";
  await writeFile(file, JSON.stringify(redirect));
  await assert.rejects(run({}), /quality image/);
  await writeFile(file, Buffer.concat([original, Buffer.from(" ")]));
  await assert.rejects(run({}), /approved preview/);
  await writeFile(file, original);
  await writeFile(join(project, entry), html + " ");
  await assert.rejects(run({}), /does not match/);
  assert.equal(calls, 0);
  await assert.rejects(access(out), { code: "ENOENT" });
});
test("explicit online review sends exactly the approved PNG once and only notes to the scoped artist", async (t) => {
  const { project, file, out, root, preview, args } = await fixture(t);
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "local-test";
  t.after(() => {
    if (before === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = before;
  });
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(init.body);
    bodies.push(body);
    const value =
      bodies.length === 1
        ? answer
        : { files: [{ path: entry, text: html + "<!-- checked -->" }] };
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(value) }],
        },
      ],
    });
  });
  const revision = {
    destination: join(root, "next"),
    files: [entry],
    provider: createOpenAIProgramProvider("artist"),
  };
  const result = await critiqueProject(
    project,
    file,
    out,
    { ...args, revision },
    createOpenAICritiqueProvider("viewer"),
  );
  assert.equal(result.status, "needs-review");
  assert.deepEqual(result.revise, [4]);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].store, false);
  const [text, picture] = bodies[0].input[0].content;
  assert.deepEqual(JSON.parse(text.text), preview.request.input);
  assert.equal(picture.type, "input_image");
  assert.equal(
    picture.image_url,
    "data:image/png;base64," + (await readFile(preview.sheet, "base64")),
  );
  assert.equal(bodies[1].input.includes("data:image"), false);
  const artist = JSON.parse(bodies[1].input);
  assert.equal(artist.files[0].path, entry);
  assert.equal(artist.review.entries[1].shot, "turn");
  assert.equal(artist.review.entries[1].text, answer.entries[1].text);
  assert.equal((await readProgramSource(project, entry)).text, html);
  assert.equal(
    (await readProgramSource(revision.destination, entry)).text,
    html + "<!-- checked -->",
  );
  const again = await prepareProgramDraft(project, {
    instruction: options.instruction,
    files: [entry],
    report: file,
    notes: out,
  });
  assert.deepEqual(again.request.input, artist);
  await assert.rejects(
    critiqueProject(
      project,
      file,
      out,
      args,
      createOpenAICritiqueProvider("viewer"),
    ),
    { code: "OUTPUT_EXISTS" },
  );
  assert.equal(bodies.length, 2);
});
test("partial, off-frame and untrusted reviews cannot trigger a revision. A keep decision and cancellation spend no second call", async (t) => {
  const { project, file, out, root, args } = await fixture(t);
  let count = 0;
  const revision = {
    destination: join(root, "next"),
    files: [entry],
    provider: {
      async generateFiles() {
        count++;
        throw Error("unexpected");
      },
    },
  };
  const run = (reply, signal) =>
    critiqueProject(
      project,
      file,
      out,
      { ...args, revision },
      {
        async inspect() {
          return reply();
        },
      },
      signal,
    );
  for (const value of [
    null,
    { entries: [] },
    { entries: [answer.entries[0], answer.entries[0]] },
    { entries: [...answer.entries].reverse() },
    { entries: [{ ...answer.entries[0], shot: "turn" }, answer.entries[1]] },
    { ...answer, files: [] },
    { entries: [{ ...answer.entries[0], text: "" }, answer.entries[1]] },
  ])
    await assert.rejects(run(() => value));
  const aborted = new AbortController();
  await assert.rejects(
    run(() => {
      aborted.abort();
      return answer;
    }, aborted.signal),
    { code: "CREATIVE_CANCELLED" },
  );
  await assert.rejects(access(out), { code: "ENOENT" });
  const result = await run(() => ({
    entries: answer.entries.map((item) => ({
      ...item,
      decision: "intentional",
    })),
  }));
  assert.equal(result.status, "reviewed");
  assert.deepEqual(result.revise, []);
  assert.equal(count, 0);
});
