import { readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const js = "text/javascript; charset=utf-8";
const html = "text/html; charset=utf-8";

export async function loadDemo(name) {
  if (!["typescript", "html", "mixed"].includes(name)) {
    throw new Error("Expected one of: typescript, html, mixed");
  }
  const read = (path) => readFile(new URL(path, root));
  const project = JSON.parse(
    await read(`examples/m0/${name}.zim/zimotion.json`),
  );

  const sourceFiles = {
    "/scenes/seek.js": ["dist/examples/m0/typescript.zim/scenes/seek.js", js],
    "/scenes/rings.html": ["examples/m0/html.zim/scenes/rings.html", html],
  };
  const resources = new Map();
  for (const scene of project.scenes) {
    const key = "/" + scene.entry;
    const [path, contentType] = sourceFiles[key];
    resources.set(key, { body: await read(path), contentType });
    if (scene.kind === "typescript") {
      for (const stem of ["scene", "animation", "clock"]) {
        const modulePath = `packages/core/src/${stem}.js`;
        resources.set("/" + modulePath, {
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
