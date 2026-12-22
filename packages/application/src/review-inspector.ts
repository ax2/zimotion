import type { DeskData } from "./review-desk.js";
import type { reviewEditor } from "./review-editor.js";

export function reviewSignal(code: string) {
  const titles: Record<string, string> = {
    near_black: "接近全黑",
    near_white: "接近全白",
    transparent: "接近全透明",
    solid_color: "纯色画面",
    repeated_sample: "相邻样本相同",
    seek_mismatch: "逆序画面不一致",
    caption_unchanged: "替换字幕后画面未变",
    text_clipped: "文字被裁切",
    text_revealing: "文字渐显",
    text_unsafe: "文字接近边缘",
    text_small: "文字较小",
    text_overlap: "文字范围重叠",
    text_scan_limit: "文字检查达到上限",
    motion_hold: "连续停留",
    motion_pulse: "单帧突变",
    audio_silence: "数字静音",
    audio_clipping: "混音削波",
  };
  return titles[code] ?? code;
}
export function inspectReview(
  data: DeskData,
  index: number,
  get: <T extends HTMLElement = HTMLElement>(id: string) => T,
  editor: ReturnType<typeof reviewEditor>,
  select: (i: number, warning?: number) => void,
  notice: (text: string) => void,
) {
  const sample = data.samples[index]!;
  const heading = get("heading"),
    summary = get("summary"),
    issues = get("issues"),
    stats = get("stats");
  const sound = get("sound"),
    audioSummary = get("audioSummary"),
    audioIssues = get("audioIssues"),
    wave = get("wave");
  const pct = (v: number) =>
    v === 0 ? "0%" : v < 0.001 ? "< 0.1%" : (100 * v).toFixed(1) + "%";
  const line = (label: string, value: string) => {
    const row = document.createElement("div"),
      k = document.createElement("dt"),
      v = document.createElement("dd");
    k.textContent = label;
    v.textContent = value;
    row.append(k, v);
    stats.append(row);
  };
  const headingCount = (title: string, total: number) => {
    const count = document.createElement("span");
    count.textContent = String(total);
    heading.replaceChildren(document.createTextNode(title), count);
  };
  const item = (
    parent: HTMLElement,
    frame: number,
    title: string,
    warning?: number,
  ) => {
    const button = document.createElement("button"),
      n = document.createElement("span");
    const decision =
      warning === undefined ? undefined : editor.decision(frame, warning);
    button.className = "issue";
    button.classList.toggle(
      "current",
      sample.frame === frame && editor.selected() === warning,
    );
    button.classList.toggle("done", decision === "intentional");
    const pos = data.samples.findIndex((s) => s.frame === frame);
    button.textContent =
      title +
      (decision === "intentional"
        ? " · 符合预期"
        : decision === "revise"
          ? " · 需要修改"
          : "");
    n.textContent = (pos < 0 ? "未抽帧 " : "") + "#" + frame;
    button.append(n);
    button.onclick = () => {
      if (pos < 0) {
        notice(
          "此处没有实测画面。请复查 --start " +
            Math.max(0, frame - 1) +
            " --end " +
            Math.min(data.durationFrames, frame + 2),
        );
        return;
      }
      select(pos, warning);
      if (warning !== undefined) get("noteText").focus({ preventScroll: true });
    };
    parent.append(button);
  };
  issues.replaceChildren();
  stats.replaceChildren();
  audioIssues.replaceChildren();
  wave.replaceChildren();
  summary.classList.remove("alert");
  if (data.kind === "review") {
    const changed = data.samples.filter((s) => s.delta);
    const outside = changed.filter((s) => s.shot !== data.subject);
    headingCount("画面变化", changed.length);
    summary.textContent = outside.length
      ? "目标外有 " + outside.length + " 帧发生变化"
      : changed.length
        ? "变化仅在目标镜头内"
        : "所查画面一致";
    summary.classList.toggle("alert", outside.length > 0);
    const { delta } = sample;
    line("变化像素", pct(delta?.changedRatio ?? 0));
    line("最大通道差", String(delta?.maxChannelDelta ?? 0));
    line(
      "范围",
      delta?.bounds
        ? delta.bounds.width + " × " + delta.bounds.height + " px"
        : "无变化",
    );
    for (const s of outside) item(issues, s.frame, "非目标镜头 · " + s.shot);
  } else {
    const here = data.warnings.filter((w) => w.frame === sample.frame);
    headingCount("复看提示", data.warnings.length);
    summary.textContent = here.length
      ? "本帧有 " + here.length + " 条提示"
      : "本帧没有自动提示";
    summary.classList.toggle("alert", here.length > 0);
    const pair = data.motion?.pairs.find((p) => p.to === sample.frame);
    const peak = data.motion?.peaks.find((p) => p.shot === sample.shot);
    if (data.motion?.pairs.length) {
      line("帧间变化强度", pair ? pct(pair.meanChange) : "无同镜连续帧");
      if (peak) line("本镜实测峰值", peak.from + " → " + peak.to);
    } else if (data.motion && data.samples.length > 1)
      line("帧间变化", "无同镜连续帧");
    line("画幅", data.width + " × " + data.height + " px");
    data.warnings.forEach((warning, i) => {
      if (warning.code.startsWith("audio_")) return;
      item(
        issues,
        warning.frame,
        reviewSignal(warning.code) +
          (warning.layer ? " · " + warning.layer : "") +
          (warning.track ? " · " + warning.track : "") +
          (warning.overlap && warning.overlap.otherLayer !== warning.layer
            ? " / " + warning.overlap.otherLayer
            : ""),
        i,
      );
    });
  }
  const a = data.audio;
  sound.hidden = !a || a.state === "image";
  if (!a || a.state === "image") return;
  audioSummary.classList.remove("alert");
  if (a.state !== "analyzed") {
    audioSummary.textContent = "没有音轨";
    return;
  }
  const bars =
    "after" in a
      ? "waveform" in a.after
        ? a.after.waveform
        : "waveform" in a.before
          ? a.before.waveform
          : []
      : a.waveform;
  for (const v of bars) {
    const bar = document.createElement("i");
    bar.style.height = Math.max(1, Math.sqrt(v) * 100) + "%";
    wave.append(bar);
  }
  if ("verdict" in a) {
    const track =
      a.trackChange === "added"
        ? "新增音轨"
        : a.trackChange === "removed"
          ? "移除音轨"
          : "";
    const status =
      a.verdict === "unchanged"
        ? "混音一致"
        : a.verdict === "target_only"
          ? "声音仅在目标镜头内改变"
          : "目标镜头外有声音变化";
    audioSummary.textContent = track ? track + " · " + status : status;
    audioSummary.classList.toggle("alert", !!track || !!a.unexpectedSamples);
    if (a.firstUnexpected)
      item(audioIssues, a.firstUnexpected.frame, "目标外首次声音变化");
    if (a.first && a.first.frame !== a.firstUnexpected?.frame)
      item(audioIssues, a.first.frame, "首次声音变化");
  } else {
    audioSummary.textContent = a.peakAt
      ? "峰值 " + pct(a.peakBeforeClipping) + " · 第 " + a.peakAt.frame + " 帧"
      : "所查混音为静音";
    audioSummary.classList.toggle("alert", !!a.warnings.length);
    data.warnings.forEach((warning, i) => {
      if (warning.code.startsWith("audio_"))
        item(audioIssues, warning.frame, reviewSignal(warning.code), i);
    });
    if (a.silencesTruncated)
      audioIssues.append("静音共 " + a.silenceCount + " 段，仅列前 16 段。");
  }
}
