import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  captionsAt,
  parseCaptionTracks,
  parseProject,
  createLayerTimeline,
  selectProgramOutput,
} from "../dist/packages/core/src/index.js";
import {
  exportCaptions,
  importCaptions,
  initProject,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import {
  captionReviewFrames,
  captionCoverage,
  captionProbes,
} from "../dist/packages/application/src/caption-review.js";
import {
  parseSubtitleText,
  serializeSubtitleText,
} from "../dist/packages/application/src/subtitle-text.js";
import base from "../packages/application/templates/program.zim/zimotion.json" with { type: "json" };
import { connect } from "./mcp-client.mjs";

const fps = { numerator: 30000, denominator: 1001 };
const wordList = [
  { startFrame: 3, text: "追光 " },
  { startFrame: 6, text: "follow" },
  { startFrame: 12, text: " 👩🏽‍💻" },
];
const cue = {
  startFrame: 3,
  endFrame: 14,
  text: "追光 follow 👩🏽‍💻",
  words: wordList,
};
const track = { id: "cn", language: "zh-Hans", mode: "overlay", cues: [cue] };
const second = {
  id: "en",
  language: "en",
  mode: "scene",
  cues: [{ startFrame: 5, endFrame: 15, text: "Look at the light." }],
};
const captionError = { code: "CAPTION_INVALID" };

test("caption probes isolate each active scene track, preserve word timing and leave the project intact", () => {
  const layered = parseProject({
    ...base,
    captions: [
      track,
      { ...track, id: "active", mode: "scene" },
      {
        ...second,
        cues: [
          { startFrame: 3, endFrame: 12, text: "x x\n次行" },
          { startFrame: 14, endFrame: 17, text: "later" },
        ],
      },
    ],
  });
  const before = JSON.stringify(layered);
  const probes = [...captionProbes(layered, [0, 3, 11, 12, 13, 17])];
  assert.deepEqual(
    probes.map((p) => [p.track, p.frames]),
    [
      ["active", [3, 11, 12, 13]],
      ["en", [3, 11]],
    ],
  );
  for (const p of probes) {
    const altered = parseProject(p.project);
    for (const original of layered.captions) {
      const copy = altered.captions.find((t) => t.id === original.id);
      if (p.track !== original.id) assert.deepEqual(copy, original);
      else {
        assert.notEqual(copy.cues[0].text, original.cues[0].text);
        assert.deepEqual(
          copy.cues[0].text.match(/\s/gu),
          original.cues[0].text.match(/\s/gu),
        );
        assert.deepEqual(
          copy.cues[0].words?.map((w) => w.startFrame),
          original.cues[0].words?.map((w) => w.startFrame),
        );
        assert.deepEqual(copy.cues[1], original.cues[1]);
      }
    }
  }
  assert.equal(JSON.stringify(layered), before);
  assert.deepEqual([...captionProbes(layered, [0, 17])], []);
  assert.deepEqual([...captionProbes({ schemaVersion: 1 }, [0])], []);
});

test("global caption cues and word times survive reused scenes, cuts and non-monotonic seeking", () => {
  const project = parseProject({
    ...base,
    fps,
    captions: [track, second],
    shots: [
      {
        id: "one",
        scene: "main",
        startFrame: 0,
        endFrame: 6,
        sourceStartFrame: 40,
      },
      {
        id: "two",
        scene: "main",
        startFrame: 6,
        endFrame: 180,
        sourceStartFrame: 1,
      },
    ],
  });
  const timeline = createLayerTimeline(
    selectProgramOutput(project, { variant: "portrait" }),
  );
  for (const n of [13, 4, 14, 2, 12, 11, 5, 6, 179, 0, 3, 15, 7, 12]) {
    const { layers, captions } = timeline.seek(n);
    assert.equal(layers[0].context.frame, n < 6 ? n + 40 : n - 5);
    assert.equal(layers[0].context.captions, captions);
    assert.deepEqual(captions, captionsAt([track, second], n));
    assert.equal(captions.globalFrame, n);
    assert.equal(
      captions.cues.length,
      Number(n >= 3 && n < 14) + Number(n >= 5 && n < 15),
    );
    assert.ok(Object.isFrozen(captions) && Object.isFrozen(captions.cues));
    if (n >= 3 && n < 14) {
      const active = captions.cues[0],
        word = active.word,
        index = n < 6 ? 0 : n < 12 ? 1 : 2;
      assert.ok(Object.isFrozen(active) && Object.isFrozen(word));
      assert.equal(active.track, "cn");
      assert.equal(active.frame, n - 3);
      assert.equal(active.durationFrames, 11);
      assert.equal(word.index, index);
      assert.equal(word.frame, n - wordList[index].startFrame);
      assert.equal(word.durationFrames, [3, 6, 2][index]);
      assert.equal(word.before + word.text + word.after, cue.text);
    }
  }
  assert.equal(createLayerTimeline(base).seek(1).captions, undefined);
  assert.throws(() => captionsAt([track], 0.5), RangeError);
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(project))), project);
});

