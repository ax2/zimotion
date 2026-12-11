import { chromium } from "playwright";
import type { Browser, BrowserContext, Page } from "playwright";
import {
  createProjectTimeline,
  frameRandom,
  parseProject,
} from "../../core/src/index.js";
import type { Project, Scene } from "../../core/src/index.js";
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

async function withFrameTimeout<T>(operation: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(
      () => reject(new Error("Scene frame handler or resource timed out")),
      frameTimeoutMs,
    );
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
  scene: Scene,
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
          "content-security-policy": scenePolicy,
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

export async function createBrowserRenderer(
  input: Project,
  declaredResources: Resources,
  options: { readonly executablePath?: string } = {},
) {
  const project = parseProject(input);
  const timeline = createProjectTimeline(project);
  const resources = new Map(declaredResources);
  const browser = await chromium.launch({
    env: chromiumEnvironment(),
    // Keep the M0 2D raster path consistent between browser workers.
    args: ["--disable-gpu", "--disable-lcd-text"],
    // Use the pinned full Chromium distribution when no explicit local executable is selected.
    ...(options.executablePath
      ? { executablePath: options.executablePath }
      : { channel: "chromium" }),
  });
  let active:
    | { readonly id: string; readonly scenePage: ScenePage }
    | undefined;
  let busy = false;
  let closed = false;

  return {
    chromiumVersion: browser.version(),
    async capture(frame: number): Promise<Buffer> {
      if (closed) throw new Error("Renderer is closed");
      if (busy)
        throw new Error(
          "Use separate renderer instances for concurrent captures",
        );
      busy = true;
      try {
        const { scene, context } = timeline.seek(frame);
        if (active?.id !== scene.id) {
          await active?.scenePage.context.close();
          active = undefined;
          active = {
            id: scene.id,
            scenePage: await openScene(browser, project, scene, resources),
          };
        }
        const { page, errors } = active.scenePage;
        const checkErrors = () => {
          if (errors.length) throw new Error(errors.join("\n"));
        };
        checkErrors();
        const {
          frame: localFrame,
          fpsNumerator,
          fpsDenominator,
          timeSeconds,
          durationFrames,
        } = context;
        await withFrameTimeout(
          page.evaluate((data) => window.zimotion.setFrame(data), {
            frame: localFrame,
            fpsNumerator,
            fpsDenominator,
            timeSeconds,
            durationFrames,
          }),
        );
        checkErrors();
        const screenshot = await page.screenshot({ type: "png" });
        checkErrors();
        return screenshot;
      } catch (error) {
        await active?.scenePage.context.close();
        active = undefined;
        throw new Error(`Cannot capture frame ${frame}: ${String(error)}`, {
          cause: error,
        });
      } finally {
        busy = false;
      }
    },
    async close() {
      closed = true;
      await browser.close();
    },
  };
}
