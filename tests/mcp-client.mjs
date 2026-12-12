import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

export const entry = fileURLToPath(
  new URL("../scripts/mcp.mjs", import.meta.url),
);

export async function connect(root) {
  const client = new Client({ name: "zimotion-test", version: "1.0.0" });
  const env = {};
  for (const key of [
    "ZIMOTION_CHROMIUM",
    "ZIMOTION_FFMPEG",
    "PLAYWRIGHT_BROWSERS_PATH",
  ])
    if (process.env[key]) env[key] = process.env[key];
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, root],
    env,
  });
  try {
    await client.connect(transport);
  } catch (error) {
    await client.close();
    throw error;
  }
  const call = (name, args) =>
    client.callTool({
      name: "zimotion_" + name,
      arguments: args,
    });
  return {
    tools: async () => (await client.listTools()).tools,
    close: () => client.close(),
    call,
    async run(name, args) {
      const result = await call(name, args);
      const text = result.content[0].text;
      assert.ok(!result.isError, text);
      assert.deepEqual(result.structuredContent, JSON.parse(text));
      assert.equal(result.structuredContent.schemaVersion, 1);
      return result.structuredContent;
    },
  };
}
