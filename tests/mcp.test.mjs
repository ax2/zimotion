import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { buildCreativeProject } from "../dist/packages/application/src/v1.js";
import fixture from "../examples/m2/afterlight-plan.json" with { type: "json" };
import commands from "../packages/application/src/authoring-v1.schema.json" with { type: "json" };
import { connect, entry } from "./mcp-client.mjs";

test("MCP requires a workspace, restricts paths and exposes only non-blocking v1 tool inputs", async (t) => {
  await assert.rejects(
    promisify(execFile)(process.execPath, [entry], { windowsHide: true }),
    { code: 2, stdout: "" },
  );
  const temp = await mkdtemp(join(tmpdir(), "zimotion-mcp-"));
  const root = join(temp, "本地 工作区");
  const outside = join(temp, "本地 工作区-other");
  await mkdir(root);
  await mkdir(outside);
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(temp, { recursive: true, force: true });
  });
  const tools = await client.tools();
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    [
      "asset",
      "batch",
      "batch_check",
      "build",
      "caption_export",
      "caption_import",
      "check",
      "compare_frames",
      "context",
      "cover",
      "create",
      "diff",
      "edit",
      "evidence",
      "explore",
      "export",
      "handoff",
      "init",
      "inputs",
      "inspect",
      "jobs",
      "mix",
      "narrate",
      "preview",
      "produce",
      "quality",
      "render",
      "review",
      "revise",
      "sdk",
      "snapshot",
      "source",
      "story",
      "transition",
      "verify_handoff",
      "video_import",
      "video_info",
    ].map((name) => "zimotion_" + name),
  );
  for (const { name, inputSchema } of tools) {
    const spec = commands.oneOf.find(
      (item) =>
        name ===
        "zimotion_" + item.properties.operation.const.replaceAll("-", "_"),
    );
    assert.equal(inputSchema.additionalProperties, false);
    assert.deepEqual(inputSchema.required, spec.required.slice(2));
    assert.deepEqual(
      Object.keys(inputSchema.properties).sort(),
      Object.keys(spec.properties)
        .filter(
          (key) => !["schemaVersion", "operation", "wait", "all"].includes(key),
        )
        .sort(),
    );
  }
  for (const [name, args] of [
    ["init", { directory: "bad", operation: "plan" }],
    ["render", { project: ".", output: "jobs", workers: 3 }],
    ["render", { project: ".", output: "jobs", crf: 52 }],
    ["produce", { project: ".", output: "jobs", render: true, crf: 2.5 }],
    [
      "batch_check",
      { project: ".", records: "rows.csv", render: true, crf: -1 },
    ],
    ["render", { project: ".", output: "jobs", wait: true }],
    ["jobs", { directory: ".", action: "wait" }],
    ["preview", { project: ".", output: "images", all: true }],
    ["check", { project: ".", frames: Array(25).fill(0) }],
    ["inspect", { project: ".", frame: -1 }],
  ]) {
    const result = await client.call(name, args);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /validation|invalid arguments/iu);
  }
  await symlink(outside, join(root, "link"), "junction");
  for (const [name, args] of [
    [
      "revise",
      { project: ".", changes: "../secret.json", destination: "new.zim" },
    ],
    ["source", { project: "link/x.zim", file: "scenes/entry.ts" }],
    ["init", { directory: "../escape" }],
    ["verify_handoff", { directory: "link/delivery" }],
    [
      "compare_frames",
      { directory: "from", revision: "../to", output: "test" },
    ],
    [
      "compare_frames",
      { directory: "from", revision: "to", output: "link/test" },
    ],
    [
      "handoff",
      { project: ".", report: "link/file.json", destination: "reviewed" },
    ],
    [
      "handoff",
      { project: ".", report: "result.json", destination: "../escape" },
    ],
    [
      "handoff",
      {
        project: ".",
        report: "result.json",
        destination: "a",
        story: "../story.json",
      },
    ],
    ["create", { directory: "link/new/covers", title: "不出界" }],
    ["init", { directory: "COM¹.zim" }],
    ["init", { directory: "file.zim:stream" }],
    ["init", { directory: join(outside, "absolute") }],
    ["init", { directory: "link/new/project.zim" }],
    ["build", { plan: "link/plan.json", destination: "a.zim" }],
    ["build", { plan: "plan.json", destination: "../escape" }],
    ["snapshot", { project: ".", output: "../escape.png" }],
    ["mix", { project: ".", output: "../escape.wav" }],
    [
      "asset",
      {
        project: ".",
        input: "link/input.wav",
        destination: "copy.zim",
        id: "song",
        source: "generated",
        license: "MIT",
      },
    ],
    [
      "review",
      {
        project: ".",
        revision: "../outside",
        output: "review",
        shot: "shot-1",
      },
    ],
    ["produce", { project: ".", output: "draft", data: "link/params.json" }],
    ["snapshot", { project: ".", output: "a.png", data: "../params.json" }],
    ["check", { project: ".." }],
    ["jobs", { action: "cancel", directory: "link" }],
  ]) {
    const result = await client.call(name, args);
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.code, "WORKSPACE_PATH");
    assert.ok(result.structuredContent.hint);
  }
  assert.deepEqual(await readdir(outside), []);
  assert.deepEqual(await readdir(root), ["link"]);
  assert.equal(
    (await client.run("init", { directory: "有效.zim" })).projectVersion,
    1,
  );
});

