import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { connectMcp } from "../examples/m2/mcp-client.mjs";

export const entry = fileURLToPath(
  new URL("../scripts/mcp.mjs", import.meta.url),
);

export async function connect(root, mode = { pin: "2026-07-28" }) {
  const client = await connectMcp(root, mode);
  assert.equal(
    client.getNegotiatedProtocolVersion(),
    mode === "legacy" ? "2025-11-25" : mode.pin,
  );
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
