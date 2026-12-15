import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { request } from "node:http";
import { connect } from "./mcp-client.mjs";
import {
  parseInputControls,
  parseProject,
  selectProgramOutput,
} from "../dist/packages/core/src/index.js";
import {
  initProject,
  inspectInputs,
  startTuningSession,
  readProgramSource,
} from "../dist/packages/application/src/v1.js";
import base from "../packages/application/templates/program.zim/zimotion.json" with { type: "json" };

async function workspace(t) {
  const dir = await mkdtemp(join(tmpdir(), "zimotion-parameters-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const inputs = {
  heading: "🪶山",
  count: 3,
  amount: 0.1 + 0.2,
  shade: "#Ffa019",
  x: true,
  lens: 2,
  free: "unrestricted",
};
const controls = {
  heading: {
    type: "text",
    minLength: 1,
    maxLength: 2,
    group: "文本",
    label: "标题",
    hint: "两字以内",
  },
  count: { type: "number", min: 1, max: 9, step: 2 },
  amount: { type: "range", min: -0.3, max: 1, step: 0.1 },
  shade: { type: "color" },
  x: { type: "toggle" },
  lens: {
    type: "select",
    options: [
      { label: "A", value: 2 },
      { label: "B", value: 5 },
    ],
  },
};
test("project controls validate defaults and merged values with exact types and Unicode code points", () => {
  const project = parseProject({ ...base, inputs, controls });
  assert.deepEqual(project.controls, controls);
  for (const v of [
    project.controls,
    project.controls.heading,
    project.controls.lens.options,
    project.controls.lens.options[0],
  ])
    assert.ok(Object.isFrozen(v));
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(project))), project);
  const next = selectProgramOutput(project, {
    variant: "portrait",
    inputs: {
      heading: "🪶",
      x: false,
      count: 7,
      amount: -0.2,
      lens: 5,
      free: "",
      shade: "#FaB100",
    },
  });
  assert.equal(next.inputs.amount, -0.2);
  assert.equal(next.inputs.x, false);
  assert.deepEqual(next.controls, project.controls);
  assert.deepEqual(project.inputs, inputs);
  assert.equal(parseProject(base).controls, undefined);
  assert.deepEqual(
    parseInputControls(
      {
        free: {
          type: "select",
          options: [
            { label: "一", value: "unrestricted" },
            { label: "二", value: "" },
          ],
        },
      },
      inputs,
    ).free.options[1].value,
    "",
  );
  for (const invalid of [
    { heading: "超长🪶" },
    { heading: "" },
    { shade: "#ffa" },
    { shade: "#FFA01200" },
    { x: 1 },
    { lens: 3 },
    { lens: "2" },
    { count: 10 },
    { count: -1 },
    { count: 6 },
    { amount: 0.21 },
    { amount: 1.1 },
    { free: false },
    { typo: 0 },
  ]) {
    assert.throws(() => selectProgramOutput(project, { inputs: invalid }));
    if (!("typo" in invalid) && !("free" in invalid))
      assert.throws(() =>
        parseProject({ ...base, inputs: { ...inputs, ...invalid }, controls }),
      );
  }
});
test("bad control metadata, mismatched values, duplicate keys and ambiguous numeric steps are rejected", () => {
  for (const spec of [
    [],
    null,
    false,
    { typo: { type: "number" } },
    { count: null },
    { count: {} },
    { count: { type: "slider" } },
    { count: { type: "number", min: 0, max: 0 } },
    { x: { type: "toggle", min: 1 } },
    { x: { type: "color" } },
    { count: { type: "range", min: 1 } },
    { count: { type: "range", min: 1, max: 4, step: 2 } },
    { count: { type: "number", step: 0 } },
    { count: { type: "number", step: 1e-18 } },
    { count: { type: "number", min: NaN } },
    { amount: { type: "range", min: -1e308, max: 1e308 } },
    { heading: { type: "text", minLength: 3, maxLength: 2 } },
    { heading: { type: "text", maxLength: 4097 } },
    { x: { type: "text" } },
    { x: { type: "toggle", group: "  " } },
    { x: { type: "toggle", hint: "a".repeat(257) } },
    { shade: { type: "color", label: "🚋".repeat(65) } },
    ...[
      [],
      [{ label: "A", value: 2 }],
      [
        { label: "A", value: 2 },
        { label: "B", value: 2 },
      ],
      [
        { label: "A", value: 2 },
        { label: "B", value: "3" },
      ],
      Array.from({ length: 65 }, (_, i) => ({ label: "X", value: i })),
    ].map((options) => ({ lens: { type: "select", options } })),
  ])
    assert.throws(() => parseInputControls(spec, inputs));
  assert.throws(
    () => parseProject({ ...base, controls: { missing: { type: "toggle" } } }),
    /Unknown/,
  );
});
test(
  "CLI, MCP and SDK describe the same source, feasible inputs and requested overrides without a browser",
  { timeout: 120000 },
  async (t) => {
    const root = await workspace(t),
      project = join(root, "news.zim"),
      data = join(root, "data.json");
    const exec = promisify(execFile);
    const cli = async (...args) =>
      JSON.parse(
        (
          await exec(process.execPath, ["scripts/zimotion.mjs", ...args], {
            windowsHide: true,
          })
        ).stdout,
      );
    await cli("init", project, "--template", "program", "--controls");
    const before = await readFile(join(project, "zimotion.json"));
    const { baseSha256 } = await readProgramSource(project);
    const overrides = { energy: -1.25, accent: "#5432Ba", title: "实时参数" };
    await writeFile(data, JSON.stringify(overrides));
    const expected = await inspectInputs(project, {
      baseSha256,
      inputs: overrides,
    });
    assert.equal(expected.name, "news.zim");
    assert.equal(expected.inputs.energy, -1.25);
    assert.equal(expected.defaults.energy, 1);
    assert.equal(expected.controls.energy.type, "range");
    assert.equal(expected.outputs.length, 4);
    assert.deepEqual(
      await cli("inputs", project, "--data", data, "--base-sha256", baseSha256),
      expected,
    );
    const client = await connect(root);
    try {
      const list = await client.tools();
      assert.equal(
        list.find((s) => s.name === "zimotion_inputs").annotations.readOnlyHint,
        true,
      );
      assert.equal(
        list.some((s) => s.name === "zimotion_tune"),
        false,
      );
      for (const source of ["data.json", overrides])
        assert.deepEqual(
          await client.run("inputs", {
            project: "news.zim",
            data: source,
            baseSha256,
          }),
          expected,
        );
      for (const invalid of [
        { data: { energy: 1.01 } },
        { data: { title: "" } },
        { data: { accent: "red" } },
        { baseSha256: "0".repeat(64) },
        { data: "../outside.json" },
      ])
        assert.ok(
          (await client.call("inputs", { project: "news.zim", ...invalid }))
            .isError,
        );
      await client.run("init", {
        directory: "other.zim",
        template: "page",
        controls: true,
      });
      assert.deepEqual(
        (await client.run("inputs", { project: "other.zim" })).controls,
        expected.controls,
      );
    } finally {
      await client.close();
    }
    await assert.rejects(
      inspectInputs(project, { baseSha256: "f".repeat(64) }),
      { code: "SOURCE_STALE" },
    );
    await assert.rejects(inspectInputs(project, { inputs: { energy: 3.2 } }), {
      code: "PROGRAM_INPUT",
    });
    await assert.rejects(
      initProject(join(root, "bad.zim"), "mixed", { controls: true }),
      /controls/,
    );
    assert.deepEqual(before, await readFile(join(project, "zimotion.json")));
    await initProject(join(root, "legacy.zim"), "mixed");
    await assert.rejects(inspectInputs(join(root, "legacy.zim")), {
      code: "INPUTS_REQUIRED",
    });
  },
);
test(
  "local session pins one authored model, rejects malformed requests and closes on abort and idle",
  { timeout: 90000 },
  async (t) => {
    const root = await workspace(t),
      project = join(root, "paper.zim");
    await initProject(project, "page", { controls: true });
    const model = await inspectInputs(project);
    for (const invalid of [
      { variant: "unknown" },
      { frame: 180 },
      { frame: 1.1 },
      { inputs: { energy: 21 } },
      { idleMs: 0 },
      { idleMs: 2147483648 },
      { signal: AbortSignal.abort() },
    ])
      await assert.rejects(startTuningSession(project, invalid));
    const c = new AbortController();
    const session = await startTuningSession(project, {
      signal: c.signal,
      inputs: { energy: 0.4 },
      variant: "portrait",
      frame: 0,
    });
    const { url } = session,
      origin = new URL(url).origin;
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}\/$/u);
    try {
      const home = await fetch(url);
      assert.equal(home.status, 200);
      assert.match(
        home.headers.get("content-security-policy"),
        /frame-ancestors 'none'/,
      );
      assert.equal(home.headers.get("cache-control"), "no-store");
      assert.equal(home.headers.get("access-control-allow-origin"), null);
      assert.ok(!(await home.text()).includes("paper.zim"));
      const actual = await (await fetch(url + "model.json")).json();
      assert.deepEqual(actual, {
        ...model,
        inputs: { ...model.inputs, energy: 0.4 },
        variant: "portrait",
        frame: 0,
      });
      for (const other of [
        origin + "/",
        url + "?x=1",
        url + "scenes/main.html",
        url + "frame",
        url + "zimotion.json",
        url + "../model.json",
      ])
        assert.equal((await fetch(other)).status, 404);
      assert.equal(
        await new Promise((resolve, reject) =>
          request(url, { headers: { host: "foreign.invalid" } }, (r) => {
            r.resume();
            resolve(r.statusCode);
          })
            .on("error", reject)
            .end(),
        ),
        404,
      );
      const post = (body, headers = {}) =>
        fetch(url + "frame", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: origin,
            ...headers,
          },
          body: typeof body === "string" ? body : JSON.stringify(body),
        });
      const valid = { schemaVersion: 1, variant: "wide", inputs: {}, frame: 0 };
      assert.equal(
        (await post(valid, { Origin: "https://foreign.invalid" })).status,
        403,
      );
      assert.equal(
        (await post(valid, { "Content-Type": "text/plain" })).status,
        403,
      );
      assert.equal((await post("")).status, 413);
      for (const body of [
        "{",
        null,
        ...[
          { schemaVersion: 2 },
          { variant: undefined },
          { variant: "" },
          { frame: -1 },
          { frame: 180 },
          { inputs: [] },
          { inputs: { secret: "yes" } },
          { inputs: { energy: 1.22 } },
          { inputs: { accent: "#fff" } },
          { path: "source" },
          { script: "*" },
        ].map((item) => ({ ...valid, ...item })),
      ])
        assert.equal((await post(body)).status, 400);
      c.abort();
      await Promise.all([session.closed, session.close(), session.close()]);
      await assert.rejects(fetch(url, { signal: AbortSignal.timeout(4000) }));
    } finally {
      await session.close();
    }
    const idle = await startTuningSession(project, { idleMs: 25 });
    await idle.closed;
  },
);
