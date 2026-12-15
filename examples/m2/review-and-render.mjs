// A real stdio client with no model or API key. Keep all evidence for review.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { call, connectMcp, waitJob } from "./mcp-client.mjs";
import fixture from "./afterlight-plan.json" with { type: "json" };

const [directory] = process.argv.slice(2);
if (!directory || process.argv.length !== 3) {
  throw new Error(
    "Usage: node examples/m2/review-and-render.mjs <new directory>",
  );
}
const workspace = resolve(directory);
await mkdir(workspace);
let client = await connectMcp(workspace);
try {
  const frames = [47, 132, 250];
  const revised = structuredClone(fixture);
  revised.outline.storyboard[1].title = "明暗的褶皱";
  async function proof(name, plan) {
    const project = name + ".zim";
    await call(client, "build", { destination: project, plan });
    const { structuredContent } = await call(client, "preview", {
      project,
      output: name,
      frames,
    });
    return dirname(structuredContent.page);
  }
  const draft = await proof("draft", fixture);
  const edited = await proof("edited", revised);
  const { structuredContent: job } = await call(client, "render", {
    project: "edited.zim",
    output: "render-jobs",
    workers: 2,
  });
  await client.close();
  client = await connectMcp(workspace, "legacy");
  const done = await waitJob(client, job.directory, 1200000);
  assert.equal(done.phase, "succeeded", done.diagnostic);
  assert.equal(done.output.stream.nb_read_frames, 300);
  const changed = [];
  for (const frame of frames) {
    const file = String(frame).padStart(6, "0") + ".png";
    const before = await readFile(join(draft, "frames", file));
    const after = await readFile(join(edited, "frames", file));
    if (!after.equals(before)) changed.push(frame);
    assert.deepEqual(after, await readFile(join(done.output.frames, file)));
  }
  assert.deepEqual(changed, [132]);
  const report = {
    draft,
    edited,
    frames,
    changed,
    job: done.id,
    output: done.output,
  };
  await writeFile(
    join(workspace, "review.json"),
    JSON.stringify(report, null, 2),
    { flag: "wx" },
  );
  console.log(JSON.stringify(report));
} finally {
  await client.close();
}
