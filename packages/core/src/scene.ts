import type { FrameContext } from "./clock.js";

export type FrameHandler = (context: FrameContext) => void | Promise<void>;
export type DisposeHandler = () => void | Promise<void>;
export type FrameData = Omit<FrameContext, "random">;
export interface FrameBridge {
  readonly version: 1;
  onFrame(handler: FrameHandler): void;
  setFrame(data: FrameData): Promise<void>;
  getContext(): FrameContext;
  waitUntilReady(): Promise<void>;
  onDispose(handler: DisposeHandler): () => void;
  dispose(): Promise<void>;
}

declare global {
  interface Window {
    readonly zimotion: FrameBridge;
  }
}

export function onDispose(handler: DisposeHandler) {
  return window.zimotion.onDispose(handler);
}

export interface TypeScriptScene {
  readonly version: 1;
  render(context: FrameContext): void | Promise<void>;
}

export function defineScene(
  render: TypeScriptScene["render"],
): TypeScriptScene {
  return { version: 1, render };
}
