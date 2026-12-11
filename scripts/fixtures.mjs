import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const js = "text/javascript; charset=utf-8";
const html = "text/html; charset=utf-8";

export async function readDemoManifest(name) {
  if (!["typescript", "html", "mixed"].includes(name)) {
    throw new Error("Expected one of: typescript, html, mixed");
  }
  return JSON.parse(
    await readFile(new URL(`examples/m0/${name}.zim/zimotion.json`, root)),
  );
}

const demoSources = {
  "/scenes/seek.js": "examples/m0/typescript.zim/scenes/seek.ts",
  "/scenes/rings.html": "examples/m0/html.zim/scenes/rings.html",
};

export function demoSource(entry) {
  return new URL(demoSources["/" + entry], root);
}

export async function loadDemo(name) {
  const project = await readDemoManifest(name);
  const read = (path) => readFile(new URL(path, root));
  const resources = new Map();
  for (const scene of project.scenes) {
    const key = "/" + scene.entry;
    const path = demoSources[key];
    resources.set(
      key,
      scene.kind === "typescript"
        ? {
            body: await read("dist/" + path.replace(/\.ts$/u, ".js")),
            contentType: js,
          }
        : { body: await read(path), contentType: html },
    );
    if (scene.kind === "typescript") {
      for (const stem of ["scene", "animation", "clock"]) {
        const modulePath = `packages/core/src/${stem}.js`;
        resources.set("/@zimotion/v1/" + stem + ".js", {
          body: await read(`dist/${modulePath}`),
          contentType: js,
        });
      }
    }
  }
  return { project, resources };
}

export function browserOptions() {
  const executablePath = process.env.ZIMOTION_CHROMIUM;
  return executablePath ? { executablePath } : {};
}
