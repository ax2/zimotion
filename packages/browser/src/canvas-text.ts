import type { Clip } from "../../core/src/index.js";
import type { FrameData } from "./bridge.js";
import type { MeasuredText } from "./text-bounds.js";

// Serialized by Playwright. A scene may attach its canvas only after drawing.
export async function captureCanvasText({
  data,
  clip,
}: {
  data: FrameData;
  clip: Clip;
}) {
  const prototype = CanvasRenderingContext2D.prototype;
  const { fillText, strokeText } = prototype;
  if (
    !["fillText", "strokeText"].every(
      (key) => Object.getOwnPropertyDescriptor(prototype, key)?.writable,
    )
  ) {
    await window.zimotion.setFrame(data);
    return { lines: [], truncated: true };
  }
  const draws: {
    canvas: HTMLCanvasElement;
    box: MeasuredText;
    verticalX: number;
    verticalY: number;
  }[] = [];
  // Match fill and outline passes locally. Neither text nor its digest
  // crosses the page boundary.
  const seen = new WeakMap<HTMLCanvasElement, Map<string, number>>();
  let truncated = false;
  function wrap(method: typeof fillText, stroke: boolean) {
    return function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof fillText>
    ) {
      method.apply(this, args);
      const [text, x, y, maxWidth] = args;
      if (
        !this.globalAlpha ||
        typeof text !== "string" ||
        !text.trim() ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        (maxWidth !== undefined && !(maxWidth > 0))
      )
        return;
      if (draws.length >= 512) {
        truncated = true;
        return;
      }
      const metrics = this.measureText(text);
      const scale =
        maxWidth !== undefined && metrics.width > maxWidth
          ? maxWidth / metrics.width
          : 1;
      const pad = stroke ? this.lineWidth / 2 : 0;
      const left = x - metrics.actualBoundingBoxLeft * scale - pad;
      const right = x + metrics.actualBoundingBoxRight * scale + pad;
      const top = y - metrics.actualBoundingBoxAscent - pad;
      const bottom = y + metrics.actualBoundingBoxDescent + pad;
      const matrix = this.getTransform();
      const corners = [
        matrix.transformPoint({ x: left, y: top }),
        matrix.transformPoint({ x: right, y: top }),
        matrix.transformPoint({ x: right, y: bottom }),
        matrix.transformPoint({ x: left, y: bottom }),
      ];
      const xs = corners.map((point) => point.x);
      const ys = corners.map((point) => point.y);
      const fontSize = Number(
        /(?:^|\s)([\d.]+)px\b/u.exec(this.font)?.[1] ??
          metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent,
      );
      let labels = seen.get(this.canvas);
      if (!labels) {
        labels = new Map();
        seen.set(this.canvas, labels);
      }
      const repeatOf = labels.get(text);
      const node = draws.length + 1;
      if (repeatOf === undefined) labels.set(text, node);
      draws.push({
        canvas: this.canvas,
        box: {
          source: "canvas",
          node,
          ...(repeatOf !== undefined && { repeatOf }),
          fontSize,
          left: Math.min(...xs),
          right: Math.max(...xs),
          top: Math.min(...ys),
          bottom: Math.max(...ys),
          ...((matrix.b || matrix.c) && {
            corners: corners.map(({ x, y }) => [x, y] as const),
          }),
          clip,
        },
        verticalX: matrix.c,
        verticalY: matrix.d,
      });
    };
  }
  try {
    prototype.fillText = wrap(fillText, false);
    prototype.strokeText = wrap(strokeText, true);
    await window.zimotion.setFrame(data);
  } finally {
    prototype.fillText = fillText;
    prototype.strokeText = strokeText;
  }
  const lines: MeasuredText[] = [];
  for (const { canvas, box, verticalX, verticalY } of draws) {
    if (
      !canvas.isConnected ||
      !canvas.width ||
      !canvas.height ||
      !canvas.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
        contentVisibilityAuto: true,
      })
    )
      continue;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const css = getComputedStyle(canvas);
    const px = (value: string) => parseFloat(value) || 0;
    const ratioX = rect.width / (canvas.offsetWidth || rect.width);
    const ratioY = rect.height / (canvas.offsetHeight || rect.height);
    const x = rect.left + (canvas.clientLeft + px(css.paddingLeft)) * ratioX;
    const y = rect.top + (canvas.clientTop + px(css.paddingTop)) * ratioY;
    const width =
      (canvas.clientWidth - px(css.paddingLeft) - px(css.paddingRight)) *
      ratioX;
    const height =
      (canvas.clientHeight - px(css.paddingTop) - px(css.paddingBottom)) *
      ratioY;
    const sx = width / canvas.width,
      sy = height / canvas.height;
    if (sx <= 0 || sy <= 0 || box.right <= box.left || box.bottom <= box.top)
      continue;
    lines.push({
      ...box,
      left: x + box.left * sx,
      right: x + box.right * sx,
      top: y + box.top * sy,
      bottom: y + box.bottom * sy,
      ...(box.corners && {
        corners: box.corners.map(([u, v]) => [x + u * sx, y + v * sy] as const),
      }),
      fontSize: box.fontSize * Math.hypot(verticalX * sx, verticalY * sy),
      clip: {
        left: Math.max(clip.left * innerWidth, x),
        top: Math.max(clip.top * innerHeight, y),
        right: Math.min(clip.right * innerWidth, x + width),
        bottom: Math.min(clip.bottom * innerHeight, y + height),
      },
    });
  }
  return { lines, truncated };
}
