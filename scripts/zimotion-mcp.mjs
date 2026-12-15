#!/usr/bin/env node
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createLocalMcpServer } from "../dist/packages/mcp/src/server.js";
import { openWorkspace } from "../dist/packages/mcp/src/workspace.js";

try {
  const { values } = parseArgs({ options: { workspace: { type: "string" } } });
  if (!values.workspace)
    throw new Error(
      "Usage: node scripts/zimotion-mcp.mjs --workspace <absolute directory>",
    );
  const browser = process.env.ZIMOTION_CHROMIUM
    ? { executablePath: process.env.ZIMOTION_CHROMIUM }
    : {};
  const workspace = await openWorkspace(values.workspace);
  serveStdio(() => createLocalMcpServer(workspace, browser), {
    onerror: (error) => console.error(error.message),
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
