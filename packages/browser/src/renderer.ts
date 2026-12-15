import { openCompositor, type CaptionWindow } from "./compositor.js";
import { mixerFor } from "./audio.js";
import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import {
  createLayerTimeline,
  frameRandom,
  isProjectFilePath,
  parseProject,
} from "../../core/src/index.js";
import type { Project, FrameContext, Clip } from "../../core/src/index.js";
import type { SceneSource } from "../../core/src/project-fields.js";
import { measureTextBounds, type TextObserver } from "./text-bounds.js";
import { captureCanvasText } from "./canvas-text.js";
import { installBridge } from "./bridge.js";

export interface Resource {
  readonly body: string | Buffer;
  readonly contentType: string;
}

export type Resources = ReadonlyMap<string, Resource>;

interface ScenePage {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly errors: string[];
}

const origin = "http://zimotion.invalid";
const frameTimeoutMs = 15000;
const scenePolicy = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function policyForResources(resources: Resources): string {
  const jsonUrls: string[] = [];
  for (const [path, resource] of resources) {
    if (resource.contentType !== "application/json" || !path.endsWith(".json"))
      continue;
    const local = decodeURIComponent(path.slice(1));
    if (!path.startsWith("/") || !isProjectFilePath(local))
      throw new Error("Invalid JSON module path: " + path);
    jsonUrls.push(
      origin + "/" + local.split("/").map(encodeURIComponent).join("/"),
    );
  }
  // Chromium applies connect-src to JSON imports. Only immutable project URLs
  // are eligible, and routing still serves every byte from the snapshot.
  return jsonUrls.length
    ? scenePolicy + "; connect-src " + jsonUrls.join(" ")
    : scenePolicy;
}

async function withFrameTimeout<T>(
  operation: Promise<T>,
  timeoutMs = frameTimeoutMs,
  message = "Scene frame handler or resource timed out",
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  try {
    return await Promise.race([operation, deadline]);
  } finally {
    clearTimeout(timeout);
  }
}

function chromiumEnvironment() {
  const keys = [
    "PATH",
    "SystemRoot",
    "WINDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "DISPLAY",
    "LANG",
  ];
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = process.env[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

function sceneDocument(entry: string): Resource {
  return {
    contentType: "text/html; charset=utf-8",
    body: `<!doctype html><html lang="en"><meta charset="utf-8"><body style="margin:0"><main id="scene"></main>
<script type="module">
import scene from ${JSON.stringify("/" + entry)};
if (scene?.version !== 1 || typeof scene.render !== "function") throw new Error("Expected a v1 TypeScript scene");
window.zimotion.onFrame((context) => scene.render(context));
</script></body></html>`,
  };
}

async function openScene(
  browser: Browser,
  project: Project,
  scene: SceneSource,
  resources: Resources,
): Promise<ScenePage> {
  const context = await browser.newContext({
    viewport: { width: project.width, height: project.height },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
    serviceWorkers: "block",
    acceptDownloads: false,
  });

  try {
    const errors: string[] = [];
    const entry = `/${scene.entry}`;
    if (!resources.has(entry))
      throw new Error(`Missing declared entry: ${entry}`);
    const startPage =
      scene.kind === "html" ? entry : "/__zimotion_scene__.html";
    const policy = policyForResources(resources);

    await context.routeWebSocket("**/*", async (socket) => {
      errors.push("WebSocket network access is disabled");
      await socket.close();
    });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      const requestPath = url.pathname;
      const resource =
        scene.kind === "typescript" && requestPath === startPage
          ? sceneDocument(scene.entry)
          : resources.get(requestPath);
      if (
        url.origin !== origin ||
        url.search ||
        route.request().method() !== "GET" ||
        !resource
      ) {
        errors.push(`Unavailable scene resource: ${url.origin}${requestPath}`);
        await route.abort("blockedbyclient");
        return;
      }
      await route.fulfill({
        ...resource,
        headers: {
          "content-security-policy": policy,
          "x-content-type-options": "nosniff",
        },
      });
    });

    const page = await context.newPage();
    page.setDefaultTimeout(frameTimeoutMs);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.addInitScript({
      content: `(${installBridge.toString()})(${frameRandom.toString()});`,
    });
    await page.goto(origin + startPage, { waitUntil: "load" });
    return { context, page, errors };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function captureScene(
  scenePage: ScenePage,
  context: FrameContext,
  transparent: boolean,
  textClip?: Clip,
) {
  const { page, errors } = scenePage;
  const checkErrors = () => {
    if (errors.length) throw new Error(errors.join("\n"));
  };
  checkErrors();
  const { frame, fpsNumerator, fpsDenominator, timeSeconds, durationFrames } =
    context;
  const data = {
    frame,
    fpsNumerator,
    fpsDenominator,
    timeSeconds,
    durationFrames,
    ...(context.audio && { audio: context.audio }),
    ...(context.captions && { captions: context.captions }),
    ...(context.inputs && { inputs: context.inputs }),
    ...(context.output && { output: context.output }),
  };
  let canvas: Awaited<ReturnType<typeof captureCanvasText>> | undefined;
  if (textClip) {
    canvas = await withFrameTimeout(
      page.evaluate(captureCanvasText, { data, clip: textClip }),
    );
  } else {
    await withFrameTimeout(
      page.evaluate((value) => window.zimotion.setFrame(value), data),
    );
  }
  checkErrors();
  const png = await page.screenshot({
    type: "png",
    omitBackground: transparent,
  });
  checkErrors();
  return { png, canvas };
}

// Only pixels from scenes and plain caption text from the project enter the compositor.
async function composite(
  page: Page,
  width: number,
  height: number,
  layers: { png: string; clip: Clip }[],
  captions: { text: string }[],
) {
  const { png, lines } = await withFrameTimeout(
    page.evaluate(
      async ({ width, height, layers, captions }) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, width, height);
        for (const { png, clip } of layers) {
          const image = new Image();
          image.src = "data:image/png;base64," + png;
          await image.decode();
          ctx.save();
          ctx.beginPath();
          ctx.rect(
            clip.left * width,
            clip.top * height,
            (clip.right - clip.left) * width,
            (clip.bottom - clip.top) * height,
          );
          ctx.clip();
          ctx.drawImage(image, 0, 0);
          ctx.restore();
        }
        const lines = captions.length
          ? (window as CaptionWindow).paintCaptions!(ctx, captions)
          : [];
        return {
          png: canvas
            .toDataURL("image/png")
            .slice("data:image/png;base64,".length),
          lines,
        };
      },
      { width, height, layers, captions },
    ),
  );
  return { png: Buffer.from(png, "base64"), lines };
}

