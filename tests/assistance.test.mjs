import test from "node:test";
import { executeAuthoring } from "../scripts/authoring.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "./mcp-client.mjs";
import {
  createOpenAIProgramProvider,
  draftProgram,
  getSceneSdk,
  initProject,
  prepareProgramDraft,
  readProgramSource,
  reviseProgram,
} from "../dist/packages/application/src/v1.js";

const exec = promisify(execFile);
const cli = async (...args) =>
  JSON.parse(
    (
      await exec(process.execPath, ["scripts/zimotion.mjs", ...args], {
        windowsHide: true,
      })
    ).stdout,
  );
const hash = (text) => createHash("sha256").update(text).digest("hex");
const brief = {
  files: ["scenes/main.html"],
  instruction: "保留文字，改变背景明度",
  modules: ["canvas", "stage"],
};
async function project(t, kind = "page") {
  const root = await mkdtemp(join(tmpdir(), "zimotion-assist-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, "source.zim"),
    dest = join(root, "review.zim");
  await initProject(base, kind);
  return { root, base, dest };
}

test("SDK discovery uses the running version's public declarations, including transitive return types", async () => {
  const catalog = getSceneSdk().modules;
  assert.ok(
    catalog.every(
      (m) =>
        !m.declaration && m.importPath === "/@zimotion/v1/" + m.name + ".js",
    ),
  );
  assert.ok(
    !catalog.some((m) => m.name === "stage-shaders" || m.name === "validation"),
  );
  for (const names of [
    [],
    ["unknown"],
    ["math3", "math3"],
    ["toString"],
    ["validation"],
    ["stage-shaders"],
    ["stage-depth"],
    ["svg-path"],
    ["../files"],
    ["__proto__"],
  ])
    assert.throws(() => getSceneSdk(names), /module/);
  assert.ok(catalog.every((m) => !m.materialSchema));
  const light = getSceneSdk(["light"]).modules.find((m) => m.name === "light");
  assert.deepEqual(
    light.lightOptionsSchema,
    JSON.parse(
      await readFile("packages/core/src/light-options-v1.schema.json", "utf8"),
    ),
  );
  assert.equal(
    light.lightOptionsSchema.properties.streaks.properties.axes.maxItems,
    4,
  );
  assert.match(light.declaration, /streaks\?: StreakOptions/);
  assert.ok(catalog.every((m) => !m.lightOptionsSchema));
  assert.ok(catalog.every((m) => !m.textPlacementSchema));
  const subset = getSceneSdk(["canvas", "stage"]).modules;
  const layout = subset.find((m) => m.name === "layout");
  assert.match(layout.declaration, /chooseTextPlacement/);
  assert.deepEqual(
    layout.textPlacementSchema,
    JSON.parse(
      await readFile("packages/core/src/text-placement-v1.schema.json", "utf8"),
    ),
  );
  assert.equal(layout.textPlacementSchema.properties.minContrast.default, 4.5);
  assert.equal(layout.textPlacementSchema.properties.boxes.maxItems, 32);
  assert.equal(layout.textPlacementSchema.properties.colors.maxItems, 8);
  const opaque = new RegExp(
    layout.textPlacementSchema.properties.colors.items.pattern,
  );
  assert.ok(opaque.test("#acFf") && opaque.test("#0011eeFF"));
  assert.ok(!opaque.test("#ffeeff55") && !opaque.test("#1234"));
  const schemas = subset.filter((m) => m.materialSchema);
  assert.deepEqual(
    schemas.map((m) => m.name),
    ["stage"],
  );
  const schema = JSON.parse(
    await readFile("packages/core/src/material-v1.schema.json", "utf8"),
  );
  assert.deepEqual(schemas[0].materialSchema, schema);
  assert.deepEqual(
    schemas[0].surfaceInlaySchema,
    JSON.parse(
      await readFile("packages/core/src/surface-inlay-v1.schema.json", "utf8"),
    ),
  );
  assert.match(schemas[0].declaration, /function createSurfaceMask\(/);
  assert.match(schemas[0].declaration, /inlay\?: SurfaceInlay/);
  const dynamics = subset.find((m) => m.name === "dynamics");
  assert.match(dynamics.declaration, /function createNoiseField\(/);
  assert.deepEqual(
    dynamics.noiseFieldSchema,
    JSON.parse(
      await readFile("packages/core/src/noise-field-v1.schema.json", "utf8"),
    ),
  );
  assert.deepEqual(
    schemas[0].stageOptionsSchema,
    JSON.parse(
      await readFile("packages/core/src/stage-options-v1.schema.json", "utf8"),
    ),
  );
  assert.deepEqual(
    schemas[0].stageOptionsSchema.properties.supersample.enum,
    [1, 2, 3, 4],
  );
  assert.ok(schemas[0].declaration.includes("supersample?:"));
  assert.match(schemas[0].declaration, /function fitStageCamera\(/);
  assert.deepEqual(
    schemas[0].stageFramingSchema,
    JSON.parse(
      await readFile("packages/core/src/stage-framing-v1.schema.json", "utf8"),
    ),
  );
  assert.deepEqual(schemas[0].stageOptionsSchema.properties.depthRange.enum, [
    "camera",
    "scene",
  ]);
  assert.deepEqual(
    schemas[0].environmentBandsSchema,
    JSON.parse(
      await readFile(
        "packages/core/src/environment-bands-v1.schema.json",
        "utf8",
      ),
    ),
  );
  assert.equal(schemas[0].environmentBandsSchema.maxItems, 8);
  assert.equal(
    schemas[0].environmentBandsSchema.items.properties.color.pattern,
    schema.$defs.opaque.pattern,
  );
  assert.match(
    schemas[0].declaration,
    /environmentBands\?: readonly EnvironmentBand\[\]/,
  );
  assert.ok(
    getSceneSdk(["canvas"]).modules.every(
      (m) =>
        !m.stageOptionsSchema &&
        !m.materialSchema &&
        !m.surfaceInlaySchema &&
        !m.lightOptionsSchema &&
        !m.noiseFieldSchema &&
        !m.stageFramingSchema &&
        !m.environmentBandsSchema,
    ),
  );
  for (const key of Object.keys(schema.properties))
    assert.ok(schemas[0].declaration.includes(key + "?:"));
  const valid = new RegExp(schema.$defs.opaque.pattern);
  for (const hex of ["#000", "#f00F", "#1122ee", "#1234DDff"])
    assert.ok(valid.test(hex));
  for (const hex of ["red", "#123a", "#123400ef", "#fff "])
    assert.ok(!valid.test(hex));
  assert.equal(schema.properties.clearcoatRoughness.default, 0.18);
  assert.equal(schema.properties.anisotropy.default, 0);
  assert.deepEqual(
    subset
      .filter((m) => m.declaration)
      .map((m) => m.name)
      .sort(),
    [
      "canvas",
      "clock",
      "dynamics",
      "geometry",
      "layout",
      "math3",
      "paths",
      "scene",
      "stage",
    ],
  );
  const all = getSceneSdk(catalog.map((m) => m.name));
  for (const entry of all.modules) {
    assert.equal(
      entry.declaration,
      (
        await readFile("dist/packages/core/src/" + entry.name + ".d.ts", "utf8")
      ).replaceAll("\r\n", "\n"),
    );
    assert.ok(!entry.declaration.includes(process.cwd()));
  }
  assert.deepEqual(
    await cli("sdk", "--module", "stage", "--module", "canvas"),
    { schemaVersion: 1, modules: subset },
  );
});

test("offline CLI, stdio MCP and SDK expose identical scoped context without paid tools, unselected content or ambient paths", async (t) => {
  const { root, base } = await project(t);
  const secret = "unselected-manifest-value";
  const manifest = JSON.parse(await readFile(join(base, "zimotion.json")));
  manifest.inputs.title = secret;
  await writeFile(join(base, "zimotion.json"), JSON.stringify(manifest));
  await writeFile(join(base, "LICENSE"), "unselected-license");
  await writeFile(join(base, "scenes", "unused.html"), "unused private draft");
  const ctx = await prepareProgramDraft(base, brief);
  assert.match(ctx.request.instructions, /createSurfaceMask/);
  assert.match(ctx.request.instructions, /along mesh rows or columns/);
  assert.match(ctx.request.instructions, /createNoiseField/);
  const optical = await prepareProgramDraft(base, {
    ...brief,
    modules: ["light"],
  });
  assert.match(optical.request.instructions, /streaks/);
  assert.ok(
    optical.request.input.sdk.modules.some((m) => m.lightOptionsSchema),
  );
  const flat = await prepareProgramDraft(base, {
    ...brief,
    modules: ["canvas"],
  });
  assert.doesNotMatch(flat.request.instructions, /createSurfaceMask/);
  assert.doesNotMatch(flat.request.instructions, /along mesh rows or columns/);
  assert.doesNotMatch(flat.request.instructions, /createNoiseField/);
  assert.doesNotMatch(flat.request.instructions, /streaks/);
  assert.match(flat.request.instructions, /chooseTextPlacement/);
  const limited = await prepareProgramDraft(base, {
    ...brief,
    modules: ["color"],
  });
  assert.doesNotMatch(limited.request.instructions, /chooseTextPlacement/);
  assert.ok(
    !limited.request.input.sdk.modules.some((m) => m.textPlacementSchema),
  );
  const client = await connect(root);
  t.after(() => client.close());
  const tools = await client.tools();
  assert.equal(
    tools.some((x) => x.name === "zimotion_draft"),
    false,
  );
  for (const name of ["sdk", "context"])
    assert.ok(
      tools.find((t) => t.name === "zimotion_" + name).annotations.readOnlyHint,
    );
  assert.deepEqual(
    await client.run("sdk", { modules: ["canvas"] }),
    getSceneSdk(["canvas"]),
  );
  assert.deepEqual(
    await client.run("context", { project: "source.zim", ...brief }),
    ctx,
  );
  const args = [
    "--instruction",
    brief.instruction,
    "--file",
    brief.files[0],
    "--module",
    "canvas",
    "--module",
    "stage",
    "--base-sha256",
    ctx.baseSha256,
  ];
  assert.deepEqual(await cli("context", base, ...args), ctx);
  for (const extra of [[], ["--model", "simulated"]]) {
    const output = join(root, "unpublished.zim");
    await assert.rejects(
      exec(
        process.execPath,
        ["scripts/zimotion.mjs", "draft", base, output, ...args, ...extra],
        {
          windowsHide: true,
          env: { ...process.env, OPENAI_API_KEY: "" },
        },
      ),
      (e) =>
        JSON.parse(e.stderr).code ===
        (extra.length ? "PROVIDER_CONFIG" : "CLI_USAGE"),
    );
  }
  const outgoing = JSON.stringify(ctx.request);
  for (const token of [
    secret,
    ctx.baseSha256,
    "unused private draft",
    "unselected-license",
    root.replaceAll("\\", "\\\\"),
  ])
    assert.ok(!outgoing.includes(token));
  assert.deepEqual(ctx.request.input.files, [
    {
      path: brief.files[0],
      text: await readFile(join(base, brief.files[0]), "utf8"),
    },
  ]);
  assert.deepEqual(
    ctx.request.responseSchema.properties.files.items.properties.path.enum,
    brief.files,
  );
  const full = await prepareProgramDraft(base, {
    ...brief,
    files: [...brief.files, "zimotion.json"],
  });
  assert.ok(JSON.stringify(full.request).includes(secret));
  assert.deepEqual(
    ctx.request.input.sdk.modules.find((m) => m.name === "stage")
      .materialSchema,
    getSceneSdk(["stage"]).modules.find((m) => m.name === "stage")
      .materialSchema,
  );
  assert.equal(ctx.request.input.projectSchema, undefined);
  assert.equal(ctx.request.input.motionSchema, undefined);
  assert.deepEqual(
    full.request.input.motionSchema,
    JSON.parse(await readFile("packages/core/src/motion-v1.schema.json")),
  );
  assert.deepEqual(
    full.request.input.projectSchema,
    JSON.parse(await readFile("packages/core/src/project-v2.schema.json")),
  );
  assert.equal(
    (
      await client.call("context", {
        ...brief,
        project: "source.zim",
        model: "blocked",
      })
    ).isError,
    true,
  );
  for (const bad of [
    "scenes/unused.html",
    "../outside.ts",
    "LICENSE",
    "assets/manifest.json",
    "scenes/Main.html",
  ]) {
    const result = await client.call("context", {
      ...brief,
      project: "source.zim",
      files: [bad],
    });
    assert.equal(result.isError, true, bad);
  }
  assert.equal(
    (await client.call("context", { ...brief, project: ".." }))
      .structuredContent.code,
    "WORKSPACE_PATH",
  );
});

test("selected scopes, stale requests, cancellation, reserved destinations and compile failures never publish a draft", async (t) => {
  const { base, dest, root } = await project(t);
  const original = await readProgramSource(base, brief.files[0]);
  const source = {
    path: original.file,
    text: original.text + "\n<!-- update -->",
  };
  let called = 0;
  const unexpected = {
    async generateFiles() {
      called++;
      throw Error("unexpected call");
    },
  };
  for (const invalid of [
    { files: [] },
    { repairOnce: true },
    { files: Array(9).fill(original.file) },
    { files: [original.file, original.file] },
    { instruction: " " },
    { instruction: "\0" },
    { instruction: "a".repeat(4097) },
    { baseSha256: "0".repeat(64) },
    { files: ["LICENSE"] },
    { modules: ["../directory"] },
  ])
    await assert.rejects(
      draftProgram(base, dest, { ...brief, ...invalid }, unexpected),
    );
  await assert.rejects(
    draftProgram(base, join(base, "inside"), brief, unexpected),
    /outside/,
  );
  await assert.rejects(draftProgram(base, root, brief, unexpected), {
    code: "OUTPUT_EXISTS",
  });
  await assert.rejects(
    draftProgram(base, dest, brief, unexpected, AbortSignal.abort()),
    { code: "CREATIVE_CANCELLED" },
  );
  assert.equal(called, 0);
  const answer = async (value) =>
    draftProgram(base, dest, brief, {
      async generateFiles(request) {
        request.input.files.push({ path: "zimotion.json", text: "" });
        return value;
      },
    });
  for (const [proposal, code] of [
    [null, "PROVIDER_OUTPUT"],
    [{ files: [source], baseSha256: original.baseSha256 }, "PROVIDER_OUTPUT"],
    [{ files: [] }, "SOURCE_INVALID"],
    [{ files: [source, source] }, "SOURCE_INVALID"],
    [{ files: [{ ...source, path: "../main.html" }] }, "SOURCE_INVALID"],
    [{ files: [{ ...source, path: "zimotion.json" }] }, "PROGRAM_SCOPE"],
    [{ files: [{ ...source, path: "scenes/new.ts" }] }, "PROGRAM_SCOPE"],
    [{ files: [{ ...source, text: original.text }] }, "SOURCE_INVALID"],
    [{ files: [{ ...source, text: "文".repeat(48000) }] }, "SOURCE_INVALID"],
  ])
    await assert.rejects(answer(proposal), { code });
  const afterResponse = new AbortController();
  await assert.rejects(
    draftProgram(
      base,
      dest,
      brief,
      {
        async generateFiles() {
          setImmediate(() => afterResponse.abort());
          return { files: [source] };
        },
      },
      afterResponse.signal,
    ),
    { code: "CREATIVE_CANCELLED" },
  );
  const late = new AbortController();
  await assert.rejects(
    draftProgram(
      base,
      dest,
      brief,
      {
        async generateFiles() {
          late.abort();
          return { files: [source] };
        },
      },
      late.signal,
    ),
    { code: "CREATIVE_CANCELLED" },
  );
  await assert.rejects(
    draftProgram(base, dest, brief, {
      async generateFiles() {
        await writeFile(join(base, "LICENSE"), "updated during request");
        return { files: [source] };
      },
    }),
    { code: "SOURCE_STALE" },
  );
  await writeFile(
    join(base, original.file),
    " ".repeat(96 * 1024) + original.text,
  );
  await assert.rejects(prepareProgramDraft(base, brief), /96 KiB/);
  assert.deepEqual(await readdir(root), ["source.zim"]);
  const ts = await project(t, "program");
  const selected = { ...brief, files: ["scenes/main.ts"] };
  const reply = (text) =>
    draftProgram(ts.base, ts.dest, selected, {
      async generateFiles() {
        return { files: [{ path: selected.files[0], text }] };
      },
    });
  await assert.rejects(reply("const text:number='bad';"), {
    code: "TYPESCRIPT_INVALID",
  });
  assert.deepEqual(await readdir(ts.root), ["source.zim"]);
  const before = await readProgramSource(ts.base, selected.files[0]);
  const after =
    'throw new Error("must not execute during drafting");\n' + before.text;
  const draft = await reply(after);
  assert.equal(draft.status, "needs-review");
  assert.deepEqual(draft.review, [
    {
      path: selected.files[0],
      fromLine: 1,
      beforeLines: 0,
      afterLines: 1,
      beforeSha256: hash(before.text),
      afterSha256: hash(after),
    },
  ]);
  assert.equal(
    (await readProgramSource(ts.dest, selected.files[0])).text,
    after,
  );
  assert.equal(
    (await readProgramSource(ts.base)).baseSha256,
    before.baseSha256,
  );
});

test("repair exposes only the failed authorized proposal and coordinates, retains the other edits and reports the final diff", async (t) => {
  const { base, dest, root } = await project(t, "program");
  const path = "scenes/main.ts";
  const secret = "unselected-literal-type";
  await writeFile(
    join(base, "scenes/palette.mts"),
    `export const ink = "${secret}" as const;`,
  );
  const original =
    'import {ink} from "./palette.mjs";\r\n' +
    (await readFile(join(base, path), "utf8"));
  await writeFile(join(base, path), original);
  const manifest = JSON.parse(
    await readFile(join(base, "zimotion.json"), "utf8"),
  );
  manifest.inputs.title = "unrelated-manifest-change";
  const other = { path: "zimotion.json", text: JSON.stringify(manifest) };
  const proposed = original.replace(
    "\r\n",
    '\r\nconst color:"blue" = ink;\r\n',
  );
  const corrected = proposed.replace('color:"blue"', "color:string");
  const issues = [{ path, line: 2, column: 7, code: 2322 }];
  const first = { files: [other, { path, text: proposed }] };
  const client = await connect(root);
  t.after(() => client.close());
  const { baseSha256 } = await readProgramSource(base);
  const failure = await client.call("revise", {
    project: "source.zim",
    destination: "bad.zim",
    changes: { schemaVersion: 1, baseSha256, ...first },
  });
  assert.equal(failure.isError, true);
  const local = JSON.parse(failure.content[0].text);
  assert.equal(local.code, "TYPESCRIPT_INVALID");
  assert.ok(local.message.includes(secret));
  assert.deepEqual(local.issues, issues);
  let calls = 0;
  const result = await draftProgram(
    base,
    dest,
    {
      ...brief,
      files: [path, other.path],
      baseSha256,
      repairOnce: true,
    },
    {
      async generateFiles(request) {
        calls++;
        const { input, responseSchema } = request;
        if (calls === 1) {
          assert.equal(input.repair, undefined);
          input.instruction = "replaced by adapter";
          responseSchema.properties.files.items.properties.path.enum.push(
            "scenes/palette.mts",
          );
          return first;
        }
        assert.equal(calls, 2);
        assert.deepEqual(input.files, [{ path, text: proposed }]);
        assert.equal(input.instruction, brief.instruction);
        assert.deepEqual(input.repair, { issues });
        assert.deepEqual(Object.keys(input).sort(), [
          "files",
          "instruction",
          "repair",
          "sdk",
        ]);
        assert.deepEqual(
          responseSchema.properties.files.items.properties.path.enum,
          [path],
        );
        for (const hidden of [
          secret,
          manifest.inputs.title,
          baseSha256,
          "__zimotion_project__",
          JSON.stringify(root).slice(1, -1),
        ])
          assert.ok(!JSON.stringify(request).includes(hidden));
        return { files: [{ path, text: corrected }] };
      },
    },
  );
  assert.equal(calls, 2);
  assert.deepEqual(result.repair, { issues });
  assert.equal(result.status, "needs-review");
  assert.deepEqual(result.changed, [other.path, path]);
  assert.equal(result.review[1].beforeSha256, hash(original));
  assert.equal(result.review[1].afterSha256, hash(corrected));
  assert.equal(await readFile(join(dest, path), "utf8"), corrected);
  assert.equal(await readFile(join(dest, other.path), "utf8"), other.text);
  assert.equal((await readProgramSource(base)).baseSha256, baseSha256);
  assert.deepEqual((await readdir(root)).sort(), ["review.zim", "source.zim"]);
});

test("only eligible compile errors get one repair, never a broader second request or a partial draft", async (t) => {
  const { root, base, dest } = await project(t, "program");
  const path = "scenes/main.ts",
    helper = "scenes/ink.mts";
  const original =
    'import {ink} from "./ink.mjs";\nconst color:string=ink;\n' +
    (await readFile(join(base, path), "utf8"));
  await writeFile(join(base, helper), 'export const ink = "amber";');
  await writeFile(join(base, path), original);
  const broken = "const x:number='bad';\n" + original;
  const candidate = (text, file = path) => ({ files: [{ path: file, text }] });
  const brokenDraft = candidate(broken);
  const check = async (first, code, second, repairOnce = true) => {
    let calls = 0;
    const controller = new AbortController();
    await assert.rejects(
      draftProgram(
        base,
        dest,
        { ...brief, files: [path, helper], repairOnce },
        {
          async generateFiles({ input }) {
            calls++;
            if (calls === 1) return first;
            assert.ok(input.repair);
            if (typeof second === "function") return second(controller);
            return second;
          },
        },
        controller.signal,
      ),
      { code },
    );
    assert.equal(calls, second === undefined ? 1 : 2);
    assert.deepEqual(await readdir(root), ["source.zim"]);
  };
  await check(brokenDraft, "TYPESCRIPT_INVALID", undefined, false);
  await check(candidate("{}", "zimotion.json"), "PROGRAM_SCOPE");
  await check({ files: [] }, "SOURCE_INVALID");
  await check(candidate("export const ink=0;", helper), "TYPESCRIPT_INVALID");
  await check(
    candidate("export const ink=0;\nconst y:number='bad';", helper),
    "TYPESCRIPT_INVALID",
  );
  await check(
    candidate(broken + "//" + "文".repeat(33000)),
    "TYPESCRIPT_INVALID",
  );
  await check(
    candidate(
      Array.from({ length: 13 }, (_, i) => `const item${i}:number='a';`).join(
        "\n",
      ) + original,
    ),
    "TYPESCRIPT_INVALID",
  );
  await check(brokenDraft, "TYPESCRIPT_INVALID", brokenDraft);
  await check(
    brokenDraft,
    "PROGRAM_SCOPE",
    candidate("export const ink='rose';", helper),
  );
  await check(brokenDraft, "CREATIVE_CANCELLED", (controller) => {
    controller.abort();
    return candidate(original);
  });
  await check(brokenDraft, "SOURCE_STALE", async () => {
    await writeFile(join(base, path), original + "\n// user change");
    return candidate(original);
  });
});

test("draft on the CLI defaults to one call and reports a failed opt-in repair separately", async (t) => {
  const { root, base, dest } = await project(t, "program");
  const path = "scenes/main.ts";
  const text = JSON.stringify({
    files: [{ path, text: "const x:number='bad';" }],
  });
  const replies = [
    {
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    },
    {
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "refusal", refusal: "private response" }],
        },
      ],
    },
  ];
  const preload =
    "const replies=" +
    JSON.stringify(replies) +
    ";globalThis.fetch=async()=>Response.json(replies.shift())";
  for (const flags of [[], ["--repair-once"]]) {
    await assert.rejects(
      exec(
        process.execPath,
        [
          "--import",
          "data:text/javascript;base64," +
            Buffer.from(preload).toString("base64"),
          "scripts/zimotion.mjs",
          "draft",
          base,
          dest,
          "--file",
          path,
          "--instruction",
          "draw a wave",
          "--model",
          "fixture-artist",
          "--usage",
          ...flags,
        ],
        {
          windowsHide: true,
          env: { ...process.env, OPENAI_API_KEY: "local-only" },
        },
      ),
      (error) => {
        const failure = JSON.parse(error.stderr);
        assert.doesNotMatch(
          error.stderr,
          /local-only|private response|fixture-artist/u,
        );
        assert.equal(
          failure.code,
          flags.length ? "PROVIDER_REFUSAL" : "TYPESCRIPT_INVALID",
        );
        if (!flags.length)
          assert.deepEqual(failure.issues, [
            { path, line: 1, column: 7, code: 2322 },
          ]);
        assert.deepEqual(
          failure.usage.map(({ step, status }) => [step, status]),
          [
            ["program", "parsed"],
            ...(flags.length ? [["repair", "refused"]] : []),
          ],
        );
        return true;
      },
    );
    assert.deepEqual(await readdir(root), ["source.zim"]);
  }
});

test("the explicit Responses adapter sends the previewed payload once, hides errors, and produces an ordinary revision equivalent to manual editing", async (t) => {
  const { root, base, dest } = await project(t);
  const { request, baseSha256 } = await prepareProgramDraft(base, brief);
  const before = request.input.files[0];
  const files = [
    { path: before.path, text: before.text.replace("#121421", "#302042") },
  ];
  const model = "fixture-structured";
  const provider = createOpenAIProgramProvider(model);
  const envelope = (part, status = "completed") => ({
    status,
    output: [{ type: "reasoning" }, { type: "message", content: [part] }],
  });
  const good = envelope({
    type: "output_text",
    text: JSON.stringify({ files }),
  });
  let next = () => Response.json(good);
  const fake = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(
      options.headers.Authorization,
      "Bearer local-provider-fixture",
    );
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    assert.equal(body.model, model);
    assert.equal(body.store, false);
    assert.equal(body.tools, undefined);
    assert.equal(body.instructions, request.instructions);
    assert.deepEqual(JSON.parse(body.input), request.input);
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.text.format.schema, request.responseSchema);
    assert.ok(
      !options.body.includes(baseSha256) &&
        !options.body.includes("local-provider-fixture"),
    );
    return next(options.signal);
  });
  // Node isolates each test file. Never send live credentials.
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(provider.generateFiles(request), {
    code: "PROVIDER_CONFIG",
  });
  await assert.rejects(
    createOpenAIProgramProvider("  ").generateFiles(request),
    { code: "PROVIDER_MODEL" },
  );
  assert.equal(fake.mock.callCount(), 0);
  process.env.OPENAI_API_KEY = "local-provider-fixture";
  t.after(() => {
    delete process.env.OPENAI_API_KEY;
  });
  for (const [result, code] of [
    [
      () =>
        Response.json(
          envelope({ type: "refusal", refusal: "private failure" }),
        ),
      "PROVIDER_REFUSAL",
    ],
    [
      () =>
        Response.json(
          envelope(
            { type: "output_text", text: "private failure" },
            "incomplete",
          ),
        ),
      "PROVIDER_INCOMPLETE",
    ],
    [
      () =>
        Response.json(
          envelope({ type: "output_text", text: "private failure" }),
        ),
      "PROVIDER_OUTPUT",
    ],
    [
      () =>
        Response.json({
          status: "completed",
          output: [...good.output, ...good.output],
        }),
      "PROVIDER_OUTPUT",
    ],
    [
      () => Response.json({ reason: "private failure" }, { status: 429 }),
      "PROVIDER_HTTP",
    ],
    [
      () => {
        throw Error("private failure");
      },
      "PROVIDER_TRANSPORT",
    ],
  ]) {
    const n = fake.mock.callCount();
    next = result;
    await assert.rejects(
      provider.generateFiles(request),
      (e) => e.code === code && !String(e).includes("private failure"),
    );
    assert.equal(fake.mock.callCount(), n + 1);
  }
  const stop = new AbortController();
  next = (signal) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      }),
    );
  const pending = provider.generateFiles(request, stop.signal);
  stop.abort();
  await assert.rejects(pending, { code: "CREATIVE_CANCELLED" });
  next = () => Response.json(good);
  const drafted = await draftProgram(
    base,
    dest,
    { ...brief, baseSha256 },
    provider,
  );
  const previousHandlers = process.listenerCount("SIGINT");
  const dispatched = await executeAuthoring("draft", {
    ...brief,
    model,
    project: base,
    destination: join(root, "command.zim"),
    baseSha256,
  });
  assert.equal(process.listenerCount("SIGINT"), previousHandlers);
  assert.deepEqual(dispatched.review, drafted.review);
  const manual = await reviseProgram(
    base,
    { schemaVersion: 1, baseSha256, files },
    join(root, "manual.zim"),
  );
  assert.equal(
    (await readProgramSource(drafted.directory)).baseSha256,
    (await readProgramSource(manual.directory)).baseSha256,
  );
  assert.deepEqual(drafted.changed, brief.files);
  assert.equal(drafted.review[0].beforeLines, 1);
  assert.equal(drafted.review[0].afterLines, 1);
});

