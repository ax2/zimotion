import type { FrameContext } from "../../core/src/clock.js";

export type FrameData = Omit<FrameContext, "random">;
type FrameHandler = (context: FrameContext) => void | Promise<void>;

declare global {
  interface Window {
    zimotion: {
      readonly version: 1;
      onFrame(handler: FrameHandler): void;
      setFrame(data: FrameData): Promise<void>;
      getContext(): FrameContext;
      waitUntilReady(): Promise<void>;
    };
  }
}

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
      onFrame(handler: FrameHandler) {
        if (current)
          throw new Error("Register frame handlers before the first frame");
        handlers.push(handler);
      },
      async setFrame(data: FrameData) {
        current = Object.freeze({
          ...data,
          ...(data.inputs && { inputs: Object.freeze(data.inputs) }),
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
    }),
  });
}
