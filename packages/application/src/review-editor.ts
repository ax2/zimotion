import type { DeskData } from "./review-desk.js";
import type { ReviewNote, parseReviewNotes } from "./review-notes.js";
type Mark = ReviewNote["point"];
type Decision = ReviewNote["decision"];

export function reviewEditor(
  data: DeskData,
  validate: typeof parseReviewNotes,
  get: <T extends HTMLElement = HTMLElement>(id: string) => T,
  current: () => number,
  jump: (index: number, warning?: number) => void,
  notice: (text: string) => void,
  refresh: () => void,
  describe: (code: string) => string,
) {
  const input = get<HTMLInputElement>("input");
  const box = get<HTMLTextAreaElement>("noteText");
  const editor = get<HTMLFormElement>("editor");
  const notes = get("notes"),
    checks = get("checks");
  const locate = get<HTMLButtonElement>("locate");
  const target = get<HTMLButtonElement>("target"),
    pin = get("pin");
  const choices = Array.from(
    editor.querySelectorAll<HTMLButtonElement>("[data-decision]"),
  );
  const tabs = [get("checksTab"), get("notesTab")];
  const sample = () => data.samples[current()]!;
  const key = (n: Pick<ReviewNote, "frame" | "warning">) =>
    n.frame + ":" + (n.warning ?? "-");
  const saved = new Map<string, ReviewNote>();
  const drafts = new Map<string, ReviewNote>();
  let note: ReviewNote = blank();
  let picking = false,
    dirty = false;
  let cursor = { x: 0, y: 0 };

  function blank(warning?: number): ReviewNote {
    const { frame, shot } = sample();
    return {
      frame,
      shot,
      text: "",
      decision: "revise",
      ...(warning !== undefined && { warning }),
    };
  }
  function switchTab(list: boolean) {
    checks.hidden = list;
    notes.hidden = !list;
    tabs.forEach((tab, i) => {
      const on = i === Number(list);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    });
  }
  tabs.forEach((tab, i) => {
    tab.onclick = () => switchTab(i === 1);
    tab.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === "Home" ? 0 : e.key === "End" ? 1 : 1 - i;
      switchTab(next === 1);
      tabs[next]!.focus();
    };
  });
  function listNotes() {
    get("count").textContent = String(saved.size);
    notes.replaceChildren();
    if (!saved.size) {
      notes.textContent = "暂无批注";
      return;
    }
    for (const item of ordered()) {
      const button = document.createElement("button");
      button.className = "entry " + item.decision;
      const head = document.createElement("b");
      head.textContent =
        "第 " +
        item.frame +
        " 帧 · " +
        (item.decision === "revise" ? "需要修改" : "符合预期") +
        (item.warning !== undefined
          ? " · " + describe(data.warnings[item.warning]!.code)
          : "");
      button.append(head, document.createTextNode(item.text));
      button.onclick = () => {
        jump(
          data.samples.findIndex((s) => s.frame === item.frame),
          item.warning,
        );
        box.focus({ preventScroll: true });
      };
      notes.append(button);
    }
  }
  function ordered() {
    return [...saved.values()].sort(
      (a, b) => a.frame - b.frame || (a.warning ?? -1) - (b.warning ?? -1),
    );
  }
  function showPin() {
    pin.hidden = !picking && !note.point;
    target.hidden = !picking;
    locate.setAttribute("aria-pressed", String(picking));
    const p = picking ? cursor : note.point;
    if (p) {
      pin.style.left = ((p.x + 0.5) * 100) / data.width + "%";
      pin.style.top = ((p.y + 0.5) * 100) / data.height + "%";
      target.setAttribute(
        "aria-label",
        "像素 " + p.x + " × " + p.y + "，方向键移动，回车确定",
      );
    }
  }
  function showContext() {
    const wrap = get("context");
    wrap.replaceChildren();
    const clear = (label: string, click: () => void) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.onclick = click;
      wrap.append(btn);
    };
    if (note.warning !== undefined) {
      const issue = data.warnings[note.warning]!;
      clear(
        describe(issue.code) +
          (issue.layer ? " · " + issue.layer : "") +
          " · 返回整帧",
        () => {
          open();
          refresh();
        },
      );
    }
    if (note.point)
      clear("移除定位 · " + note.point.x + ", " + note.point.y, () =>
        setPoint(),
      );
    if (picking) {
      const p = document.createElement("p");
      p.textContent = "点选原图位置，或用方向键移动后按回车。";
      wrap.append(p);
    }
    showPin();
  }
  function updateDraft() {
    const id = key(note),
      prior = saved.get(id) ?? blank(note.warning);
    if (
      note.text === prior.text &&
      note.decision === prior.decision &&
      note.point?.x === prior.point?.x &&
      note.point?.y === prior.point?.y
    )
      drafts.delete(id);
    else drafts.set(id, note);
    removeLabel(id);
  }
  function showDecision() {
    for (const button of choices)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.decision === note.decision),
      );
    box.placeholder =
      note.decision === "revise"
        ? "写下你看到的问题…"
        : "说明为什么保留这一处…";
  }
  function removeLabel(id: string) {
    get("remove").hidden = !saved.has(id) && !drafts.has(id);
    get("remove").textContent = saved.has(id) ? "删除批注" : "放弃草稿";
  }
  function open(warning?: number) {
    const fresh = blank(warning),
      id = key(fresh);
    note = drafts.get(id) ?? saved.get(id) ?? fresh;
    picking = false;
    get("noteTitle").textContent = "第 " + note.frame + " 帧批注";
    removeLabel(id);
    box.value = note.text;
    showDecision();
    showContext();
  }
  function setPoint(point?: Mark) {
    const { point: previous, ...rest } = note;
    note = { ...rest, ...(point && { point }) };
    picking = false;
    updateDraft();
    showContext();
  }
  locate.onclick = () => {
    picking = !picking;
    cursor = note.point
      ? { ...note.point }
      : { x: Math.floor(data.width / 2), y: Math.floor(data.height / 2) };
    showContext();
    if (picking) target.focus({ preventScroll: true });
  };
  target.onclick = (e) => {
    if (e.detail === 0) {
      setPoint(cursor);
      box.focus();
      return;
    }
    const rect = target.getBoundingClientRect();
    setPoint({
      x: Math.min(
        data.width - 1,
        Math.max(
          0,
          Math.floor(((e.clientX - rect.left) * data.width) / rect.width),
        ),
      ),
      y: Math.min(
        data.height - 1,
        Math.max(
          0,
          Math.floor(((e.clientY - rect.top) * data.height) / rect.height),
        ),
      ),
    });
    box.focus({ preventScroll: true });
  };
  target.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      picking = false;
      showContext();
      locate.focus();
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 10 : 1;
    const dx =
      e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
    const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
    cursor.x = Math.max(0, Math.min(data.width - 1, cursor.x + dx));
    cursor.y = Math.max(0, Math.min(data.height - 1, cursor.y + dy));
    showPin();
  };
  for (const button of choices)
    button.onclick = () => {
      note = { ...note, decision: button.dataset.decision as Decision };
      updateDraft();
      showDecision();
    };
  box.oninput = () => {
    note = { ...note, text: box.value };
    updateDraft();
  };
  box.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      editor.requestSubmit();
    }
  };
  const documentFor = (entries: ReviewNote[]) =>
    validate(
      { schemaVersion: 1, reportSha256: data.reportSha256, entries },
      data,
    );
  editor.onsubmit = (e) => {
    e.preventDefault();
    try {
      const checked = documentFor([note]).entries[0]!;
      if (saved.size >= 128 && !saved.has(key(checked)))
        throw new Error("本次最多保存 128 条批注。");
      saved.set(key(checked), checked);
      drafts.delete(key(checked));
      dirty = true;
      open(checked.warning);
      listNotes();
      refresh();
      notice("已保存在本页，关闭前请导出批注。");
    } catch (error) {
      notice(String(error));
      box.focus();
    }
  };
  get("remove").onclick = () => {
    const id = key(note);
    if (saved.has(id) && !window.confirm("删除这条批注？")) return;
    if (saved.delete(id)) dirty = saved.size > 0;
    drafts.delete(id);
    open(note.warning);
    listNotes();
    refresh();
    notice("已移除。");
  };
  get("save").onclick = () => {
    if (drafts.size) {
      const draft = drafts.values().next().value!;
      jump(
        data.samples.findIndex((s) => s.frame === draft.frame),
        draft.warning,
      );
      box.focus();
      notice("第 " + draft.frame + " 帧有未保存的内容，请先保存或放弃。");
      return;
    }
    if (!saved.size) {
      notice("先保存一条批注，再导出。");
      box.focus();
      return;
    }
    const bytes = JSON.stringify(documentFor(ordered()), null, 2) + "\n";
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      "zimotion-notes-" + data.reportSha256.slice(0, 10) + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    dirty = false;
    notice("已请求下载，请确认批注文件已保存。");
  };
  get("load").onclick = () => {
    input.value = "";
    input.click();
  };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 512 * 1024)
        throw new TypeError("批注文件不能超过 512 KiB。");
      const loaded = validate(JSON.parse(await file.text()), data);
      if (
        (saved.size || drafts.size) &&
        !window.confirm("用文件里的批注替换本页所有批注和草稿？")
      )
        return;
      drafts.clear();
      saved.clear();
      loaded.entries.forEach((n) => saved.set(key(n), n));
      dirty = false;
      listNotes();
      switchTab(true);
      const first = ordered()[0]!;
      jump(
        data.samples.findIndex((s) => s.frame === first.frame),
        first.warning,
      );
      notice("已导入 " + saved.size + " 条批注。");
    } catch (error) {
      notice(
        error instanceof SyntaxError
          ? "无法读取批注，请检查 JSON 文件。"
          : String(error),
      );
    }
  };
  window.addEventListener("beforeunload", (e) => {
    if (dirty || drafts.size) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  listNotes();
  return {
    open,
    has: (frame: number) => [...saved.values()].some((n) => n.frame === frame),
    decision: (frame: number, warning: number) =>
      saved.get(key({ frame, warning }))?.decision,
    selected: () => note.warning,
  };
}