test("streamed programs use only the final envelope, cancel the reader and account once", async (t) => {
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "stream-fixture";
  t.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const counts = [],
    deadlines = [];
  const provider = createOpenAIProgramProvider("test-model", (e) =>
    counts.push(e),
  );
  const request = {
    instructions: "Draw",
    input: {},
    responseSchema: { type: "object" },
  };
  const files = [{ path: "scenes/ink.ts", text: "流光" }];
  const final = {
    status: "completed",
    output: [
      {
        type: "message",
        status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ files }) }],
      },
    ],
    usage: { input_tokens: 8, output_tokens: 12, total_tokens: 20 },
  };
  const packet = (response, type = "response.completed") =>
    "event: " +
    type +
    "\r\ndata: " +
    JSON.stringify({ type, response }) +
    "\r\n\r\n";
  const delta =
    ': ping\r\n\r\ndata: {"type":"response.output_text.delta",\r\ndata: "delta":"private partial"}\r\n\r\n';
  let payload =
      delta +
      'data: {"type":"future.event","text":"private"}\n\n' +
      packet(final),
    close = false,
    cancelled = 0;
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, "timeout", (ms) => {
    deadlines.push(ms);
    return timeout(ms);
  });
  const calls = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(opts.body);
    assert.equal(body.stream, true);
    assert.equal(body.store, false);
    const bytes = Buffer.from(payload);
    let i = 0;
    const stream = new ReadableStream({
      start(controller) {
        opts.signal.addEventListener(
          "abort",
          () => controller.error(opts.signal.reason),
          { once: true },
        );
      },
      pull(controller) {
        if (i < bytes.length) {
          const end = Math.min(
            bytes.length,
            i + (bytes.length > 16384 ? 65536 : 1),
          );
          controller.enqueue(bytes.subarray(i, end));
          i = end;
        } else if (close) controller.close();
      },
      cancel() {
        cancelled++;
      },
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    });
  });
  assert.deepEqual(await provider.generateFiles(request), { files });
  assert.equal(cancelled, 1);
  assert.deepEqual(deadlines, [360000]);
  assert.equal(counts.length, 1);
  assert.equal(counts[0].totalTokens, 20);
  assert.equal(counts[0].status, "parsed");
  close = true;
  for (const [wire, code, status] of [
    [delta + "data: [DONE]\n\n", "PROVIDER_INCOMPLETE", "incomplete"],
    [
      packet({ ...final, status: "incomplete" }, "response.incomplete"),
      "PROVIDER_INCOMPLETE",
      "incomplete",
    ],
    [
      packet({ ...final, status: "failed" }, "response.failed"),
      "PROVIDER_INCOMPLETE",
      "incomplete",
    ],
    [packet({ ...final, status: "incomplete" }), "PROVIDER_OUTPUT", "invalid"],
    [packet({ ...final, status: ["completed"] }), "PROVIDER_OUTPUT", "invalid"],
    ['data: {"type":42}\n\n' + packet(final), "PROVIDER_OUTPUT", "invalid"],
    [
      packet({
        ...final,
        output: [
          {
            type: "message",
            content: [{ type: "refusal", refusal: "private message" }],
          },
        ],
      }),
      "PROVIDER_REFUSAL",
      "refused",
    ],
    [
      'data: {"type":"error","message":"private message"}\n\n',
      "PROVIDER_OUTPUT",
      "invalid",
    ],
    ["data: private malformed\n\n", "PROVIDER_OUTPUT", "invalid"],
    ["data: " + "a".repeat(2 * 1024 * 1024 + 1), "PROVIDER_OUTPUT", "invalid"],
    [
      (":" + "x".repeat(1021) + "\n\n").repeat(16 * 1024) + packet(final),
      "PROVIDER_OUTPUT",
      "invalid",
    ],
  ]) {
    payload = wire;
    const n = counts.length;
    await assert.rejects(
      provider.generateFiles(request),
      (e) => e.code === code && !String(e).includes("private"),
    );
    assert.equal(counts.length, n + 1);
    assert.equal(counts[n].status, status);
  }
  payload = delta;
  close = false;
  const stop = new AbortController();
  const pending = provider.generateFiles(request, stop.signal);
  await new Promise((resolve) => setImmediate(resolve));
  stop.abort();
  await assert.rejects(pending, { code: "CREATIVE_CANCELLED" });
  assert.equal(counts.at(-1).status, "cancelled");
  assert.ok(!JSON.stringify(counts).includes("private"));
  assert.equal(calls.mock.callCount(), counts.length);
});
