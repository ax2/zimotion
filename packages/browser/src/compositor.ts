import { readFile } from "node:fs/promises";
import type { Browser } from "playwright";
import type { paintCaptions } from "../../core/src/canvas.js";

export type CaptionWindow = Window & { paintCaptions?: typeof paintCaptions };

const root = "http://compositor.zimotion.invalid/";

// This context never navigates to a scene. Its only modules are fixed engine
// files, independent of the project's resource map and its import paths.
export async function openCompositor(browser: Browser, withCaptions: boolean) {
  if (!withCaptions) return browser.newPage();
  const modules = new Map<string, string>([
    [
      "index.js",
      'import {paintCaptions} from "./canvas.js"; window.paintCaptions=paintCaptions;',
    ],
  ]);
  for (const name of ["scene", "layout", "canvas"]) {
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
        () => typeof (window as CaptionWindow).paintCaptions === "function",
      ))
    )
      throw new Error("Could not initialize caption layout");
    return page;
  } catch (error) {
    await page.context().close();
    throw error;
  }
}
