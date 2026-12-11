import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { demoSource, readDemoManifest } from "./fixtures.mjs";

const [name, destination, ...extra] = process.argv.slice(2);
if (!name || !destination || extra.length)
  throw new Error(
    "Usage: pnpm export:demo <typescript|html|mixed> <new-project-directory>",
  );
const manifest = await readDemoManifest(name);
const files = new Map([
  ["zimotion.json", JSON.stringify(manifest, null, 2) + "\n"],
]);
for (const { kind, entry } of manifest.scenes) {
  const path = kind === "typescript" ? entry.replace(/\.js$/u, ".ts") : entry;
  files.set(path, await readFile(demoSource(entry)));
}
const root = resolve(destination);
await mkdir(dirname(root), { recursive: true });
await mkdir(root);
try {
  for (const [path, body] of files) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), body, { flag: "wx" });
  }
} catch (error) {
  await rm(root, { recursive: true, force: true });
  throw error;
}
console.log("Exported " + name + " to " + root);
