import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  audioSampleAtFrame,
  readWave,
} from "../dist/packages/core/src/index.js";
import {
  prepareStory,
  parseStory,
  readStory,
  createStory,
  createOpenAIStoryProvider,
  createOpenAIProgramProvider,
  createRecordingProvider,
  narrateStory,
  directStory,
  prepareProgramDraft,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import { connect } from "./mcp-client.mjs";
import { request, script, story, speech, wave } from "./story-fixture.mjs";
import { trimSynthesisPadding } from "../dist/packages/application/src/speech.js";

test("local synthesis drops only surplus zero samples, preserving quiet tails in either channel", () => {
  const original = wave(50000, 0);
  original.writeInt16LE(-1, 46 + 11001 * 4);
  const result = readWave(trimSynthesisPadding(original));
  assert.equal(result.samples, 11002 + 8640);
  assert.equal(result.read(11001, 1), -1 / 32768);
  assert.equal(result.read(result.samples - 1, 1), 0);
  assert.equal(readWave(original).samples, 50000);
  assert.equal(trimSynthesisPadding(wave(2000)).length, 8044);
});

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), "zimotion-story-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("story validates user-owned facts, exact quotes, instructions and IDs before speech", async () => {
  const brief = prepareStory(request);
  assert.equal(brief.responseSchema.additionalProperties, false);
  assert.deepEqual(parseStory(story).request, brief.request);
  assert.equal(parseStory(story).script.direction, script.direction);
  for (const patch of [
    { source: " " },
    { instruction: "\0" },
    { verbatim: "yes" },
    { keep: ["22"] },
    { keep: ["12", "12"] },
    { source: "e".repeat(24001) },
    { code: "execute" },
  ])
    assert.throws(() => prepareStory({ ...request, ...patch }), {
      code: "STORY_INVALID",
    });
  for (const patch of [
    { language: "wrong tag" },
    { segments: [] },
    { segments: [script.segments[0], script.segments[0]] },
    { anything: "untrusted" },
    { title: "" },
  ])
    assert.throws(
      () => parseStory({ ...story, script: { ...script, ...patch } }),
      { code: "STORY_INVALID" },
    );
  for (const patch of [
    { id: "../copy" },
    { quote: "invented" },
    { narration: "11 pedals." },
    { narration: "-12 pedals." },
    { narration: "12 pedals.\n12 pedals." },
    { narration: "12" },
    { url: "file:///" },
  ])
    assert.throws(
      () =>
        parseStory({
          ...story,
          script: {
            ...script,
            segments: [{ ...script.segments[0], ...patch }],
          },
        }),
      { code: "STORY_INVALID" },
    );
  for (const source of ["112 pedals.", "-12 pedals.", "0.12 pedals."])
    assert.throws(
      () =>
        parseStory({
          ...story,
          request: { ...request, source },
          script: {
            ...script,
            segments: [{ ...script.segments[0], quote: "12 pedals." }],
          },
        }),
      /Number or sign/,
    );
  const a = "前方是站台。",
    b = "列车将在3分钟后到达。";
  const text = { source: a + "\r\n" + b, instruction: "逐字", verbatim: true };
  const writer = {
    async generateScript(body) {
      body.request.source = "mutated";
      return {
        ...script,
        segments: [a, b].map((n, i) => ({
          id: "s" + i,
          narration: n,
          quote: n,
          visual: "fade",
        })),
      };
    },
  };
  const result = await createStory(text, writer);
  assert.equal(result.request.source, text.source);
  for (const parts of [
    result.script.segments.slice(0, 1),
    result.script.segments.slice().reverse(),
  ])
    assert.throws(
      () =>
        parseStory({
          ...result,
          script: { ...result.script, segments: parts },
        }),
      { code: "STORY_INVALID" },
    );
  assert.throws(
    () => parseStory({ ...story, request: { ...request, verbatim: true } }),
    /Verbatim/,
  );
});

