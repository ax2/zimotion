import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  buildCreativeProject,
  createCreativePlan,
  createOpenAIPlanningProvider,
  openProject,
  parseCreativePlan,
  planToFile,
} from "../dist/packages/application/src/v1.js";
import fixture from "../examples/m2/afterlight-plan.json" with { type: "json" };

const fixturePath = fileURLToPath(
  new URL("../examples/m2/afterlight-plan.json", import.meta.url),
);
const cli = fileURLToPath(new URL("../scripts/zimotion.mjs", import.meta.url));
const run = promisify(execFile);

test("a two-shot storyboard compiles without a detail shot", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-two-shot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const plan = structuredClone(fixture);
  const [detail] = plan.outline.storyboard.splice(1, 1);
  plan.request.durationSeconds -= detail.durationSeconds;
  const { directory } = await buildCreativeProject(
    plan,
    join(root, "pair.zim"),
  );
  const { project } = openProject(directory);
  assert.deepEqual(
    project.shots.map(({ startFrame, endFrame }) => [startFrame, endFrame]),
    [
      [0, 90],
      [90, 210],
    ],
  );
});

test("a provider and an external creative plan build the same editable project", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-creative-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let calls = 0;
  const provider = {
    async generateOutline(request) {
      calls++;
      assert.deepEqual(request, fixture.request);
      return fixture.outline;
    },
  };
  const file = join(root, "planned.json");
  assert.equal((await planToFile(fixture.request, file, provider)).shots, 3);
  await assert.rejects(planToFile(fixture.request, file, provider), {
    code: "OUTPUT_EXISTS",
  });
  assert.equal(calls, 1);
  const plan = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(plan, fixture);
  const { directory, files } = await buildCreativeProject(
    plan,
    join(root, "built.zim"),
  );
  const { stdout } = await run(
    process.execPath,
    [cli, "build", fixturePath, "交付.zim"],
    { cwd: root, windowsHide: true },
  );
  const external = JSON.parse(stdout);
  const edit = await run(
    process.execPath,
    [
      cli,
      "edit",
      file,
      "closing.json",
      "--shot",
      "shot-3",
      "--title",
      "另一束光",
    ],
    { cwd: root, windowsHide: true },
  );
  const report = JSON.parse(edit.stdout);
  assert.equal(report.briefTitleChanged, true);
  const changed = parseCreativePlan(
    JSON.parse(await readFile(report.path, "utf8")),
  );
  assert.equal(changed.outline.brief.title, "另一束光");
  assert.equal(changed.outline.storyboard[2].title, "另一束光");
  const snapshot = openProject(external.directory);
  assert.equal(snapshot.project.durationFrames, 300);
  assert.deepEqual(
    snapshot.project.shots.map(({ startFrame, endFrame }) => [
      startFrame,
      endFrame,
    ]),
    [
      [0, 90],
      [90, 180],
      [180, 300],
    ],
  );
  for (const path of files)
    assert.deepEqual(
      await readFile(join(directory, path)),
      await readFile(join(external.directory, path)),
    );
  assert.doesNotMatch(
    await readFile(join(directory, "scenes/content.ts"), "utf8"),
    /素材|用户|观众|为原创/,
  );
  const scene = await readFile(join(directory, "scenes/content.ts"));
  await assert.rejects(buildCreativeProject(plan, directory), {
    code: "OUTPUT_EXISTS",
  });
  assert.deepEqual(await readFile(join(directory, "scenes/content.ts")), scene);
  const malformed = structuredClone(fixture);
  malformed.outline.storyboard[1].durationSeconds = 4;
  await assert.rejects(buildCreativeProject(malformed, join(root, "bad.zim")), {
    code: "CREATIVE_INPUT",
    location: "outline.storyboard",
  });
  assert.ok(!(await readdir(root)).includes("bad.zim"));
  await assert.rejects(
    createCreativePlan({ ...fixture.request, durationSeconds: 6.5 }, provider),
    { code: "CREATIVE_INPUT" },
  );
  assert.equal(calls, 1);
  const caption = structuredClone(fixture);
  caption.outline.storyboard[0].caption = "🪻".repeat(64);
  parseCreativePlan(caption);
  caption.outline.storyboard[0].caption += "🪻";
  assert.throws(() => parseCreativePlan(caption), { code: "CREATIVE_INPUT" });
  assert.throws(() => parseCreativePlan({ ...fixture, schemaVersion: 2 }), {
    code: "CREATIVE_INPUT",
  });
});

