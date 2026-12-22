import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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
import { executeAuthoring } from "../scripts/authoring.mjs";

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
async function fixture(t, reference) {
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
    ...(reference && {
      captions: [
        {
          id: "speech",
          language: reference.script.language,
          mode: "scene",
          cues: reference.script.segments.map((s, i) => ({
            startFrame: 3 * i,
            endFrame: 3 * i + 3,
            text: s.narration,
          })),
        },
      ],
    }),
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
test("local quality suggestions cannot add frames, choose files or authorize evidence", async (t) => {
  const { root, project, file, report, preview } = await fixture(t);
  report.suggestedFrames = [
    {
      frame: 3,
      reason: "signal",
      codes: ["private suggestion"],
      image: "../unexpected.png",
    },
  ];
  await writeFile(file, JSON.stringify(report));
  const extra = join(root, "explicit.png");
  const chosen = await prepareVisualEvidence(project, file, extra, options);
  assert.deepEqual(chosen.samples, preview.samples);
  assert.deepEqual(chosen.request, preview.request);
  assert.notEqual(chosen.reportSha256, preview.reportSha256);
  assert.equal(
    hash(await readFile(extra)),
    hash(await readFile(join(root, "check.png"))),
  );
  await assert.rejects(
    prepareVisualEvidence(project, file, join(root, "ignored.png"), {
      instruction: options.instruction,
    }),
    /Select 1–6/,
  );
});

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
test("selected speech references are explicit, transcript checked and included in the approved evidence only", async (t) => {
  const referenceStory = {
    schemaVersion: 1,
    request: {
      source:
        "Private preface. At dusk the interval was ten minutes. Other unpublished sentence.",
      instruction: "Private request.",
    },
    script: {
      title: "Private draft title",
      language: "en-US",
      direction: "Private direction",
      segments: [
        {
          id: "intro",
          quote: "At dusk the interval was ten minutes.",
          narration: "The gap was ten minutes.",
          visual: "Private staging",
        },
        {
          id: "turn",
          quote: "Other unpublished sentence.",
          narration: "Second hidden cue.",
          visual: "Unselected",
        },
      ],
    },
  };
  const { project, root, file, out } = await fixture(t, referenceStory);
  const brief = { instruction: "Check the chart.", frames: [1] };
  const plain = await prepareVisualEvidence(
    project,
    file,
    join(root, "plain.png"),
    brief,
  );
  const packet = await prepareVisualEvidence(
    project,
    file,
    join(root, "with.png"),
    { ...brief, referenceStory },
  );
  const expected = {
    quote: "At dusk the interval was ten minutes.",
    narration: "The gap was ten minutes.",
  };
  assert.deepEqual(packet.request.input.frames, [
    { frame: 1, warnings: [], reference: expected },
  ]);
  assert.doesNotMatch(
    JSON.stringify(packet.request),
    /Private preface|Private request|Private draft|Private direction|Private staging|Other unpublished|Second hidden|Unselected|intro/,
  );
  assert.doesNotMatch(JSON.stringify(plain.request), /ten minutes/);
  assert.notEqual(plain.evidenceSha256, packet.evidenceSha256);
  assert.deepEqual(await readFile(plain.sheet), await readFile(packet.sheet));
  let sent = 0;
  const send = (ref) =>
    critiqueProject(
      project,
      file,
      out,
      { ...brief, referenceStory: ref, evidenceSha256: packet.evidenceSha256 },
      {
        async inspect(request) {
          sent++;
          assert.deepEqual(request.input, packet.request.input);
          return { entries: [answer.entries[0]] };
        },
      },
    );
  const altered = structuredClone(referenceStory);
  altered.script.segments[0].quote = "the interval was ten minutes.";
  await assert.rejects(send(altered), { code: "CRITIQUE_INPUT" });
  await assert.rejects(send(undefined), { code: "CRITIQUE_INPUT" });
  const mismatch = structuredClone(referenceStory);
  mismatch.script.segments[1].narration = "A different line.";
  await assert.rejects(send(mismatch), { code: "STORY_MISMATCH" });
  assert.equal(sent, 0);
  const story = join(root, "story.json");
  await writeFile(story, JSON.stringify(referenceStory));
  const { stdout } = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url)),
    "evidence",
    project,
    file,
    join(root, "cli.png"),
    "--instruction",
    brief.instruction,
    "--frame",
    "1",
    "--reference-story",
    story,
  ]);
  assert.equal(JSON.parse(stdout).evidenceSha256, packet.evidenceSha256);
  const mcp = await connect(root);
  try {
    for (const [i, ref] of [referenceStory, "story.json"].entries()) {
      const local = await mcp.run("evidence", {
        ...brief,
        project,
        report: file,
        output: "ref" + i + ".png",
        referenceStory: ref,
      });
      assert.equal(local.evidenceSha256, packet.evidenceSha256);
      assert.deepEqual(local.request, packet.request);
    }
    const escaped = await mcp.call("evidence", {
      ...brief,
      project,
      report: file,
      output: "reject.png",
      referenceStory: "../story.json",
    });
    assert.equal(escaped.structuredContent.code, "WORKSPACE_PATH");
  } finally {
    await mcp.close();
  }
  await send(referenceStory);
  assert.equal(sent, 1);
});