test("sample boundaries do not accumulate rounding, preserve stereo and cover the last partial frame", async (t) => {
  const root = await workspace(t);
  const fps = { numerator: 30000, denominator: 1001 };
  const segments = Array.from({ length: 40 }, (_, i) => ({
    ...script.segments[0],
    id: "beat" + i,
  }));
  const times = await narrateStory(
    { ...story, script: { ...script, segments } },
    join(root, "clip.zim"),
    {
      ...speech,
      async speak({ index }) {
        return wave(4010, index + 1);
      },
    },
    { fps, width: 320, height: 180 },
  );
  const { project } = await readProgramSource(times.directory);
  const audio = readWave(
    await readFile(join(times.directory, times.voice.path)),
  );
  assert.equal(times.samples, 40 * 4010);
  assert.ok(times.padding > 0 && times.padding < 1603);
  assert.equal(audio.samples, audioSampleAtFrame(times.durationFrames, fps));
  assert.equal(audio.samples, times.samples + times.padding);
  assert.equal(audio.read(times.samples - 1, 0), 40 / 32768);
  assert.equal(audio.read(times.samples, 0), 0);
  assert.equal(project.captions[0].cues.length, 40);
  for (const [i, segment] of times.timing.entries()) {
    assert.equal(segment.startSample, i * 4010);
    assert.equal(
      segment.startFrame,
      Math.round((i * 4010 * 30000) / 48000 / 1001),
    );
    assert.equal(segment.startFrame, project.shots[i].sourceStartFrame);
    assert.equal(segment.endFrame, project.captions[0].cues[i].endFrame);
    assert.equal(audio.read(segment.startSample, 1), -(i + 1) / 32768);
  }
  const brief = await prepareProgramDraft(times.directory, {
    story: { ...story, script: { ...script, segments } },
    instruction: "go",
    files: [times.file],
  });
  assert.equal(
    brief.request.input.story.segments.at(-1).endFrame,
    times.durationFrames,
  );
  assert.ok(!JSON.stringify(brief.request).includes("Private reference"));
  assert.match(brief.request.instructions, /frame\.captions\.cues/);
  assert.match(brief.request.instructions, /Never hardcode subtitle text/);
  assert.match(brief.request.instructions, /6% inside each edge/);
  assert.match(brief.request.instructions, /never by the proof frame number/);
  assert.match(brief.request.instructions, /createCueMap/);
  const clock = brief.request.input.sdk.modules.find((m) => m.name === "clock");
  assert.match(clock.declaration, /createCueMap/);
  assert.equal(clock.cueMapSchema.minItems, 2);
  assert.equal(clock.cueMapSchema.items.maximum, Number.MAX_SAFE_INTEGER);
  const limited = await prepareProgramDraft(times.directory, {
    story: { ...story, script: { ...script, segments } },
    instruction: "go",
    files: [times.file],
    modules: ["color"],
  });
  assert.doesNotMatch(limited.request.instructions, /createCueMap/);
  assert.match(limited.request.instructions, /cue\.frame/);
  assert.ok(!limited.request.input.sdk.modules.some((m) => m.cueMapSchema));
});

test("malformed recordings, resource limits, cancellation and conflicts leave no partial project", async (t) => {
  const root = await workspace(t);
  const project = join(root, "new");
  let calls = 0;
  const provider = {
    ...speech,
    async speak() {
      calls++;
      return wave(12345);
    },
  };
  for (const options of [
    { fps: { numerator: 0, denominator: 1 } },
    { width: 321 },
    { height: 0 },
    { template: "missing" },
  ])
    await assert.rejects(narrateStory(story, project, provider, options), {
      code: "NARRATION_INVALID",
    });
  for (const update of [{ source: " " }, { license: " " }, { clips: 1 }])
    await assert.rejects(
      narrateStory(story, project, { ...provider, ...update }),
      { code: "NARRATION_INVALID" },
    );
  assert.equal(calls, 0);
  for (const bytes of [
    wave(1500, 0),
    wave(6),
    wave(1500).subarray(1),
    new Uint8Array(),
  ])
    await assert.rejects(
      narrateStory(story, project, {
        ...speech,
        async speak() {
          return bytes;
        },
      }),
      { code: "NARRATION_INVALID" },
    );
  const abort = new AbortController();
  await assert.rejects(
    narrateStory(
      story,
      project,
      {
        ...speech,
        async speak() {
          abort.abort();
          return wave(4000);
        },
      },
      {},
      abort.signal,
    ),
    { code: "CREATIVE_CANCELLED" },
  );
  assert.deepEqual(await readdir(root), []);
  await writeFile(project, "unrelated");
  await assert.rejects(narrateStory(story, project, provider), {
    code: "OUTPUT_EXISTS",
  });
  assert.equal(await readFile(project, "utf8"), "unrelated");
  assert.equal(calls, 0);
});

