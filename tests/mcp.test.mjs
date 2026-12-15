import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectMcp, call } from "../examples/m2/mcp-client.mjs";
import plan from "../examples/m2/afterlight-plan.json" with { type: "json" };

test(
  "MCP clients discover the shared authoring contracts and create compatible projects within the configured root",
  { timeout: 120000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "zimotion-mcp-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const workspace = join(root, "工程 work");
    const outside = join(root, "outside");
    await mkdir(workspace);
    await mkdir(outside);
    await writeFile(join(outside, "sentinel.txt"), "untouched");
    await symlink(
      outside,
      join(workspace, "foreign"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const modern = await connectMcp(workspace);
    try {
      assert.equal(modern.getNegotiatedProtocolVersion(), "2026-07-28");
      const { tools } = await modern.listTools();
      assert.equal(tools.length, 10);
      const build = tools.find((tool) => tool.name === "zimotion_build");
      assert.ok(build.inputSchema.$defs.outline);
      assert.deepEqual(build.inputSchema.required, ["plan", "destination"]);
      const { structuredContent: built } = await call(modern, "build", {
        plan,
        destination: "光的余响.zim",
      });
      assert.equal(built.durationFrames, 300);
      for (const directory of [
        "../outside/new.zim",
        "foreign/new.zim",
        outside,
        "C:/outside",
        "COM¹.zim",
        "file.zim:stream",
      ]) {
        const refused = await modern.callTool({
          name: "zimotion_init",
          arguments: { directory },
        });
        assert.equal(refused.isError, true);
        assert.equal(refused.structuredContent.code, "WORKSPACE_PATH");
      }
      const reused = await modern.callTool({
        name: "zimotion_build",
        arguments: { plan, destination: "光的余响.zim" },
      });
      assert.equal(reused.structuredContent.code, "OUTPUT_EXISTS");
      const invalid = await modern.callTool({
        name: "zimotion_render",
        arguments: { project: "光的余响.zim", workers: 3 },
      });
      assert.ok(invalid.isError);
      const malformed = await modern.callTool({
        name: "zimotion_preview",
        arguments: { project: "光的余响.zim", output: "bad", frames: ["47"] },
      });
      assert.ok(malformed.isError);
      const badPlan = structuredClone(plan);
      badPlan.outline.storyboard[1].durationSeconds++;
      const badTiming = await modern.callTool({
        name: "zimotion_build",
        arguments: { plan: badPlan, destination: "bad.zim" },
      });
      assert.equal(badTiming.structuredContent.location, "outline.storyboard");
      const badLinks = await modern.callTool({
        name: "zimotion_check",
        arguments: { project: "foreign" },
      });
      assert.equal(badLinks.structuredContent.code, "WORKSPACE_PATH");
      assert.deepEqual(await readdir(outside), ["sentinel.txt"]);
      assert.equal(
        await readFile(join(outside, "sentinel.txt"), "utf8"),
        "untouched",
      );
    } finally {
      await modern.close();
    }

    const legacy = await connectMcp(workspace, "legacy");
    try {
      assert.equal(legacy.getNegotiatedProtocolVersion(), "2025-11-25");
      assert.equal((await legacy.listTools()).tools.length, 10);
      const { structuredContent: inspected } = await call(legacy, "inspect", {
        project: "光的余响.zim",
        frame: 90,
      });
      assert.equal(inspected.shot, "shot-2");
      assert.equal(inspected.layers[0].frame, 90);
      const { structuredContent: exported } = await call(legacy, "export", {
        project: "光的余响.zim",
        destination: "delivery.zim",
      });
      const inspectedExport = await call(legacy, "inspect", {
        project: "delivery.zim",
        frame: 90,
      });
      assert.deepEqual(inspectedExport.structuredContent, inspected);
      assert.equal(exported.projectVersion, 2);
    } finally {
      await legacy.close();
    }
  },
);