test("opt-in CLI receipts report both attempts after an incomplete rewrite without logging model content", async (t) => {
  const { root, project, file, preview, out } = await fixture(t);
  const cli = fileURLToPath(
    new URL("../scripts/zimotion.mjs", import.meta.url),
  );
  const args = [
    "critique",
    project,
    file,
    out,
    "--instruction",
    options.instruction,
    "--model",
    "private-model",
    "--frame",
    "4",
    "--frame",
    "1",
    "--evidence-sha256",
    preview.evidenceSha256,
    "--file",
    entry,
    "--destination",
    join(root, "draft"),
  ];
  const launch = (extra, flags, token) =>
    promisify(execFile)(process.execPath, [...extra, cli, ...args, ...flags], {
      env: { ...process.env, OPENAI_API_KEY: token },
    });
  for (const flags of [[], ["--usage"]]) {
    await assert.rejects(launch([], flags, ""), (err) => {
      const diagnostic = JSON.parse(err.stderr);
      assert.equal(diagnostic.code, "PROVIDER_CONFIG");
      assert.deepEqual(diagnostic.usage, flags.length ? [] : undefined);
      return true;
    });
  }
  const replies = [
    {
      status: "completed",
      usage: {
        input_tokens: 24,
        output_tokens: 3,
        total_tokens: 27,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 1 },
      },
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(answer) }],
        },
      ],
    },
    {
      status: "incomplete",
      usage: {
        input_tokens: 7,
        output_tokens: 2,
        total_tokens: "not numeric",
        input_tokens_details: { cached_tokens: 99 },
        output_tokens_details: { reasoning_tokens: -1 },
        account: "private-data",
      },
    },
  ];
  const preload =
    "const replies=" +
    JSON.stringify(replies) +
    ";globalThis.fetch=async()=>Response.json(replies.shift())";
  const mock = [
    "--import",
    "data:text/javascript;base64," + Buffer.from(preload).toString("base64"),
  ];
  await assert.rejects(launch(mock, ["--usage"], "private-token"), (err) => {
    const diagnostic = JSON.parse(err.stderr);
    assert.equal(diagnostic.code, "PROVIDER_INCOMPLETE");
    assert.doesNotMatch(
      err.stderr,
      /private-token|private-data|private-model|PRIVATE CODE/,
    );
    assert.deepEqual(
      diagnostic.usage.map(({ elapsedMs, ...x }) => x),
      [
        {
          step: "critique",
          status: "parsed",
          inputTokens: 24,
          outputTokens: 3,
          totalTokens: 27,
          cachedInputTokens: 0,
          reasoningTokens: 1,
        },
        {
          step: "program",
          status: "incomplete",
          inputTokens: 7,
          outputTokens: 2,
          totalTokens: null,
          cachedInputTokens: null,
          reasoningTokens: null,
        },
      ],
    );
    return true;
  });
  assert.equal(JSON.parse(await readFile(out, "utf8")).entries.length, 2);
  await assert.rejects(access(join(root, "draft")), { code: "ENOENT" });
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
      usage: {
        input_tokens: 110,
        output_tokens: 39,
        total_tokens: 149,
        input_tokens_details: { cached_tokens: 10 },
        output_tokens_details: { reasoning_tokens: 12 },
        message: "private account details",
      },
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(value) }],
        },
      ],
    });
  });
  const usage = [];
  const collect = (entry) => usage.push(entry);
  const revision = {
    destination: join(root, "next"),
    files: [entry],
    provider: createOpenAIProgramProvider("artist", collect),
  };
  const result = await critiqueProject(
    project,
    file,
    out,
    { ...args, revision },
    createOpenAICritiqueProvider("viewer", collect),
  );
  assert.equal(result.status, "needs-review");
  assert.deepEqual(
    usage.map((x) => x.step),
    ["critique", "program"],
  );
  for (const { step, elapsedMs, ...details } of usage) {
    assert.ok(Number.isSafeInteger(elapsedMs) && elapsedMs >= 0);
    assert.deepEqual(details, {
      status: "parsed",
      inputTokens: 110,
      outputTokens: 39,
      totalTokens: 149,
      cachedInputTokens: 10,
      reasoningTokens: 12,
    });
  }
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
test("opt-in revision gets an independent copy of the approved picture, without re-reading a changed file", async (t) => {
  const { project, file, out, root, args, preview } = await fixture(t);
  const original = await readFile(preview.sheet);
  const revision = {
    files: [entry],
    destination: join(root, "checked"),
    shareSheet: true,
    provider: {
      async generateFiles(request) {
        assert.match(request.instructions, /attached PNG/);
        assert.deepEqual(Buffer.from(request.reviewSheet), original);
        assert.deepEqual(
          request.input.review.entries,
          answer.entries.map((e, i) => ({ ...e, shot: i ? "turn" : "intro" })),
        );
        assert.doesNotMatch(
          JSON.stringify(request.input),
          /data:image|private notice|unreleased value/,
        );
        return { files: [{ path: entry, text: html + "<!-- new -->" }] };
      },
    },
  };
  let inspected = 0;
  const viewer = {
    async inspect(_packet, image) {
      inspected++;
      assert.deepEqual(Buffer.from(image), original);
      image.fill(0);
      await writeFile(preview.sheet, "replacement");
      return answer;
    },
  };
  for (const shareSheet of ["false", null, 1])
    await assert.rejects(
      critiqueProject(
        project,
        file,
        out,
        { ...args, revision: { ...revision, shareSheet } },
        viewer,
      ),
    );
  assert.equal(inspected, 0);
  const result = await critiqueProject(
    project,
    file,
    out,
    { ...args, revision },
    viewer,
  );
  assert.equal(inspected, 1);
  assert.equal(result.status, "needs-review");
  assert.ok(!JSON.stringify(result).includes("reviewSheet"));
});
test("critique can send one approved sheet to a second model only with the full revision scope", async (t) => {
  const { project, file, out, root, args, preview } = await fixture(t);
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "local-critique-test";
  t.after(() => {
    if (before === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = before;
  });
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const data =
      body.model === "critic"
        ? answer
        : { files: [{ path: entry, text: html + "<!-- altered -->" }] };
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(data) }],
        },
      ],
    });
  });
  const v = {
    ...args,
    project,
    report: file,
    output: out,
    model: "critic",
    files: [entry],
    destination: join(root, "new"),
    programModel: "artist",
    shareSheet: true,
  };
  const call = (patch) => executeAuthoring("critique", { ...v, ...patch });
  for (const invalid of [
    { files: undefined, destination: undefined },
    { programModel: " " },
    { files: undefined },
    { destination: undefined },
    { shareSheet: "true" },
  ])
    await assert.rejects(call(invalid));
  assert.equal(bodies.length, 0);
  const result = await call({});
  assert.equal(result.status, "needs-review");
  assert.deepEqual(
    bodies.map((b) => b.model),
    ["critic", "artist"],
  );
  const bytes = await readFile(preview.sheet, "base64");
  for (const body of bodies) {
    const [data, pic] = body.input[0].content;
    assert.equal(body.input[0].content.length, 2);
    assert.equal(pic.image_url, "data:image/png;base64," + bytes);
    assert.equal(pic.detail, "high");
    assert.doesNotMatch(
      data.text,
      /data:image|private notice|unreleased value/,
    );
  }
  assert.ok(bodies[1].stream);
  assert.doesNotMatch(JSON.stringify(bodies[0]), /PRIVATE CODE/);
  assert.match(bodies[1].input[0].content[0].text, /PRIVATE CODE/);
});
test("partial, off-frame and untrusted reviews cannot trigger a revision. A keep decision and cancellation spend no second call", async (t) => {
  const { project, file, out, root, args } = await fixture(t);
  let count = 0;
  const revision = {
    destination: join(root, "next"),
    files: [entry],
    shareSheet: true,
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
