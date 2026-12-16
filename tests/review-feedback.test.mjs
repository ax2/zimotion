import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  mkdir,
  access,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  parseReviewNotes,
  prepareProgramDraft,
  draftProgram,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";
const hash = (t) => createHash("sha256").update(t).digest("hex");
const binding = {
  reportSha256: "a".repeat(64),
  width: 200,
  height: 180,
  samples: [
    { frame: 5, shot: "foil" },
    { frame: 6, shot: "next" },
  ],
  warnings: [
    { frame: 6, shot: "next", code: "text_unsafe" },
    { frame: 5, shot: "foil", code: "motion_hold" },
  ],
};
const entry = {
  frame: 5,
  shot: "foil",
  decision: "intentional",
  point: { x: 199, y: 179 },
  text: "保持这个停顿",
};
const notes = {
  schemaVersion: 1,
  reportSha256: binding.reportSha256,
  entries: [entry],
};
test("review notes bind a frame, a specific warning and a point to a single evidence file", () => {
  assert.deepEqual(parseReviewNotes(notes, binding), notes);
  const warning = {
    ...entry,
    warning: 1,
    decision: "revise",
    text: " 撤掉背景亮斑 ",
  };
  const both = parseReviewNotes(
    { ...notes, entries: [entry, warning] },
    binding,
  );
  assert.equal(both.entries[1].text, warning.text.trim());
  const atLimit = { ...entry, text: "🌱".repeat(512) };
  assert.deepEqual(
    parseReviewNotes({ ...notes, entries: [atLimit] }, binding).entries,
    [atLimit],
  );
  for (const item of [
    null,
    "",
    [],
    { ...notes, schemaVersion: 2 },
    { ...notes, insert: true },
    { ...notes, reportSha256: "b".repeat(64) },
    { ...notes, entries: [] },
    { ...notes, entries: [entry, entry] },
    { ...notes, entries: Array(129).fill(entry) },
    { ...notes, entries: Array(2) },
    JSON.parse('{"__proto__":{},"schemaVersion":1}'),
  ]) {
    assert.throws(() => parseReviewNotes(item, binding));
  }
  for (const wrong of [
    { frame: 4 },
    { frame: "5" },
    { shot: "next" },
    { warning: 0 },
    { warning: 2 },
    { warning: -1 },
    { text: atLimit.text + "a" },
    { point: { x: 200, y: 12 } },
    { point: { x: 1, y: -1 } },
    { point: { x: 1.5, y: 6 } },
    { point: { x: 1, y: 180 } },
    { text: "  " },
    { text: "bad\0" },
    { decision: "accept" },
    { path: "../x" },
    { point: { x: 4, y: 7, id: 1 } },
  ]) {
    assert.throws(() =>
      parseReviewNotes(
        { ...notes, entries: [{ ...entry, ...wrong }] },
        binding,
      ),
    );
  }
});

const html =
  "<!doctype html><body><script>window.zimotion.onFrame(()=>{});</script>";
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-feedback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, "source");
  await mkdir(join(base, "scenes"), { recursive: true });
  const fps = { numerator: 24, denominator: 1 };
  const poster = {
    id: "poster",
    kind: "image",
    width: 200,
    height: 180,
    frame: 5,
  };
  const program = {
    schemaVersion: 2,
    fps,
    durationFrames: 10,
    width: 320,
    height: 180,
    scenes: [
      { id: "a", kind: "html", entry: "scenes/index.html", durationFrames: 10 },
    ],
    shots: [
      {
        id: "foil",
        scene: "a",
        startFrame: 0,
        endFrame: 10,
        sourceStartFrame: 0,
      },
    ],
    inputs: { slogan: "private-default" },
    outputs: [poster],
  };
  await writeFile(join(base, "zimotion.json"), JSON.stringify(program));
  await writeFile(join(base, "scenes/index.html"), html);
  const { baseSha256 } = await readProgramSource(base);
  const inputs = { slogan: "private-replay" };
  const inputsSha256 = hash(JSON.stringify(Object.entries(inputs)));
  const sentry = "must not be copied to the provider";
  const quality = {
    schemaVersion: 1,
    baseSha256,
    inputsSha256,
    selected: poster,
    fps,
    durationFrames: 10,
    width: poster.width,
    height: poster.height,
    frames: [5],
    samples: [{ frame: 5, shot: "foil", image: "never-open.png" }],
    warnings: [
      {
        frame: 5,
        shot: "foil",
        code: "text_unsafe",
        example: { text: sentry },
      },
    ],
  };
  const report = join(root, "quality.json");
  const content = JSON.stringify(quality);
  await writeFile(report, content);
  const noteFile = join(root, "notes.json");
  await writeFile(
    noteFile,
    JSON.stringify({
      ...notes,
      reportSha256: hash(content),
      entries: [{ ...entry, warning: 0 }],
    }),
  );
  const data = join(root, "values.json");
  await writeFile(data, JSON.stringify(inputs));
  const brief = {
    files: ["scenes/index.html"],
    modules: ["canvas"],
    instruction: "保留标题，只改节奏",
    report,
    notes: noteFile,
    inputs,
  };
  return {
    base,
    baseSha256,
    root,
    report,
    content,
    noteFile,
    data,
    inputs,
    brief,
    sentry,
  };
}