interface BrowserOptions {
  readonly executablePath?: string;
}
function openBrowser(options: BrowserOptions) {
  return chromium.launch({
    env: chromiumEnvironment(),
    // Keep the M0 2D raster path consistent between browser workers.
    args: ["--disable-gpu", "--disable-lcd-text"],
    // Use the pinned full Chromium distribution when no explicit local executable is selected.
    ...(options.executablePath
      ? { executablePath: options.executablePath }
      : { channel: "chromium" }),
  });
}

export async function createBrowserRenderer(
  input: Project,
  resources: Resources,
  options: BrowserOptions = {},
) {
  return renderer(input, resources, options);
}

// Interactive captures can share a browser process without carrying JS module
// state over an input or size change. The caller owns one immutable snapshot.
export async function createPreviewRenderer(
  resources: Resources,
  options: BrowserOptions = {},
) {
  const browser = await openBrowser(options);
  let active: Awaited<ReturnType<typeof renderer>> | undefined;
  let current: Project | undefined;
  let closed = false,
    busy = false;
  async function release() {
    const previous = active;
    active = undefined;
    current = undefined;
    await previous?.close();
  }
  return {
    chromiumVersion: browser.version(),
    isConnected: () => browser.isConnected(),
    async capture(project: Project, frame: number) {
      if (closed) throw new Error("Preview renderer is closed");
      if (busy) throw new Error("Preview renderer is busy");
      busy = true;
      try {
        if (current !== project || !active) {
          await release();
          if (closed) throw new Error("Preview renderer is closed");
          active = await renderer(project, resources, options, browser);
          current = project;
        }
        return await active.capture(frame);
      } finally {
        busy = false;
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await release();
      } finally {
        await browser.close();
      }
    },
  };
}