test("caption validation rejects overlaps, broken text, unrepresentable word boundaries and ambiguous modes", () => {
  const cueTrack = (c) => ({ ...track, cues: [{ ...cue, ...c }] });
  for (const input of [
    null,
    [],
    [track, track],
    Array(17).fill(track),
    [{ ...track, id: "../x" }],
    [{ ...track, other: true }],
    [{ ...track, language: "invalid locale" }],
    [{ ...track, language: "" }],
    [{ ...track, mode: "auto" }],
    [{ ...track, cues: [] }],
    [{ ...track, cues: [cue, cue] }],
    [cueTrack({ endFrame: 181 })],
    [cueTrack({ endFrame: 3 })],
    [cueTrack({ startFrame: -1 })],
    [cueTrack({ words: [] })],
    [cueTrack({ words: [{ text: cue.text, startFrame: 3 }] })],
    [cueTrack({ words: wordList.slice(0, 2) })],
    [cueTrack({ text: "invalid" })],
    [cueTrack({ text: "\u0000" })],
    [
      cueTrack({
        words: [
          { text: "追光 ", startFrame: 3 },
          { text: "follow 👩🏽‍💻", startFrame: 3 },
        ],
      }),
    ],
    [
      cueTrack({
        text: "a\u0301b",
        words: [
          { text: "a", startFrame: 3 },
          { text: "\u0301b", startFrame: 4 },
        ],
      }),
    ],
    [
      cueTrack({
        words: [
          { text: "追光 ", startFrame: 3 },
          { text: "follow 👩🏽‍💻", startFrame: 14 },
        ],
      }),
    ],
    [
      cueTrack({
        words: [
          { text: "追光 ", startFrame: 4 },
          { text: "follow 👩🏽‍💻", startFrame: 10 },
        ],
      }),
    ],
    [cueTrack({ text: "\n\n" })],
    [cueTrack({ text: "a".repeat(4097) })],
  ]) {
    assert.throws(() => parseProject({ ...base, captions: input }));
  }
});

test("UTF-8 multiline and embedded word timestamps round trip at rational rates without cumulative errors", () => {
  const body =
    "\ufeffWEBVTT Demo\r\n\r\nNOTE internal label\r\n\r\nid-1\r\n00:00.100 --> 00:00.467\r\n追光 <00:00.200>follow<00:00.400> 👩🏽‍💻\r\n";
  assert.deepEqual(parseSubtitleText(body, "vtt", fps), [cue]);
  const plain =
    "WEBVTT\n\n00:00.000 --> 00:01.000\n&lt;script&gt; A &amp; B\nKeep &nbsp; spacing.";
  const letters = parseSubtitleText(plain, "vtt", fps);
  assert.equal(letters[0].text, "<script> A & B\nKeep \u00a0 spacing.");
  assert.deepEqual(
    parseSubtitleText(
      serializeSubtitleText({ ...track, cues: letters }, "vtt", fps),
      "vtt",
      fps,
    ),
    letters,
  );
  const roundHalf = "1\n00:00:00,050 --> 00:00:00,150\n灯光\nLight\n";
  assert.deepEqual(
    parseSubtitleText(roundHalf, "srt", { numerator: 10, denominator: 1 }),
    [{ startFrame: 1, endFrame: 2, text: "灯光\nLight" }],
  );
  for (const [numerator, denominator] of [
    [1, 1],
    [24000, 1001],
    [25, 1],
    [30000, 1001],
    [60000, 1001],
    [120, 1],
    [1000, 1],
  ]) {
    const rate = { numerator, denominator };
    const time = Number.MAX_SAFE_INTEGER - 100;
    const cues = [
      cue,
      { startFrame: 60480329, endFrame: 60480888, text: "72h+" },
      { startFrame: time, endFrame: time + 100, text: "last" },
    ];
    for (const format of ["vtt", "srt"]) {
      const written = serializeSubtitleText({ ...track, cues }, format, rate);
      const expected =
        format === "vtt" ? cues : cues.map(({ words, ...item }) => item);
      assert.deepEqual(parseSubtitleText(written, format, rate), expected);
    }
  }
  assert.throws(
    () =>
      serializeSubtitleText(track, "vtt", { numerator: 2000, denominator: 1 }),
    /cannot represent/,
  );
  for (const invalid of [
    "",
    "not a header\n\nx",
    "WEBVTT\n\nSTYLE\n::cue {color: red;}",
    "WEBVTT\n\n00:05.000 --> 00:02.000\nx",
    "WEBVTT\n\n00:00.001 --> 00:00.002\nx",
    "WEBVTT\n\n00:00.000 --> 00:00.100 position:50%\nx",
    ...["<i>html</i>", "&foo;", "x --> y"].map(
      (line) => "WEBVTT\n\n00:00.000 --> 00:00.100\n" + line,
    ),
  ])
    assert.throws(() => parseSubtitleText(invalid, "vtt", fps));
  for (const invalid of [
    "1\n00:00:60,000 --> 00:01:23,000\ntext",
    "1\n00:00:00,000 --> 00:00:00,300\n<b>tag</b>",
    roundHalf + "\n" + roundHalf,
  ])
    assert.throws(() => parseSubtitleText(invalid, "srt", fps));
});

