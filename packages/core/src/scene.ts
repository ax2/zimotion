import type { FrameContext } from "./clock.js";

export interface TypeScriptScene {
  readonly version: 1;
  render(context: FrameContext): void | Promise<void>;
}

export function defineScene(
  render: TypeScriptScene["render"],
): TypeScriptScene {
  return { version: 1, render };
}