async function renderer(
  input: Project,
  declaredResources: Resources,
  options: BrowserOptions,
  shared?: Browser,
) {
  const project = parseProject(input);
  const timeline = createLayerTimeline(project);
  const resources = new Map(declaredResources);
  const mixer = mixerFor(project, resources);
  const overlays =
    project.schemaVersion === 2 &&
    Boolean(project.captions?.some((track) => track.mode === "overlay"));
  const browser = shared ?? (await openBrowser(options));
  const active = new Map<string, ScenePage>();
  let compositor: Page | undefined;
  let busy = false;
  let closed = false;

  async function closeScene(scene: ScenePage) {
    try {
      if (browser.isConnected() && !scene.page.isClosed())
        await withFrameTimeout(
          scene.page.evaluate(() => window.zimotion.dispose()),
          3000,
          "Scene disposal timed out after 3000ms",
        );
    } finally {
      await scene.context.close();
    }
  }

  async function releaseScenes() {
    const tasks = Array.from(active.values(), closeScene);
    active.clear();
    if (compositor) tasks.push(compositor.context().close());
    compositor = undefined;
    const results = await Promise.allSettled(tasks);
    const failures = results.flatMap((item) =>
      item.status === "rejected" ? [item.reason as unknown] : [],
    );
    if (failures.length)
      throw new AggregateError(
        failures,
        "Scene release failed: " + failures.map(String).join(", "),
      );
  }

  return {
    chromiumVersion: browser.version(),
    isConnected: () => browser.isConnected(),
    async capture(frame: number, observeText?: TextObserver): Promise<Buffer> {
      if (closed) throw new Error("Renderer is closed");
      if (busy)
        throw new Error(
          "Use separate renderer instances for concurrent captures",
        );
      busy = true;
      try {
        const { layers, captions } = timeline.seek(frame);
        const titles =
          captions?.cues
            .filter((cue) => cue.mode === "overlay")
            .map(({ text }) => ({ text })) ?? [];
        const audio = mixer?.frame(frame);
        // A sole uncropped layer can be captured directly on Chromium's white
        // background. This also preserves v1 PNG bytes after manifest migration.
        const clip = layers.length === 1 ? layers[0]?.clip : undefined;
        const direct =
          clip?.left === 0 &&
          clip.top === 0 &&
          clip.right === 1 &&
          clip.bottom === 1;
        const paths = new Set(layers.map((layer) => layer.path));
        for (const [key, scenePage] of active) {
          if (!paths.has(key)) {
            active.delete(key);
            await closeScene(scenePage);
          }
        }
        const buffers: { png: string; clip: Clip }[] = [];
        for (const { path, scene, context, clip } of layers) {
          try {
            let scenePage = active.get(path);
            if (!scenePage) {
              scenePage = await openScene(browser, project, scene, resources);
              active.set(path, scenePage);
            }
            const { png, canvas } = await captureScene(
              scenePage,
              audio ? { ...context, audio } : context,
              !direct,
              observeText ? clip : undefined,
            );
            if (observeText && canvas) {
              const text = await withFrameTimeout(
                scenePage.page.evaluate(measureTextBounds, clip),
              );
              observeText(frame, path, {
                lines: [...text.lines, ...canvas.lines],
                truncated: text.truncated || canvas.truncated,
              });
            }
            if (direct && !titles.length) return png;
            buffers.push({ png: png.toString("base64"), clip });
          } catch (error) {
            throw new Error(
              "Layer " +
                path +
                " (" +
                scene.id +
                "), source frame " +
                context.frame +
                ": " +
                String(error),
              { cause: error },
            );
          }
        }
        compositor ??= await openCompositor(browser, overlays);
        const result = await composite(
          compositor,
          project.width,
          project.height,
          buffers,
          titles,
        );
        if (observeText && result.lines.length) {
          const clip = {
            left: 0,
            top: 0,
            right: project.width,
            bottom: project.height,
          };
          observeText(frame, "$captions", {
            lines: result.lines.map((ink, i) => ({
              ...ink,
              node: i + 1,
              clip,
              source: "canvas" as const,
            })),
            truncated: false,
          });
        }
        return result.png;
      } catch (error) {
        try {
          await releaseScenes();
        } catch (cleanupError) {
          throw new AggregateError(
            [error, cleanupError],
            "Cannot capture frame " +
              frame +
              ": " +
              String(error) +
              ". " +
              String(cleanupError),
          );
        }
        throw new Error(`Cannot capture frame ${frame}: ${String(error)}`, {
          cause: error,
        });
      } finally {
        busy = false;
      }
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await releaseScenes();
      } finally {
        if (!shared) await browser.close();
      }
    },
  };
}