test("explicit Responses transport splits editorial work and artwork, with no execution or ambient disclosure", async (t) => {
  const root = await workspace(t);
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "secret-local-key";
  t.after(() => {
    if (before === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = before;
  });
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    bodies.push(body);
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.ok(!options.body.includes("secret-local-key"));
    const input = JSON.parse(body.input);
    const response =
      bodies.length === 1
        ? script
        : {
            files: [
              {
                path: input.files[0].path,
                text: input.files[0].text.replace("#121114", "#001122"),
              },
            ],
          };
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(response) }],
        },
      ],
    });
  });
  const usage = [];
  const collect = (entry) => usage.push(entry);
  const providers = {
    writer: createOpenAIStoryProvider("author", collect),
    production: {
      speech,
      artist: createOpenAIProgramProvider("artist", collect),
    },
  };
  const result = await directStory(request, join(root, "job"), providers, {
    template: "page",
  });
  assert.equal(result.status, "needs-review");
  assert.deepEqual(result.draft.changed, ["scenes/main.html"]);
  assert.deepEqual(
    usage.map((x) => [x.step, x.status, x.inputTokens]),
    [
      ["story", "parsed", null],
      ["program", "parsed", null],
    ],
  );
  assert.equal(bodies.length, 2);
  assert.deepEqual(JSON.parse(bodies[0].input), prepareStory(request).request);
  assert.equal(JSON.parse(bodies[1].input).story.segments[1].startFrame, 4);
  assert.equal(JSON.parse(bodies[1].input).story.segments[1].endFrame, 10);
  for (const word of [
    "Private reference",
    "The loom has",
    root,
    ".wav",
    "Synthetic test signal",
  ])
    assert.ok(!bodies[1].input.includes(word));
  assert.deepEqual(await readStory(result.story), parseStory(story));
  await assert.rejects(directStory(request, result.directory, providers), {
    code: "OUTPUT_EXISTS",
  });
  assert.equal(bodies.length, 2);
  const mismatch = structuredClone(story);
  mismatch.script.segments[0].narration = "A set of 12 pedals.";
  await assert.rejects(
    prepareProgramDraft(result.timed.directory, {
      files: [result.timed.file],
      instruction: "art",
      story: mismatch,
    }),
    { code: "STORY_MISMATCH" },
  );
});

test("a separate program model can repair once without replaying editorial work, references or speech", async (t) => {
  const root = await workspace(t);
  const before = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "local-transport-only";
  t.after(() => {
    if (before === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = before;
  });
  const calls = [],
    usage = [],
    spoken = [];
  let finalText;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const {
      model,
      text: { format },
      input: raw,
    } = JSON.parse(options.body);
    const input = JSON.parse(raw);
    calls.push([model, format.name]);
    let response = script;
    if (calls.length === 2) {
      assert.equal(input.story.segments[1].endFrame, 10);
      const [{ path, text }] = input.files;
      finalText = text.replace("#121114", "#141c24");
      response = {
        files: [{ path, text: "const hue:number='bad';\n" + finalText }],
      };
    }
    if (calls.length === 3) {
      assert.equal(input.story, undefined);
      assert.equal(input.review, undefined);
      const [{ path, text }] = input.files;
      assert.equal(text, "const hue:number='bad';\n" + finalText);
      assert.deepEqual(input.repair.issues, [
        { path, line: 1, column: 7, code: 2322 },
      ]);
      response = { files: [{ path, text: finalText }] };
    }
    return Response.json({
      status: "completed",
      usage: { total_tokens: 100 * calls.length },
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(response) }],
        },
      ],
    });
  });
  const collect = (entry) => usage.push(entry);
  const providers = {
    writer: createOpenAIStoryProvider("writer", collect),
    production: {
      speech: {
        ...speech,
        async speak(input) {
          spoken.push(input.id);
          return speech.speak(input);
        },
      },
      artist: createOpenAIProgramProvider("artist", collect),
      repairOnce: true,
    },
  };
  await assert.rejects(
    directStory(request, join(root, "page"), providers, { template: "page" }),
    { code: "PROGRAM_BRIEF" },
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(await readdir(root), []);
  const result = await directStory(request, join(root, "job"), providers);
  assert.deepEqual(calls, [
    ["writer", "zimotion_story_v1"],
    ["artist", "zimotion_program_files_v1"],
    ["artist", "zimotion_program_repair_v1"],
  ]);
  assert.deepEqual(
    usage.map(({ step, totalTokens }) => [step, totalTokens]),
    [
      ["story", 100],
      ["program", 200],
      ["repair", 300],
    ],
  );
  assert.deepEqual(spoken, ["lift", "weave"]);
  assert.equal(result.status, "needs-review");
  assert.equal(result.draft.repair.issues.length, 1);
  assert.equal(
    (await readProgramSource(result.draft.directory, result.timed.file)).text,
    finalText,
  );
});

