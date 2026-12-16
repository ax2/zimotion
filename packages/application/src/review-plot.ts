import type { DeskData } from "./review-desk.js";

// The graph uses the visible neighborhood of inspected frames. Never join
// unobserved gaps or bridge shots when graphing within-shot motion.
export function renderReviewPlot(
  node: HTMLElement,
  data: DeskData,
  index: number,
  select: (index: number) => void,
) {
  node.replaceChildren();
  const { samples, motion } = data;
  const comparison = data.kind === "review";
  if (samples.length < 2 || (!comparison && !motion?.pairs.length)) return;
  const first = Math.max(0, Math.min(index - 3, samples.length - 8));
  const window = samples.slice(first, first + 8);
  const x = (i: number) => 50 + (310 * i) / (window.length - 1);
  const y = (value: number) => 146 - 132 * value;
  function svg<K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | number>,
  ) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }
  const chart = svg("svg", {
    viewBox: "0 0 380 180",
    role: "img",
    "aria-label": comparison
      ? "所选区间的变化像素占比"
      : "所选区间的同镜头帧间变化强度",
  });
  node.append(chart);
  chart.append(
    svg("path", { d: "M50 14V146H360", stroke: "#747781", fill: "none" }),
  );
  function label(atX: number, atY: number, value: string, anchor = "middle") {
    const text = svg("text", { x: atX, y: atY, "text-anchor": anchor });
    text.textContent = value;
    chart.append(text);
  }
  for (let i = 0; i <= 5; i++) {
    const pos = y(i / 5);
    chart.append(svg("path", { d: "M46 " + pos + "h4", stroke: "#747781" }));
    label(38, pos + 5, i * 20 + "%", "end");
  }
  const values = window.map((s) =>
    comparison
      ? (s.delta?.changedRatio ?? 0)
      : motion?.pairs.find((p) => p.to === s.frame)?.meanChange,
  );
  const current = x(index - first);
  let path = "",
    left = 0;
  for (const [i, value] of values.entries()) {
    if (value === undefined) continue;
    const now = x(i);
    if (!path) left = now;
    path += (path ? "L" : "M") + now + " " + y(value);
    if (
      values[i + 1] === undefined ||
      window[i]!.frame + 1 !== window[i + 1]!.frame
    ) {
      chart.append(
        svg("path", {
          d: path + "L" + now + " 146L" + left + " 146Z",
          fill: "currentColor",
          "fill-opacity": 0.12,
        }),
        svg("path", {
          d: path,
          stroke: "currentColor",
          "stroke-width": 2,
          fill: "none",
        }),
      );
      path = "";
    }
  }
  chart.append(
    svg("path", {
      d: "M" + current + " 10V150",
      stroke: "#eceef1",
      "stroke-width": 1.5,
      "stroke-dasharray": "4 4",
    }),
  );
  const step = Math.ceil(
    (Math.max(...window.map((s) => String(s.frame).length), 4) * 8.6) /
      (x(1) - x(0)),
  );
  for (const [i, s] of window.entries()) {
    const pos = x(i),
      value = values[i];
    const number = String(s.frame).padStart(4, "0");
    chart.append(svg("path", { d: "M" + pos + " 146v5", stroke: "#747781" }));
    if (number.length > 10) {
      if (i === index - first) label(205, 169, number);
    } else if (!((i + first - index) % step)) {
      label(Math.min(pos, 376 - number.length * 4.3), 169, number);
    }
    if (value !== undefined)
      chart.append(
        svg("circle", {
          cx: pos,
          cy: y(value),
          r: i + first === index ? 4.6 : 3.4,
          fill: "currentColor",
        }),
      );
    const width = x(1) - x(0);
    const area = svg("rect", {
      x: pos - width / 2,
      y: 4,
      width,
      height: 170,
      fill: "transparent",
      cursor: "pointer",
    });
    const title = svg("title", {});
    title.textContent =
      "第 " +
      s.frame +
      " 帧" +
      (value === undefined ? "" : " · " + (100 * value).toFixed(2) + "%");
    area.append(title);
    area.addEventListener("click", () => select(first + i));
    chart.append(area);
  }
}