test("MCP builds the same editable v2 sources and diagnoses failed handoffs", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "zimotion-mcp-plan-"));
  const client = await connect(root);
  t.after(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });
  const inline = await client.run("build", {
    plan: fixture,
    destination: "inline.zim",
  });
  assert.equal(inline.durationFrames, 300);
  const badPlan = structuredClone(fixture);
  badPlan.outline.storyboard[1].durationSeconds++;
  const timing = await client.call("build", {
    plan: badPlan,
    destination: "bad.zim",
  });
  assert.equal(timing.structuredContent.location, "outline.storyboard");
  const args = { plan: "plan.json", destination: "片头.zim" };
  const file = join(root, args.plan);
  await writeFile(file, "{");
  const invalid = await client.call("build", args);
  assert.equal(invalid.isError, true);
  assert.equal(invalid.structuredContent.code, "CREATIVE_JSON");
  assert.deepEqual((await readdir(root)).sort(), ["inline.zim", args.plan]);
  await writeFile(file, JSON.stringify(fixture));
  const change = {
    plan: args.plan,
    output: "revision.json",
    shot: "shot-2",
    title: "折叠的光",
    caption: "",
  };
  const report = await client.run("edit", change);
  assert.deepEqual([report.startFrame, report.endFrame], [90, 180]);
  assert.equal(report.changes.length, 2);
  assert.equal(report.briefTitleChanged, false);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), fixture);
  const revised = structuredClone(fixture);
  revised.outline.storyboard[1].title = change.title;
  revised.outline.storyboard[1].caption = "";
  assert.deepEqual(JSON.parse(await readFile(report.path, "utf8")), revised);
  for (const [patch, code] of [
    [{ shot: "shot-9" }, "CREATIVE_SHOT"],
    [{ title: "   " }, "CREATIVE_INPUT"],
    [{ output: args.plan }, "OUTPUT_EXISTS"],
    [{ output: "../outside.json" }, "WORKSPACE_PATH"],
    [
      {
        title: fixture.outline.storyboard[1].title,
        caption: fixture.outline.storyboard[1].caption,
      },
      "CREATIVE_UNCHANGED",
    ],
  ]) {
    const error = await client.call("edit", { ...change, ...patch });
    assert.equal(error.structuredContent.code, code);
  }
  const built = await client.run("build", args);
  const reference = await buildCreativeProject(
    fixture,
    join(root, "reference"),
  );
  assert.deepEqual(built.files, reference.files);
  const project = built.directory;
  const conflict = await client.call("build", args);
  assert.equal(conflict.structuredContent.code, "OUTPUT_EXISTS");
  const info = await client.run("check", { project });
  assert.equal(info.durationFrames, 300);
  for (const [frame, shot] of [
    [89, "shot-1"],
    [90, "shot-2"],
  ]) {
    const result = await client.run("inspect", { project, frame });
    assert.equal(result.shot, shot);
    assert.equal(result.projectVersion, 2);
  }
  const copy = await client.run("export", {
    project,
    destination: "delivery.zim",
  });
  for (const name of reference.files) {
    const bytes = await readFile(join(reference.directory, name));
    assert.deepEqual(await readFile(join(project, name)), bytes);
    assert.deepEqual(await readFile(join(copy.directory, name)), bytes);
  }
});
test("MCP accepts the configured and canonical workspace paths, while other aliases and nested junctions stay blocked", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "zimotion-alias-"));
  const actual = join(temp, "physical"),
    configured = join(temp, "configured"),
    other = join(temp, "other");
  await mkdir(actual);
  await symlink(actual, configured, "junction");
  await symlink(actual, other, "junction");
  await symlink(temp, join(actual, "escape"), "junction");
  const root = await realpath(actual);
  const client = await connect(configured);
  t.after(async () => {
    await client.close();
    await rm(temp, { recursive: true, force: true });
  });
  await client.run("init", {
    directory: join(configured, "book.zim"),
    template: "program",
  });
  const { baseSha256 } = await client.run("source", {
    project: join(root, "book.zim"),
  });
  assert.equal(
    (await client.run("source", { project: join(configured, "book.zim") }))
      .baseSha256,
    baseSha256,
  );
  assert.equal(
    (await client.run("source", { project: "book.zim" })).baseSha256,
    baseSha256,
  );
  for (const value of [
    join(other, "book.zim"),
    join(temp, "outside"),
    join(root, "escape", "trap"),
    join(configured, "escape", "trap"),
    "../outside",
    "escape/trap",
  ]) {
    const result = await client.call("init", { directory: value });
    assert.ok(result.isError);
    assert.equal(result.structuredContent.code, "WORKSPACE_PATH");
  }
  assert.deepEqual((await readdir(temp)).sort(), [
    "configured",
    "other",
    "physical",
  ]);
});
