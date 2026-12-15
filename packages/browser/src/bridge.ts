import type { FrameContext } from "../../core/src/clock.js";

import type {
  FrameData,
  FrameHandler,
  DisposeHandler,
  FrameBridge,
} from "../../core/src/scene.js";
export type { FrameData } from "../../core/src/scene.js";

// Runs before scene code in the browser. Every dependency enters via arguments or browser APIs.
export function installBridge(
  randomAtFrame: (frame: number, seed: string) => number,
) {
  const unavailable = (name: string) => () => {
    throw new Error(
      `ZiMotion frame rendering: ${name} is unavailable; use FrameContext`,
    );
  };
  const NativeDate = Date;
  window.Date = new Proxy(NativeDate, {
    apply: unavailable("Date()"),
    construct(target, args, newTarget) {
      if (args.length === 0) unavailable("new Date()")();
      return Reflect.construct(target, args, newTarget);
    },
    get(target, property, receiver) {
      if (property === "now") return unavailable("Date.now()");
      return Reflect.get(target, property, receiver);
    },
  });
  Math.random = unavailable("Math.random()");
  Object.defineProperty(window, "setTimeout", {
    value: unavailable("setTimeout()"),
  });
  Object.defineProperty(window, "setInterval", {
    value: unavailable("setInterval()"),
  });
  window.requestAnimationFrame = unavailable("requestAnimationFrame()");
  window.requestIdleCallback = unavailable("requestIdleCallback()");
  performance.now = unavailable("performance.now()");
  crypto.getRandomValues = unavailable("crypto.getRandomValues()");
  crypto.randomUUID = unavailable("crypto.randomUUID()");

  const handlers: FrameHandler[] = [];
  let current: FrameContext | undefined;
  const cleanup = new Set<DisposeHandler>();
  let disposed = false;
  const ensureOpen = () => {
    if (disposed) throw new Error("Scene has been disposed");
  };

  function checkAnimationsAndMedia() {
    if (document.getAnimations().length > 0) {
      throw new Error(
        "Uncontrolled CSS or Web Animations; update styles in onFrame()",
      );
    }
    if (document.querySelector("video, audio")) {
      throw new Error(
        "Video and audio elements are outside the M0 frame bridge",
      );
    }
  }

  async function waitUntilReady() {
    // Force layout before awaiting fonts and inspecting newly applied CSS animations.
    document.documentElement.getBoundingClientRect();
    checkAnimationsAndMedia();
    await document.fonts.ready;
    for (const face of document.fonts) {
      if (face.status === "error")
        throw new Error(`Font failed to load: ${face.family}`);
    }
    await Promise.all(Array.from(document.images, (img) => img.decode()));
    checkAnimationsAndMedia();
  }

  Object.defineProperty(window, "zimotion", {
    value: Object.freeze({
      version: 1 as const,
      onDispose(handler: DisposeHandler) {
        ensureOpen();
        if (typeof handler !== "function")
          throw new TypeError("Expected a cleanup handler");
        cleanup.add(handler);
        return () => {
          cleanup.delete(handler);
        };
      },
      async dispose() {
        if (disposed) return;
        disposed = true;
        handlers.length = 0;
        const closing = [...cleanup].reverse();
        cleanup.clear();
        const failures: unknown[] = [];
        for (const callback of closing) {
          try {
            await callback();
          } catch (error) {
            failures.push(error);
          }
        }
        current = undefined;
        if (failures.length)
          throw new AggregateError(
            failures,
            "Scene cleanup failed: " + failures.map(String).join(", "),
          );
      },
      onFrame(handler: FrameHandler) {
        ensureOpen();
        if (current)
          throw new Error("Register frame handlers before the first frame");
        handlers.push(handler);
      },
      async setFrame(data: FrameData) {
        ensureOpen();
        current = Object.freeze({
          ...data,
          ...(data.inputs && { inputs: Object.freeze(data.inputs) }),
          ...(data.captions && {
            captions: Object.freeze({
              ...data.captions,
              cues: Object.freeze(
                data.captions.cues.map((cue) =>
                  Object.freeze({
                    ...cue,
                    ...(cue.word && { word: Object.freeze(cue.word) }),
                  }),
                ),
              ),
            }),
          }),
          ...(data.audio && {
            audio: Object.freeze({
              ...data.audio,
              cues: Object.freeze(
                data.audio.cues.map((cue) => Object.freeze(cue)),
              ),
            }),
          }),
          ...(data.output && { output: Object.freeze(data.output) }),
          random: (seed: string) => randomAtFrame(data.frame, seed),
        });
        for (const handler of handlers) await handler(current);
        await waitUntilReady();
      },
      getContext() {
        if (!current) throw new Error("No frame has been set");
        return current;
      },
      waitUntilReady,
    } satisfies FrameBridge),
  });
}