test("direct rejects production-only options before contacting a writer or creating an output", async (t) => {
  const root = await workspace(t);
  const input = join(root, "article.txt");
  await writeFile(input, request.source);
  for (const flags of [
    ["--program-model", "artist"],
    ["--repair-once"],
    ["--speech", "windows", "--program-model", " "],
  ]) {
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        [
          "scripts/zimotion.mjs",
          "direct",
          input,
          join(root, "output"),
          "--instruction",
          request.instruction,
          "--model",
          "writer",
          "--usage",
          ...flags,
        ],
        { windowsHide: true, env: { ...process.env, OPENAI_API_KEY: "" } },
      ),
      (error) => {
        const report = JSON.parse(error.stderr);
        assert.match(report.message, /--speech windows|--program-model/u);
        assert.deepEqual(report.usage, []);
        return true;
      },
    );
  }
  assert.deepEqual(await readdir(root), ["article.txt"]);
});

test("a failed artist can be retried from the saved script and measured project", async (t) => {
  const root = await workspace(t),
    first = join(root, "script");
  const writer = {
    async generateScript() {
      return script;
    },
  };
  const initial = await directStory(request, first, { writer });
  assert.equal(initial.status, "script");
  const run = join(root, "run");
  await assert.rejects(
    directStory(request, run, {
      writer,
      production: {
        speech,
        artist: {
          async generateFiles() {
            return { files: [{ path: "zimotion.json", text: "{}" }] };
          },
        },
      },
    }),
    { code: "PROGRAM_SCOPE" },
  );
  assert.deepEqual((await readdir(run)).sort(), ["story.json", "timed.zim"]);
  await assert.rejects(
    directStory(request, join(root, "failure"), {
      writer: {
        async generateScript() {
          return {};
        },
      },
    }),
    { code: "STORY_INVALID" },
  );
  assert.deepEqual((await readdir(root)).sort(), ["run", "script"]);
});

test("CLI and real MCP carry one story, constrain all paths and reproduce a recorded program", async (t) => {
  const root = await workspace(t);
  const client = await connect(root);
  const call = async (...args) =>
    JSON.parse(
      (
        await promisify(execFile)(
          process.execPath,
          ["scripts/zimotion.mjs", ...args],
          { windowsHide: true },
        )
      ).stdout,
    );
  try {
    const input = join(root, "article.txt");
    await writeFile(input, "\ufeff" + request.source);
    const prepared = await call(
      "story",
      input,
      "--instruction",
      request.instruction,
      "--keep",
      request.keep[0],
    );
    const mcp = await client.run("story", {
      input: "article.txt",
      instruction: request.instruction,
      keep: request.keep,
    });
    assert.deepEqual(prepared, mcp);
    await writeFile(join(root, "script.json"), JSON.stringify(story));
    const clips = ["left.wav", "right.wav"];
    for (const [index, path] of clips.entries())
      await writeFile(join(root, path), await speech.speak({ index }));
    const config = {
      story,
      speech: "clips",
      clips,
      source: speech.source,
      license: speech.license,
      destination: "external",
      template: "page",
      fps: "30000/1001",
    };
    const timeline = await client.run("narrate", config);
    const local = await call(
      "narrate",
      join(root, "script.json"),
      join(root, "cli"),
      "--speech",
      "clips",
      "--clip",
      join(root, clips[0]),
      "--clip",
      join(root, clips[1]),
      "--license",
      speech.license,
      "--source",
      speech.source,
      "--template",
      "page",
      "--fps",
      "30000/1001",
    );
    assert.deepEqual(timeline.timing, local.timing);
    assert.equal(timeline.voice.sha256, local.voice.sha256);
    const remote = await client.run("context", {
      project: "external",
      story,
      instruction: "Create",
      files: [timeline.file],
      modules: ["canvas"],
    });
    assert.equal(
      remote.baseSha256,
      (await readProgramSource(local.directory)).baseSha256,
    );
    assert.equal(remote.request.input.story.segments[0].id, "lift");
    assert.ok(!JSON.stringify(remote).includes(request.source));
    for (const patch of [
      { story: "../other.json" },
      { clips: ["../a.wav", "right.wav"] },
      { destination: "../outside" },
    ]) {
      const error = await client.call("narrate", { ...config, ...patch });
      assert.equal(error.structuredContent.code, "WORKSPACE_PATH");
    }
    const recording = createRecordingProvider(
      clips.map((file) => join(root, file)),
      speech.source,
      speech.license,
    );
    assert.deepEqual(
      await recording.speak({ index: 1 }),
      await speech.speak({ index: 1 }),
    );
  } finally {
    await client.close();
  }
});