test("caption coverage accounts for the sample budget, adjacent cuts and uninspected text", () => {
  const project = parseProject({ ...base, captions: [track, second] });
  const initial = [0, 90, 179];
  const frames = captionReviewFrames(initial, false, base, project);
  assert.deepEqual(frames, [0, 2, 3, 4, 5, 6, 12, 13, 14, 15, 90, 179]);
  const [a, b] = captionCoverage(project, frames);
  assert.deepEqual(a, {
    id: "cn",
    mode: "overlay",
    cues: 1,
    sampled: 1,
    words: 3,
    sampledWords: 3,
  });
  assert.equal(b.sampled, 1);
  assert.deepEqual(captionReviewFrames([99], true, project), [99]);
  const cues = Array.from({ length: 90 }, (_, i) => ({
    startFrame: i * 2,
    endFrame: i * 2 + 1,
    text: ".",
  }));
  const many = parseProject({ ...base, captions: [{ ...track, cues }] });
  const samples = captionReviewFrames(initial, false, many);
  assert.equal(samples.length, 19);
  const [report] = captionCoverage(many, samples);
  assert.equal(report.sampled, 18);
  assert.ok(report.firstUnsampled !== undefined && samples.includes(90));
  assert.equal(
    captionReviewFrames(
      Array.from({ length: 47 }, (_, i) => i),
      false,
      many,
    ).length,
    48,
  );
});

test("caption files enter a new editable v2 project; MCP and direct export agree and fail safely", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-captions-"));
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  const src = join(root, "base.zim"),
    dst = join(root, "captioned.zim"),
    again = join(root, "second.zim");
  await initProject(src, "page");
  const { baseSha256 } = await readProgramSource(src);
  const file = join(root, "配音.vtt");
  await writeFile(file, serializeSubtitleText(track, "vtt", base.fps));
  const args = {
    project: src,
    input: "配音.vtt",
    destination: dst,
    id: track.id,
    language: track.language,
    baseSha256,
  };
  const result = await client.run("caption_import", args);
  assert.equal(result.track.timedCues, 1);
  assert.equal(result.track.mode, "overlay");
  assert.equal(result.baseSha256, baseSha256);
  assert.deepEqual((await readProgramSource(dst)).project.captions, [track]);
  assert.equal((await readProgramSource(src)).project.captions, undefined);
  assert.equal(
    (
      await client.call("caption_import", {
        ...args,
        destination: again,
        input: "../private.vtt",
      })
    ).isError,
    true,
  );
  assert.equal(
    (
      await client.call("caption_export", {
        project: dst,
        output: "../public.vtt",
        id: track.id,
      })
    ).isError,
    true,
  );
  const returned = await client.run("caption_export", {
    project: dst,
    id: track.id,
    output: "returned.vtt",
  });
  assert.equal(returned.wordTimingsOmitted, 0);
  assert.deepEqual(await readFile(returned.path), await readFile(file));
  const output = join(root, "plain.srt");
  const plain = await exportCaptions(dst, output, { id: track.id });
  assert.equal(plain.wordTimingsOmitted, 1);
  await importCaptions(dst, output, again, { id: "alternate", mode: "scene" });
  const checked = await client.run("check", { project: again });
  assert.equal(checked.captions[1].mode, "scene");
  assert.equal(checked.captions[1].timedCues, 0);
  assert.equal(
    (await client.run("inspect", { project: again, frame: 6 })).captions.cues[0]
      .word.index,
    1,
  );
  await assert.rejects(exportCaptions(dst, output, { id: track.id }), {
    code: "EEXIST",
  });
  const before = await readdir(root);
  const next = join(root, "should-not-exist.zim");
  await assert.rejects(
    importCaptions(dst, file, next, { id: "cn" }),
    captionError,
  );
  await assert.rejects(
    importCaptions(src, file, next, {
      id: "xx",
      baseSha256: returned.baseSha256,
    }),
    { code: "SOURCE_STALE" },
  );
  await assert.rejects(
    exportCaptions(dst, join(root, "bad.vtt"), { id: "missing" }),
    captionError,
  );
  await assert.rejects(
    exportCaptions(dst, join(dst, "x.vtt"), { id: "cn" }),
    /outside/,
  );
  await assert.rejects(
    exportCaptions(dst, join(root, "bad.html"), { id: "cn" }),
    captionError,
  );
  for (const bytes of [
    Buffer.from([0xff, 0xfe, 1]),
    Buffer.from("WEBVTT\n\n00:00.001 --> 00:50.000\ntext"),
  ]) {
    await writeFile(file, bytes);
    await assert.rejects(
      importCaptions(src, file, next, { id: "new" }),
      captionError,
    );
  }
  assert.deepEqual(await readdir(root), before);
});
