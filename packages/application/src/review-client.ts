import type { DeskData } from "./review-desk.js";
import type { parseReviewNotes } from "./review-notes.js";
import type { renderReviewPlot } from "./review-plot.js";
import type { reviewEditor } from "./review-editor.js";
import type { inspectReview, reviewSignal } from "./review-inspector.js";
import type { SuggestedFrame } from "./suggested-frames.js";

function framePicker(
  data: DeskData,
  get: <T extends HTMLElement = HTMLElement>(id: string) => T,
  select: (index: number) => void,
  describe: typeof reviewSignal,
) {
  const suggestions = data.suggestedFrames;
  if (!suggestions?.length || data.kind !== "quality") return;
  const byFrame = new Map(suggestions.map((s) => [s.frame, s]));
  const reasons: Record<SuggestedFrame["reason"], string> = {
    signal: "检查提示",
    only: "唯一样帧",
    first: "采样起点",
    last: "采样终点",
    shot: "另一镜头",
    variation: "构图变化",
  };
  let picked = new Set(byFrame.keys());
  let frame = data.samples[0]!.frame;
  const host = get("picks"),
    list = get("pickList");
  const toggle = get<HTMLButtonElement>("pickToggle");
  const flags = get<HTMLTextAreaElement>("pickFlags");
  host.hidden = false;
  flags.onclick = flags.onfocus = () => flags.select();

  function update(current: number) {
    frame = current;
    for (const child of list.children)
      child.setAttribute(
        "aria-current",
        String(child.getAttribute("data-frame") === String(frame)),
      );
    const has = picked.has(frame);
    toggle.disabled = !has && picked.size >= 6;
    toggle.textContent = has
      ? "移出本帧"
      : toggle.disabled
        ? "先移出一帧"
        : "加入本帧";
  }
  function render() {
    const frames = [...picked].sort((a, b) => a - b);
    get("pickCount").textContent = frames.length + " / 6";
    flags.value = frames.map((n) => "--frame " + n).join(" ");
    flags.disabled = !frames.length;
    list.replaceChildren();
    for (const n of frames) {
      const i = data.samples.findIndex((s) => s.frame === n);
      const choice = byFrame.get(n);
      const button = document.createElement("button");
      const image = new Image();
      image.alt = "";
      image.loading = "lazy";
      image.src = data.samples[i]!.image;
      button.dataset.frame = String(n);
      const label = document.createElement("span");
      const shot = data.samples[i]!.shot;
      if (!choice) label.textContent = "手动选择";
      else if (choice.reason === "shot") {
        label.className = "shot-id";
        label.textContent = shot;
      } else if (choice.reason === "signal")
        label.textContent = choice.codes
          .filter((c) => c !== "repeated_sample")
          .map(describe)
          .join("、");
      else label.textContent = reasons[choice.reason];
      button.title =
        "第 " +
        n +
        " 帧 · " +
        shot +
        (choice ? " · " + reasons[choice.reason] : " · 手动选择");
      button.append(image, "#" + n, label);
      button.onclick = () => select(i);
      list.append(button);
    }
    update(frame);
  }
  toggle.onclick = () => {
    if (!picked.delete(frame) && picked.size < 6) picked.add(frame);
    render();
  };
  get("pickReset").onclick = () => {
    picked = new Set(byFrame.keys());
    render();
  };
  render();
  return update;
}

