import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { setTimeout } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const script = fileURLToPath(new URL("../../scripts/mcp.mjs", import.meta.url));

export async function connectMcp(workspace, mode = { pin: "2026-07-28" }) {
  const client = new Client(
    { name: "zimotion-example", version: "1.0.0" },
    {
      supportedProtocolVersions: ["2026-07-28", "2025-11-25"],
      versionNegotiation: { mode },
    },
  );
  const env = Object.fromEntries(
    [
      "TEMP",
      "TMP",
      "TMPDIR",
      // Keep the same render environment when a CLI job is resumed via MCP.
      "LANG",
      "DISPLAY",
      "ZIMOTION_CACHE_EPOCH",
      "PLAYWRIGHT_BROWSERS_PATH",
      "ZIMOTION_FFMPEG",
      "ZIMOTION_CHROMIUM",
    ]
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [script, workspace],
        env,
      }),
    );
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function call(client, operation, args) {
  const reply = await client.callTool(
    { name: `zimotion_${operation}`, arguments: args },
    { timeout: 90000 },
  );
  if (reply.isError) throw new Error(JSON.stringify(reply.content));
  assert.equal(reply.structuredContent.schemaVersion, 1);
  return reply;
}

export async function waitJob(client, directory, timeout = 90000) {
  const deadline = AbortSignal.timeout(timeout);
  for (;;) {
    const { structuredContent: job } = await call(client, "jobs", {
      directory,
      action: "status",
    });
    if (!["queued", "rendering", "encoding"].includes(job.phase)) return job;
    await setTimeout(timeout > 90000 ? 1500 : 200, undefined, {
      signal: deadline,
    });
  }
}
