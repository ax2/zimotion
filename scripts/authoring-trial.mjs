import { execFile } from "node:child_process";
import { createHash, randomInt, randomUUID } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { validateVideoPackets } from "../dist/packages/browser/src/encoder.js";
import { validateAudioReports } from "../dist/packages/browser/src/audio-report.js";
import { tally, dimensions } from "./authoring-ballot.mjs";

const run = promisify(execFile);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hashPattern = /^[a-f0-9]{64}$/u;
const name = (s) => typeof s === "string" && /^[a-z][a-z0-9_-]{0,47}$/u.test(s);
const text = (s, n) =>
  typeof s === "string" && s.trim() && s.length <= n && !s.includes("\0");
const positive = (x) => Number.isSafeInteger(x) && x > 0;
function check(valid, message) {
  if (!valid) throw new Error(message);
}
function keys(obj, allowed) {
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => allowed.includes(k)),
    "Unexpected field or object in trial",
  );
}
function validate(plan) {
  keys(plan, ["schemaVersion", "routes", "cases", "method"]);
  const { routes, cases } = plan;
  check(
    plan.schemaVersion === 1 && text(plan.method, 8192),
    "Expected trial v1 and a description of the methods",
  );
  check(
    Array.isArray(routes) &&
      routes.length >= 2 &&
      routes.length <= 4 &&
      routes.every(name) &&
      new Set(routes).size === routes.length,
    "Expected 2–4 different route IDs",
  );
  check(
    Array.isArray(cases) && cases.length > 0 && cases.length <= 200,
    "Expected 1–200 cases",
  );
  const seen = new Set();
  for (const item of cases) {
    keys(item, ["id", "source", "instruction", "entries"]);
    check(
      name(item.id) &&
        !seen.has(item.id) &&
        text(item.source, 65536) &&
        text(item.instruction, 4096),
      "Expected unique case IDs with source and instruction",
    );
    seen.add(item.id);
    check(
      Array.isArray(item.entries) && item.entries.length === routes.length,
      "Include an entry for every route in " + item.id,
    );
    item.entries.forEach((e, i) => {
      const allowed = ["status", "elapsedMs", "renderMs", "costUsd"];
      if (e?.status === "failed" || e?.status === "unsupported") {
        keys(e, [...allowed, "reason"]);
        check(text(e.reason, 1024), "Missing reason for " + item.id);
      } else if (e?.status === "reused") {
        keys(e, [...allowed, "from"]);
        const j = routes.indexOf(e.from);
        check(
          j >= 0 &&
            j < i &&
            ["complete", "adapted"].includes(item.entries[j].status),
          "Reuse must reference an earlier rendered route",
        );
      } else {
        keys(e, [...allowed, "report", "variant", "sha256"]);
        check(
          ["complete", "adapted"].includes(e.status) &&
            name(e.variant) &&
            text(e.report, 2048) &&
            e.report.endsWith("/production.json"),
          "Expected a named video output and a relative production.json path",
        );
        if (e.sha256 !== undefined)
          check(
            typeof e.sha256 === "string" && hashPattern.test(e.sha256),
            "Invalid video digest",
          );
      }
      for (const key of ["elapsedMs", "renderMs", "costUsd"]) {
        if (e[key] !== undefined)
          check(
            Number.isFinite(e[key]) && e[key] >= 0,
            "Invalid cost or timing",
          );
      }
    });
  }
}
async function localFile(root, rel, max) {
  const parts = rel.split("/");
  let path = root;
  for (const [i, part] of parts.entries()) {
    check(
      part &&
        !/[\\:\0]/u.test(part) &&
        part !== "." &&
        part !== ".." &&
        !/[. ]$/u.test(part),
      "Expected a local path relative to the manifest",
    );
    path = join(path, part);
    const s = await lstat(path);
    check(
      !s.isSymbolicLink() &&
        (i === parts.length - 1
          ? s.isFile() && s.size > 0 && s.size <= max
          : s.isDirectory()),
      "Unexpected link, size or file type in " + rel,
    );
  }
  check(
    (await realpath(path)) === path,
    "Use canonical local paths without links",
  );
  return path;
}
async function verify(file, job) {
  const { stream } = job.output;
  const match = /^([1-9]\d*)\/([1-9]\d*)$/u.exec(stream.avg_frame_rate);
  check(
    match &&
      positive(stream.width) &&
      positive(stream.height) &&
      positive(job.totalFrames) &&
      job.completed === job.totalFrames &&
      job.totalFrames === stream.nb_read_frames &&
      stream.codec_name === "h264",
    "Invalid video metadata",
  );
  const fps = { numerator: Number(match[1]), denominator: Number(match[2]) };
  check(positive(fps.numerator) && positive(fps.denominator), "Invalid FPS");
  const expected = {
    width: stream.width,
    height: stream.height,
    durationFrames: job.totalFrames,
    fps,
  };
  const ffmpeg = (...args) =>
    run(
      process.env.ZIMOTION_FFMPEG || "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-xerror",
        "-protocol_whitelist",
        "file,pipe",
        "-f",
        "mov",
        "-i",
        file,
        ...args,
      ],
      { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 180000 },
    );
  const { stdout: packets } = await ffmpeg(
    "-map",
    "0",
    "-c",
    "copy",
    "-f",
    "framecrc",
    "pipe:1",
  );
  const { audio } = stream;
  const video = validateVideoPackets(packets, expected, Boolean(audio));
  const decoded = await ffmpeg(
    "-map",
    "0:v:0",
    "-f",
    "null",
    "-",
    ...(audio
      ? [
          "-map",
          "0:a:0",
          "-c:a",
          "pcm_s16le",
          "-f",
          "framehash",
          "-hash",
          "sha256",
          "pipe:1",
        ]
      : []),
  );
  if (!audio) return { video };
  check(
    audio.sampleRate === 48000 &&
      audio.channels === 2 &&
      positive(audio.samples) &&
      typeof audio.pcmSha256 === "string" &&
      hashPattern.test(audio.pcmSha256) &&
      Number.isSafeInteger(audio.clippedSamples) &&
      audio.clippedSamples >= 0,
    "Invalid audio metadata",
  );
  const verified = validateAudioReports(packets, decoded.stdout, audio.samples);
  for (const field of Object.keys(verified))
    check(
      verified[field] === audio[field],
      "Audio disagrees with production report",
    );
  return {
    video,
    audio: {
      samples: audio.samples,
      pcmSha256: audio.pcmSha256,
      clippedSamples: audio.clippedSamples,
      decodedReportSha256: sha(decoded.stdout),
    },
  };
}
async function readVideo(root, e, temp) {
  const file = await localFile(root, e.report, 8 * 1024 * 1024);
  const bytes = await readFile(file);
  const report = JSON.parse(bytes);
  check(
    report.schemaVersion === 1 && Array.isArray(report.outputs),
    "Expected production v1",
  );
  const streams = report.outputs.filter(
    (o) => o.id === e.variant && o.kind === "video",
  );
  const job = streams[0]?.job;
  check(
    streams.length === 1 &&
      job?.phase === "succeeded" &&
      job.output?.stream &&
      typeof job.id === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(job.id) &&
      positive(job.attempt),
    "Expected a completed video job",
  );
  check(
    job.output.stream.width === streams[0].width &&
      job.output.stream.height === streams[0].height,
    "Variant dimensions disagree",
  );
  // Derive the only permitted media path. Never open absolute filenames from reports.
  const suffix = [
    e.variant,
    "job-" + job.id,
    "attempt-" + job.attempt,
    "result",
    "render.mp4",
  ].join("/");
  check(
    typeof job.output.video === "string" &&
      job.output.video.replaceAll("\\", "/").endsWith("/" + suffix),
    "Unexpected job output path",
  );
  const media = await localFile(dirname(file), suffix, 512 * 1024 * 1024);
  await copyFile(media, temp);
  const sha256 = sha(await readFile(temp));
  if (e.sha256 !== undefined)
    check(e.sha256 === sha256, "Selected video has changed");
  return {
    sha256,
    reportSha256: sha(bytes),
    evidence: await verify(temp, job),
  };
}
function blindOrder(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
async function prepareCase(root, stage, viewer, plan, item, index) {
  const entries = [],
    files = new Map();
  let evidence;
  for (const [i, entry] of item.entries.entries()) {
    const row = { ...entry, route: plan.routes[i] };
    if (entry.status === "reused")
      row.sha256 = entries[plan.routes.indexOf(entry.from)].sha256;
    else if (entry.report) {
      const temp = join(stage, "candidate-" + i + ".mp4");
      const clip = await readVideo(root, entry, temp);
      evidence ??= clip.evidence;
      check(
        JSON.stringify(clip.evidence) === JSON.stringify(evidence),
        "All cuts need matching video timing, dimensions and audio",
      );
      row.sha256 = clip.sha256;
      row.reportSha256 = clip.reportSha256;
      if (files.has(clip.sha256)) await rm(temp);
      else files.set(clip.sha256, temp);
    }
    entries.push(row);
  }
  const cuts = [];
  for (const [i, [digest, original]] of blindOrder(files).entries()) {
    const label = "ABCD"[i],
      video = index + 1 + "-" + label + ".mp4";
    await rename(original, join(viewer, video));
    for (const entry of entries)
      if (entry.sha256 === digest) entry.label = label;
    cuts.push({ label, video });
  }
  return {
    record: { id: item.id, number: index + 1, evidence, entries },
    question: {
      number: index + 1,
      source: item.source,
      instruction: item.instruction,
      cuts,
      video: evidence?.video,
    },
  };
}
function summary(routes, records) {
  return routes.map((route, i) => {
    const rows = records.map((r) => r.entries[i]);
    const values = (k) =>
      rows.flatMap((e) => (e[k] === undefined ? [] : [e[k]]));
    const stats = (k) => {
      const samples = values(k);
      return {
        known: samples.length,
        total: samples.length ? samples.reduce((a, b) => a + b, 0) : null,
      };
    };
    const counts = Object.fromEntries(
      ["complete", "adapted", "failed", "unsupported", "reused"].map((s) => [
        s,
        rows.filter((e) => e.status === s).length,
      ]),
    );
    return {
      route,
      ...counts,
      elapsedMs: stats("elapsedMs"),
      renderMs: stats("renderMs"),
      costUsd: stats("costUsd"),
    };
  });
}
async function prepare(manifest, destination) {
  const path = await realpath(manifest);
  const root = dirname(path);
  const bytes = await readFile(path);
  check(bytes.length <= 16 * 1024 * 1024, "Trial exceeds 16 MiB");
  const plan = JSON.parse(bytes);
  validate(plan);
  await mkdir(destination, { recursive: true });
  const output = await realpath(destination);
  const stage = await mkdtemp(join(output, "trial-"));
  const viewer = join(stage, "view");
  try {
    await mkdir(viewer);
    const batch = randomUUID(),
      records = [],
      questions = [];
    for (const [index, item] of plan.cases.entries()) {
      try {
        const { record, question } = await prepareCase(
          root,
          stage,
          viewer,
          plan,
          item,
          index,
        );
        records.push(record);
        if (question.cuts.length) questions.push(question);
      } catch (error) {
        throw new Error(item.id + ": " + error.message, { cause: error });
      }
    }
    const publicData = { schemaVersion: 1, batch, questions, dimensions };
    const template = await readFile(
      new URL("./authoring-trial.html", import.meta.url),
      "utf8",
    );
    const json = JSON.stringify(publicData).replaceAll("<", "\\u003c");
    const page = template.replace("__ZIMOTION_DATA__", () => json);
    const results = summary(plan.routes, records);
    const cuts = questions.reduce((total, q) => total + q.cuts.length, 0);
    const audit = {
      schemaVersion: 1,
      batch,
      manifestSha256: sha(bytes),
      pageSha256: sha(page),
      method: plan.method,
      routes: plan.routes,
      records,
      results,
      cuts,
    };
    const key = join(stage, "audit.json"),
      index = join(viewer, "index.html");
    await writeFile(index, page, { flag: "wx" });
    await writeFile(key, JSON.stringify(audit, null, 2) + "\n", { flag: "wx" });
    return { index, key, cuts, cases: records.length, results };
  } catch (error) {
    if (dirname(stage) === output && basename(stage).startsWith("trial-"))
      await rm(stage, { recursive: true, force: true });
    throw error;
  }
}
async function command([action, file, ...paths]) {
  if (action === "prepare" && file && paths.length === 1)
    return prepare(file, resolve(paths[0]));
  if (action === "tally" && file) {
    const read = async (p) => JSON.parse(await readFile(p, "utf8"));
    return tally(await read(file), await Promise.all(paths.map(read)));
  }
  throw new Error(
    "Expected prepare <trial.json> <output-directory> or tally <audit.json> [ballot.json ...]",
  );
}
try {
  console.log(JSON.stringify(await command(process.argv.slice(2)), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
