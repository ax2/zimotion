import type { Clip } from "../../core/src/index.js";

export interface TextBounds {
  source: "dom" | "canvas";
  node: number;
  /** First draw of this exact string on the same canvas in this frame. */
  repeatOf?: number;
  fontSize: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  clip: Clip;
  clipped?: boolean;
  revealing?: boolean;
}
export type TextPoint = readonly [number, number];

/** Geometry and line grouping used only during measurement. */
export interface MeasuredText extends TextBounds {
  readonly corners?: readonly TextPoint[];
  readonly flow?: number;
}

export function reportBounds(line: MeasuredText): TextBounds {
  if (!line.corners && line.flow === undefined) return line;
  const { corners, flow, ...bounds } = line;
  return bounds;
}

export type TextObserver = (
  frame: number,
  layer: string,
  result: ReturnType<typeof measureTextBounds>,
) => void;

// Runs inside the scene page. Keep all runtime dependencies local.
export function measureTextBounds(clip: Clip) {
  const lines: MeasuredText[] = [];
  // CSS Overflow 3 §3.3. With a visible HTML root the body's overflow is
  // applied to the viewport. A body with only fixed children can be 0px tall.
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const propagate =
    root.overflowX === "visible" &&
    root.overflowY === "visible" &&
    root.contain === "none" &&
    body.contain === "none";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const flows = new WeakMap<Node, number>();
  const range = document.createRange();
  let node = 0;
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (++node > 4096) return { lines, truncated: true };
    const element = text.parentElement;
    if (
      !element ||
      !text.textContent?.trim() ||
      element.closest("script,style,template,canvas")
    )
      continue;
    const style = getComputedStyle(element);
    if (
      style.visibility !== "visible" ||
      !element.checkVisibility({
        opacityProperty: true,
        contentVisibilityAuto: true,
      })
    )
      continue;
    const bounds = {
      left: clip.left * innerWidth,
      right: clip.right * innerWidth,
      top: clip.top * innerHeight,
      bottom: clip.bottom * innerHeight,
    };
    for (
      let parent: Element | null = element;
      parent;
      parent = parent.parentElement
    ) {
      const css = getComputedStyle(parent);
      if (
        parent === document.documentElement ||
        (parent === document.body && propagate) ||
        css.display === "inline" ||
        css.display === "contents" ||
        (css.overflowX === "visible" && css.overflowY === "visible")
      )
        continue;
      const box = parent.getBoundingClientRect();
      if (css.overflowX !== "visible") {
        const x = box.left + parent.clientLeft;
        bounds.left = Math.max(bounds.left, x);
        bounds.right = Math.min(bounds.right, x + parent.clientWidth);
      }
      if (css.overflowY !== "visible") {
        const y = box.top + parent.clientTop;
        bounds.top = Math.max(bounds.top, y);
        bounds.bottom = Math.min(bounds.bottom, y + parent.clientHeight);
      }
    }
    // An explicit line break splits a label into sibling text nodes. Treat
    // those lines like a soft wrap, retaining their individual diagnostic IDs.
    const br = text.previousSibling;
    const flow =
      br instanceof HTMLBRElement &&
      br.previousSibling &&
      !/flex|grid|contents/u.test(style.display)
        ? (flows.get(br.previousSibling) ?? node)
        : node;
    flows.set(text, flow);
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      if (lines.length >= 512) return { lines, truncated: true };
      const { left, top, right, bottom } = rect;
      lines.push({
        source: "dom",
        node,
        ...(flow !== node && { flow }),
        fontSize: parseFloat(style.fontSize),
        left,
        top,
        right,
        bottom,
        clip: bounds,
      });
    }
  }
  return { lines, truncated: false };
}