test("OpenAI Responses uses the outline schema, and incomplete, refused, invalid and cancelled requests publish no plan", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-provider-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const original = process.env.OPENAI_API_KEY;
  t.after(() => {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  });
  const file = join(root, "plan.json");
  const usage = [];
  const provider = createOpenAIPlanningProvider("fixture-model", (entry) =>
    usage.push(entry),
  );
  const envelope = (part, status = "completed") => ({
    status,
    output: [{ type: "reasoning" }, { type: "message", content: [part] }],
  });
  const output = (value) =>
    envelope({ type: "output_text", text: JSON.stringify(value) });
  let reply = output(fixture.outline);
  let httpStatus = 200;
  let shouldWait = false;
  let startWaiting;
  const waiting = new Promise((resolve) => {
    startWaiting = resolve;
  });
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer unit-test-credential");
    const request = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(request.input), fixture.request);
    assert.equal(request.model, "fixture-model");
    assert.equal(request.store, false);
    assert.equal(request.text.format.strict, true);
    assert.equal(request.text.format.schema.additionalProperties, false);
    assert.ok(!options.body.includes("unit-test-credential"));
    if (shouldWait)
      return new Promise((resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () => reject(options.signal.reason),
          { once: true },
        );
        startWaiting();
      });
    return Response.json(reply, { status: httpStatus });
  });
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(planToFile(fixture.request, file, provider), {
    code: "PROVIDER_CONFIG",
  });
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(usage, []);
  process.env.OPENAI_API_KEY = "unit-test-credential";
  for (const [body, code] of [
    [
      envelope({ type: "refusal", refusal: "private reply" }),
      "PROVIDER_REFUSAL",
    ],
    [
      envelope({ type: "output_text", text: "{}" }, "incomplete"),
      "PROVIDER_INCOMPLETE",
    ],
    [envelope({ type: "output_text", text: "not JSON" }), "PROVIDER_OUTPUT"],
    [
      output({
        ...fixture.outline,
        assetPlan: { ...fixture.outline.assetPlan, script: "unexpected" },
      }),
      "CREATIVE_INPUT",
    ],
  ]) {
    reply = body;
    await assert.rejects(planToFile(fixture.request, file, provider), { code });
  }
  httpStatus = 429;
  reply = { message: "private reply" };
  await assert.rejects(
    planToFile(fixture.request, file, provider),
    (error) =>
      error.code === "PROVIDER_HTTP" &&
      !error.message.includes("private reply"),
  );
  const aborter = new AbortController();
  shouldWait = true;
  const pending = planToFile(fixture.request, file, provider, aborter.signal);
  await waiting;
  aborter.abort();
  await assert.rejects(pending, { code: "CREATIVE_CANCELLED" });
  assert.deepEqual(await readdir(root), []);
  shouldWait = false;
  httpStatus = 200;
  reply = output(fixture.outline);
  await planToFile(fixture.request, file, provider);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), fixture);
  assert.deepEqual(
    usage.map((x) => x.status),
    [
      "refused",
      "incomplete",
      "invalid",
      "parsed",
      "http_error",
      "cancelled",
      "parsed",
    ],
  );
  assert.ok(
    usage.every(
      (x) => x.step === "plan" && x.totalTokens === null && x.elapsedMs >= 0,
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(usage),
    /private reply|unit-test-credential|fixture-model/,
  );
});
