import type {
  Clip,
  CompositeStep,
  paintComposite,
} from "../../core/src/index.js";
import { readFile } from "node:fs/promises";
import type { Browser } from "playwright";
import type { paintCaptions } from "../../core/src/canvas.js";

type CompositorWindow = Window & {
  paintCaptions?: typeof paintCaptions;
  paintComposite?: typeof paintComposite;
};

const root = "http://compositor.zimotion.invalid/";

// This context never navigates to a scene. Its only modules are fixed engine
// files, independent of the project's resource map and its import paths.
export async function openCompositor(
  browser: Browser,
  withCaptions: boolean,
  withEffects = false,
) {
  if (!withCaptions && !withEffects) return browser.newPage();
  const modules = new Map<string, string>([
    [
      "index.js",
      (withCaptions
        ? 'import {paintCaptions} from "./canvas.js"; window.paintCaptions=paintCaptions;'
        : "") +
        (withEffects
          ? 'import {paintComposite} from "./composite.js"; window.paintComposite=paintComposite;'
          : ""),
    ],
  ]);
  for (const name of [
    ...(withCaptions ? ["scene", "color", "layout", "canvas"] : []),
    ...(withEffects
      ? ["clock", "validation", "animation", "motion", "composite"]
      : []),
  ]) {
    const path = name + ".js";
    modules.set(
      path,
      await readFile(
        new URL("../../core/src/" + path, import.meta.url),
        "utf8",
      ),
    );
  }
  const page = await browser.newPage({
    serviceWorkers: "block",
    acceptDownloads: false,
    locale: "en-US",
    timezoneId: "UTC",
  });
  try {
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      const body =
        url === root
          ? '<!doctype html><meta charset="utf-8"><script type="module" src="index.js"></script>'
          : url.startsWith(root)
            ? modules.get(url.slice(root.length))
            : undefined;
      if (!body || route.request().method() !== "GET")
        return route.abort("blockedbyclient");
      await route.fulfill({
        body,
        contentType:
          url === root
            ? "text/html; charset=utf-8"
            : "text/javascript; charset=utf-8",
        headers: {
          "content-security-policy":
            "default-src 'none'; script-src 'self'; img-src data:; base-uri 'none'; form-action 'none'",
          "x-content-type-options": "nosniff",
        },
      });
    });
    await page.goto(root, { waitUntil: "load", timeout: 15000 });
    if (
      !(await page.evaluate(
        ([captions, effects]) => {
          const api = window as CompositorWindow;
          return (
            (!captions || typeof api.paintCaptions === "function") &&
            (!effects || typeof api.paintComposite === "function")
          );
        },
        [withCaptions, withEffects],
      ))
    )
      throw new Error("Could not initialize composite runtime");
    return page;
  } catch (error) {
    await page.context().close();
    throw error;
  }
}

// Executed in a dedicated page. Never evaluate user-supplied code here.
export interface LayerImage {
  png: string;
  clip: Clip;
  stack?: readonly CompositeStep[];
}
export async function drawLayers({
  width,
  height,
  layers,
  captions,
}: {
  width: number;
  height: number;
  layers: LayerImage[];
  captions: { text: string }[];
}) {
  const api = window as CompositorWindow;
  function frameContext() {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not allocate composite surface");
    return ctx;
  }
  const root = frameContext();
  const groups: { step: CompositeStep; context: CanvasRenderingContext2D }[] =
    [];
  function begin(clip: Clip) {
    const c = groups.at(-1)?.context ?? root;
    c.save();
    const path = new Path2D();
    path.rect(
      clip.left * width,
      clip.top * height,
      (clip.right - clip.left) * width,
      (clip.bottom - clip.top) * height,
    );
    c.clip(path);
    return c;
  }
  function closeGroup() {
    const { context, step } = groups.pop()!;
    const c = begin(step.clip);
    try {
      api.paintComposite!(c, context.canvas, step.effect);
    } finally {
      c.restore();
      context.canvas.width = 0;
    }
  }
  try {
    root.fillStyle = "#fff";
    root.fillRect(0, 0, width, height);
    for (const { png, clip, stack = [] } of layers) {
      let shared = 0;
      while (
        shared < stack.length &&
        shared < groups.length &&
        groups[shared]!.step.path === stack[shared]!.path
      )
        shared++;
      while (groups.length > shared) closeGroup();
      for (let i = shared; i < stack.length; i++)
        groups.push({ step: stack[i]!, context: frameContext() });
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const ctx = begin(clip);
      try {
        ctx.drawImage(image, 0, 0);
      } finally {
        ctx.restore();
      }
    }
    while (groups.length) closeGroup();
    const lines = captions.length ? api.paintCaptions!(root, captions) : [];
    return {
      png: root.canvas
        .toDataURL("image/png")
        .slice("data:image/png;base64,".length),
      lines,
    };
  } finally {
    for (const group of groups) group.context.canvas.width = 0;
    root.canvas.width = 0;
  }
}