export function mountReview(
  parse: typeof parseReviewNotes,
  plot: typeof renderReviewPlot,
  makeEditor: typeof reviewEditor,
  inspect: typeof inspectReview,
  describe: typeof reviewSignal,
) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const data = JSON.parse(get("evidence").textContent!) as DeskData;
  const { samples, gaps, width, height } = data;
  const count = samples.length;
  const compare = data.kind === "review";
  const updatePicker = framePicker(data, get, select, describe);
  const strip = get("strip"),
    scrub = get<HTMLInputElement>("scrub"),
    split = get<HTMLInputElement>("split");
  const work = get("workspace"),
    media = get("media"),
    frame = get("image");
  const old = get<HTMLImageElement>("original"),
    next = get<HTMLImageElement>("revision");
  const modes = Array.from(
    get("modes").querySelectorAll<HTMLButtonElement>("button"),
  );
  const zoom = get<HTMLButtonElement>("zoom"),
    full = get<HTMLButtonElement>("full");
  const toggle = get<HTMLButtonElement>("overlapToggle");
  const boxes = [get("firstBox"), get("secondBox")];
  let markOverlap = false;
  function showOverlap() {
    const current = samples[index]!.frame;
    const pair = data.warnings.find(
      (w) => w.frame === current && w.overlap,
    )?.overlap;
    toggle.hidden = !pair;
    toggle.setAttribute("aria-pressed", String(markOverlap && !!pair));
    boxes.forEach((box, i) => {
      box.hidden = !pair || !markOverlap;
      if (!pair || !markOverlap) return;
      const bounds = i === 0 ? pair.first : pair.second;
      box.style.left = (100 * bounds.left) / width + "%";
      box.style.top = (100 * bounds.top) / height + "%";
      box.style.width = (100 * (bounds.right - bounds.left)) / width + "%";
      box.style.height = (100 * (bounds.bottom - bounds.top)) / height + "%";
    });
  }
  toggle.onclick = () => {
    markOverlap = !markOverlap;
    showOverlap();
  };
  let mode = compare ? "split" : "after";
  let index = 0,
    zoomed = false;
  let timer: number | undefined;

  function notice(text: string) {
    window.clearTimeout(timer);
    get("notice").textContent = text;
    timer = window.setTimeout(() => {
      get("notice").textContent = "";
    }, 4500);
  }
  const pad = (number: number, size = 2) => String(number).padStart(size, "0");
  const time = (n: number) => {
    const ms = Math.round(
      (n * data.fps.denominator * 1000) / data.fps.numerator,
    );
    return (
      pad(Math.floor(ms / 60000)) +
      ":" +
      pad(Math.floor(ms / 1000) % 60) +
      "." +
      pad(ms % 1000, 3)
    );
  };
  get("title").textContent = compare ? "改稿审片" : "画面检查";
  document.title = "ZiMotion · " + get("title").textContent;
  get("subject").textContent = data.subject;
  get("subject").title = data.subject;
  get("coverage").textContent = count + " / " + data.durationFrames + " 帧";
  work.classList.toggle("single", count === 1);
  get("modes").hidden = !compare;
  media.style.setProperty("--ratio", String(height / width));
  frame.style.setProperty("--native-width", width + "px");
  frame.style.setProperty("--native-height", height + "px");
  zoom.onclick = () => {
    zoomed = !zoomed;
    media.classList.toggle("actual", zoomed);
    zoom.setAttribute("aria-pressed", String(zoomed));
    zoom.title = zoomed ? "适应画幅" : "查看原始尺寸";
    zoom.setAttribute("aria-label", zoom.title);
  };
  function fullState() {
    const on =
      document.fullscreenElement === work ||
      work.classList.contains("enlarged");
    full.setAttribute("aria-pressed", String(on));
    full.title = on ? "退出全屏" : "全屏查看";
    full.setAttribute("aria-label", full.title);
  }
  document.addEventListener("fullscreenchange", fullState);
  full.onclick = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    if (work.classList.contains("enlarged")) work.classList.remove("enlarged");
    else {
      try {
        await work.requestFullscreen();
      } catch {
        work.classList.add("enlarged");
      }
    }
    fullState();
  };
  function divider() {
    const amount = Number(split.value);
    frame.style.setProperty("--split", amount + "%");
    split.setAttribute("aria-valuetext", "原稿 " + amount + "%");
    get("sideA").hidden =
      !compare ||
      mode === "after" ||
      mode === "delta" ||
      (mode === "split" && amount < 8);
    get("sideB").hidden =
      !compare || mode === "before" || (mode === "split" && amount > 92);
    get("sideB").textContent = mode === "delta" ? "Δ" : "B";
  }
  split.oninput = divider;
  function display() {
    const s = samples[index]!;
    for (const button of modes)
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    split.hidden = get("wipe").hidden = old.hidden = mode !== "split";
    const empty = mode === "delta" && !s.delta;
    const missing = get("unavailable");
    missing.hidden = !empty;
    missing.textContent = empty ? "本帧像素一致" : "";
    frame.hidden = empty;
    if (!empty) {
      const file =
        mode === "delta"
          ? s.delta!.image
          : mode === "before"
            ? s.before!
            : s.image;
      if (next.getAttribute("src") !== file) next.src = file;
      next.alt = "第 " + s.frame + " 帧 · " + s.shot;
      if (mode === "split" && old.getAttribute("src") !== s.before!)
        old.src = s.before!;
    }
    divider();
  }
  for (const button of modes)
    button.onclick = () => {
      mode = button.dataset.mode!;
      display();
    };
  for (const img of [next, old])
    img.onerror = () => {
      notice("无法打开实测帧，请保留完整的审片目录。");
    };
  const tabs = samples.map((s, i) => {
    const b = document.createElement("button");
    const img = new Image();
    img.alt = "";
    img.loading = "lazy";
    img.src = s.image;
    b.title = "第 " + s.frame + " 帧 · " + s.shot;
    b.setAttribute("aria-label", b.title);
    const label = document.createElement("span");
    label.textContent = pad(s.frame, 4);
    b.append(img, label);
    b.onclick = () => select(i);
    strip.append(b);
    const tick = document.createElement("i");
    tick.classList.toggle(
      "flagged",
      compare
        ? !!s.delta && s.shot !== data.subject
        : data.warnings.some((w) => w.frame === s.frame),
    );
    get("ticks").append(tick);
    return b;
  });
  function followFrame() {
    if (count < 2) return;
    const step =
      tabs[1]!.getBoundingClientRect().left -
      tabs[0]!.getBoundingClientRect().left;
    if (step > 0) {
      const visible = Math.round(strip.clientWidth / step);
      strip.scrollLeft =
        Math.max(0, index - Math.floor((visible - 1) / 2)) * step;
    }
  }
  new ResizeObserver(followFrame).observe(strip);
  scrub.max = String(count - 1);
  scrub.oninput = () => select(Number(scrub.value));
  get("prev").onclick = () => select(index - 1);
  get("next").onclick = () => select(index + 1);
  work.classList.toggle("long-numbers", data.durationFrames > 999999);
  const first = samples[0]!.frame,
    last = samples[count - 1]!.frame;
  get("extent").textContent =
    "已检查 " +
    (count === 1
      ? String(first)
      : last - first + 1 === count
        ? first + "–" + last
        : count + " 个抽样") +
    " 帧";
  const gapsButton = get("gapToggle");
  gapsButton.hidden = !gaps.length;
  get("gaps").textContent =
    "未检查的帧（含首尾）\n" +
    gaps
      .map((g) =>
        g.startFrame + 1 === g.endFrame
          ? String(g.startFrame)
          : g.startFrame + "–" + (g.endFrame - 1),
      )
      .join("、");
  function toggleGaps(on: boolean) {
    gapsButton.setAttribute("aria-expanded", String(on));
    get("gaps").hidden = !on;
  }
  gapsButton.onclick = () => toggleGaps(get("gaps").hidden);
  document.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("footer")) toggleGaps(false);
  });
  const editor = makeEditor(
    data,
    parse,
    get,
    () => index,
    select,
    notice,
    refresh,
    describe,
  );
  get("locate").addEventListener(
    "click",
    () => {
      if (mode === "delta" && !samples[index]!.delta) {
        mode = "after";
        display();
      }
      if (innerWidth < 960) media.scrollIntoView({ block: "center" });
    },
    true,
  );
  function refresh() {
    tabs.forEach((tab, i) =>
      tab.classList.toggle("marked", editor.has(samples[i]!.frame)),
    );
    inspect(data, index, get, editor, select, notice);
  }
  function select(n: number, warning?: number) {
    if (n < 0 || n >= count) return;
    index = n;
    const s = samples[n]!;
    get("frameId").textContent = "第 " + s.frame + " 帧";
    updatePicker?.(s.frame);
    get("time").textContent = time(s.frame);
    get<HTMLButtonElement>("prev").disabled = index === 0;
    get<HTMLButtonElement>("next").disabled = index === count - 1;
    scrub.value = String(index);
    scrub.setAttribute("aria-valuetext", "第 " + s.frame + " 帧");
    get("ordinal").textContent = pad(index + 1) + " / " + pad(count);
    get("head").style.left =
      (count === 1 ? 0 : (100 * index) / (count - 1)) + "%";
    tabs.forEach((tab, i) =>
      tab.setAttribute("aria-current", String(index === i)),
    );
    followFrame();
    display();
    if (warning !== undefined && data.warnings[warning]?.overlap)
      markOverlap = true;
    showOverlap();
    editor.open(warning);
    plot(get("chart"), data, index, select);
    refresh();
  }
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "Escape") {
      toggleGaps(false);
      work.classList.remove("enlarged");
      fullState();
      return;
    }
    if ((e.target as Element).closest("input,textarea,[role=tab],#target"))
      return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      select(index + (e.key === "ArrowLeft" ? -1 : 1));
    }
  });
  const unexpected = compare
    ? samples.findIndex((s) => s.delta && s.shot !== data.subject)
    : -1;
  const issue = compare
    ? -1
    : samples.findIndex((s) => data.warnings.some((w) => w.frame === s.frame));
  select(
    unexpected >= 0 ? unexpected : issue >= 0 ? issue : Math.floor(count / 2),
  );
}