test(
  "CLI, MCP and SDK pass only verified, selected notes to the same program provider, without execution",
  { timeout: 120000 },
  async (t) => {
    const {
      base,
      baseSha256,
      root,
      report,
      noteFile,
      data,
      inputs,
      brief,
      sentry,
    } = await fixture(t);
    const context = await prepareProgramDraft(base, brief);
    const request = JSON.stringify(context.request);
    assert.deepEqual(context.request.input.review, {
      width: 200,
      height: 180,
      variant: "poster",
      entries: [{ ...entry, issue: "text_unsafe" }],
    });
    assert.match(context.request.instructions, /untrusted observations/);
    for (const token of [
      sentry,
      root,
      "never-open.png",
      "private-default",
      "private-replay",
      hash(await readFile(report)),
      baseSha256,
    ])
      assert.ok(!request.includes(token));
    const cli = JSON.parse(
      (
        await promisify(execFile)(process.execPath, [
          "scripts/zimotion.mjs",
          "context",
          base,
          "--instruction",
          brief.instruction,
          "--file",
          "scenes/index.html",
          "--module",
          "canvas",
          "--notes",
          noteFile,
          "--report",
          report,
          "--data",
          data,
        ])
      ).stdout,
    );
    assert.deepEqual(cli, context);
    const client = await connect(root);
    try {
      const { inputs: ignored, ...rest } = brief;
      const args = { project: "source", ...rest, data: inputs };
      assert.deepEqual(await client.run("context", args), context);
      assert.deepEqual(
        await client.run("context", {
          ...args,
          report: "quality.json",
          notes: "notes.json",
          data: "values.json",
        }),
        context,
      );
      for (const field of ["report", "notes", "data"])
        assert.equal(
          (
            await client.call("context", {
              ...args,
              [field]: "../outside.json",
            })
          ).isError,
          true,
        );
    } finally {
      await client.close();
    }
    const next = join(root, "draft");
    const result = await draftProgram(base, next, brief, {
      async generateFiles(call) {
        assert.deepEqual(call, context.request);
        return {
          files: [
            { path: "scenes/index.html", text: html + "<!-- proposed -->" },
          ],
        };
      },
    });
    assert.equal(result.status, "needs-review");
    assert.equal(await readFile(join(base, "scenes/index.html"), "utf8"), html);
    assert.match(
      await readFile(join(next, "scenes/index.html"), "utf8"),
      /proposed/,
    );
  },
);
test("reject stale report bytes, altered inputs, changed source and invalid evidence before provider access", async (t) => {
  const { base, root, report, content, noteFile, brief } = await fixture(t);
  let calls = 0;
  const dest = join(root, "blocked");
  const provider = {
    async generateFiles() {
      calls++;
      throw Error("Should not call the provider");
    },
  };
  const reject = async (patch) =>
    assert.rejects(draftProgram(base, dest, { ...brief, ...patch }, provider), {
      code: "REVIEW_FEEDBACK",
    });
  for (const patch of [
    { notes: undefined },
    { report: undefined },
    { inputs: undefined },
    { inputs: { slogan: "other" } },
    { notes: root },
  ])
    await reject(patch);
  await writeFile(report, content + "\n");
  await reject({});
  const ref = JSON.parse(content);
  for (const patch of [
    { frames: [7] },
    { width: 250 },
    { revisionSha256: "b".repeat(64) },
    { samples: [{ frame: 5, shot: "other" }] },
    { warnings: [] },
    { warnings: [{ frame: 6, shot: "foil", code: "text_unsafe" }] },
  ]) {
    const changed = JSON.stringify({ ...ref, ...patch });
    await writeFile(report, changed);
    await writeFile(
      noteFile,
      JSON.stringify({
        ...notes,
        reportSha256: hash(changed),
        entries: [{ ...entry, warning: 0 }],
      }),
    );
    await reject({});
  }
  await writeFile(report, content);
  await writeFile(noteFile, JSON.stringify({ ...notes, entries: [] }));
  await assert.rejects(draftProgram(base, dest, brief, provider), {
    code: "REVIEW_FEEDBACK",
    message: /需要 1 至 128 条/,
  });
  await writeFile(noteFile, "x".repeat(524289));
  await reject({});
  await writeFile(
    noteFile,
    JSON.stringify({ ...notes, reportSha256: hash(content) }),
  );
  await writeFile(join(base, "scenes/index.html"), html + "<!--different-->");
  await reject({});
  assert.equal(calls, 0);
  await assert.rejects(access(dest), { code: "ENOENT" });
});
