import type { InputControl, InputControls } from "../../core/src/controls.js";
import type { ProgramInputs, ProjectOutput } from "../../core/src/clock.js";
import type { TuningFrame, TuningModel } from "./tune.js";

function byId<T extends HTMLElement = HTMLElement>(id: string) {
  const element = document.getElementById(id);
  if (!element) throw new Error("Missing element " + id);
  return element as T;
}
const button = (id: string) => byId<HTMLButtonElement>(id);
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  return item;
}
function input(type: string) {
  const control = element("input");
  control.type = type;
  control.autocomplete = "off";
  return control;
}
function fill(slider: HTMLInputElement) {
  const start = Number(slider.min),
    width = Number(slider.max) - start;
  const ratio = width > 0 ? (slider.valueAsNumber - start) / width : 0;
  slider.style.setProperty(
    "--fraction",
    Math.min(100, Math.max(0, 100 * ratio)) + "%",
  );
}

const dataButton = button("data"),
  saveButton = button("png"),
  resetButton = button("reset"),
  retry = button("retry"),
  expand = button("expand");
const variants = byId("variants"),
  screen = byId("screen"),
  picture = byId<HTMLImageElement>("picture");
const frameInput = byId<HTMLInputElement>("frame"),
  slider = byId<HTMLInputElement>("scrub"),
  prev = button("prev"),
  next = button("next");
type Value = ProgramInputs[string];

function infer(value: Value): InputControl {
  return {
    type:
      typeof value === "number"
        ? "number"
        : typeof value === "boolean"
          ? "toggle"
          : "text",
  };
}
function sectionControls(
  values: ProgramInputs,
  controls: InputControls,
  update: (key: string, value: Value, error?: string) => void,
) {
  const root = byId("controls");
  root.replaceChildren();
  const groups = new Map<string, HTMLElement>();
  function group(name: string) {
    const existing = groups.get(name);
    if (existing) return existing;
    const section = element("section");
    if (name) section.append(element("h2", name));
    root.append(section);
    groups.set(name, section);
    return section;
  }
  for (const [key, value] of Object.entries(values)) {
    const control = Object.hasOwn(controls, key)
      ? controls[key]!
      : infer(value);
    const panel = element("div");
    group(control.group ?? "").append(panel);
    panel.className = "param";
    panel.dataset.input = key;
    const title = control.label ?? key;
    const label = element("label", title);
    label.htmlFor = "param-" + key;
    label.title = key;
    const row = element("div");
    row.className = "row";
    row.append(label);
    panel.append(row);
    const id = label.htmlFor;
    function attach<T extends HTMLElement>(node: T) {
      node.id = id;
      if (control.hint) node.setAttribute("aria-describedby", "hint-" + key);
      return node;
    }
    const issue = element("p");
    issue.id = "issue-" + key;
    issue.hidden = true;
    issue.className = "issue";
    function set(field: HTMLElement, value: Value, error?: string) {
      if (error) {
        field.setAttribute("aria-invalid", "true");
        field.setAttribute("aria-errormessage", issue.id);
      } else {
        field.removeAttribute("aria-invalid");
        field.removeAttribute("aria-errormessage");
      }
      issue.hidden = !error;
      issue.textContent = error ?? "";
      update(key, value, error ? title + " · " + error : undefined);
    }
    switch (control.type) {
      case "toggle": {
        const check = attach(input("checkbox"));
        check.setAttribute("role", "switch");
        check.checked = value === true;
        check.oninput = () => set(check, check.checked);
        row.append(check);
        break;
      }
      case "text": {
        const field = attach(element("textarea"));
        field.rows = Math.min(4, String(value).split("\n").length);
        field.value = String(value);
        field.oninput = () => {
          const n = [...field.value].length,
            min = control.minLength ?? 0,
            max = control.maxLength ?? 4096;
          set(
            field,
            field.value,
            n < min || n > max
              ? "请输入 " + min + "–" + max + " 个字符"
              : undefined,
          );
        };
        panel.append(field);
        break;
      }
      case "color": {
        const swatch = element("div");
        swatch.className = "swatch";
        const picker = input("color"),
          hex = attach(input("text"));
        picker.setAttribute("aria-label", title + "选色器");
        hex.value = picker.value = String(value);
        hex.spellcheck = false;
        picker.oninput = () => {
          hex.value = picker.value;
          set(hex, hex.value);
        };
        hex.oninput = () => {
          const valid = /^#[0-9a-f]{6}$/iu.test(hex.value);
          if (valid) picker.value = hex.value;
          set(hex, hex.value, valid ? undefined : "请输入 #RRGGBB 颜色值");
        };
        swatch.append(picker, hex);
        panel.append(swatch);
        break;
      }
      case "select": {
        const field = attach(element("select"));
        control.options.forEach((item, i) => {
          const option = element("option", item.label);
          option.value = String(i);
          option.selected = value === item.value;
          field.append(option);
        });
        field.onchange = () =>
          set(field, control.options[field.selectedIndex]!.value);
        panel.append(field);
        break;
      }
      case "number":
      case "range": {
        const number = attach(input("number"));
        const track = control.type === "range" ? input("range") : undefined;
        for (const field of track ? [number, track] : [number]) {
          if (control.min !== undefined) field.min = String(control.min);
          if (control.max !== undefined) field.max = String(control.max);
          field.step = String(control.step ?? "any");
          field.value = String(value);
        }
        number.required = true;
        row.append(number);
        if (track) {
          track.setAttribute("aria-label", title + "滑杆");
          track.oninput = () => {
            number.value = track.value;
            fill(track);
            set(number, track.valueAsNumber);
          };
          fill(track);
          panel.append(track);
        }
        number.oninput = () => {
          const v = number.valueAsNumber;
          const problem = !Number.isFinite(v)
            ? "请输入数字"
            : number.validity.rangeUnderflow
              ? "下限为 " + control.min
              : number.validity.rangeOverflow
                ? "上限为 " + control.max
                : number.validity.stepMismatch
                  ? "步长为 " + control.step
                  : undefined;
          if (track && !problem) {
            track.value = number.value;
            fill(track);
          }
          set(number, v, problem);
        };
        break;
      }
    }
    panel.append(issue);
    if (control.hint) {
      const hint = element("p", control.hint);
      hint.id = "hint-" + key;
      panel.append(hint);
    }
  }
  if (!groups.size) root.append(element("p", "当前工程没有声明输入。"));
}

function outputButton(spec: ProjectOutput | undefined) {
  const item = element("button");
  const label = spec?.id ?? "原画幅";
  if (spec) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg"),
      rect = document.createElementNS(ns, "rect");
    svg.setAttribute("viewBox", "0 0 36 32");
    svg.setAttribute("aria-hidden", "true");
    const w =
      spec.width === spec.height ? 27 : spec.width > spec.height ? 33 : 21;
    const h =
      spec.width === spec.height ? 24 : spec.width > spec.height ? 19 : 28;
    for (const [key, value] of Object.entries({
      x: (36 - w) / 2,
      y: (32 - h) / 2,
      width: w,
      height: h,
      rx: 1.5,
    }))
      rect.setAttribute(key, String(value));
    svg.append(rect);
    item.append(svg);
    item.title =
      label +
      " · " +
      spec.width +
      " × " +
      spec.height +
      " · " +
      (spec.kind === "image" ? "图片" : "视频");
  }
  item.append(label);
  variants.append(item);
  return item;
}

function status(
  state: "busy" | "error" | "ready",
  message: string,
  canRetry = false,
) {
  const current = state === "ready";
  dataButton.disabled = saveButton.disabled = !current;
  screen.setAttribute("aria-busy", String(state === "busy"));
  document.body.dataset.state = state;
  byId("status").textContent = message;
  const problem = byId("problem");
  problem.hidden = state !== "error";
  problem.textContent = state === "error" ? message : "";
  if (state === "error") problem.scrollTop = 0;
  retry.hidden = !canRetry;
}
function download(url: string, filename: string) {
  const link = element("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}
function tune(model: TuningModel) {
  document.title = model.name + " · ZiMotion";
  byId("name").textContent = model.name;
  byId("name").title = model.name + " · " + model.baseSha256;
  const last = model.durationFrames - 1;
  const fps = model.fps.numerator / model.fps.denominator;
  byId("end").textContent = "/ " + last;
  byId("fps").textContent = Number(fps.toFixed(3)) + " fps";
  byId("fps").title = model.fps.numerator + " / " + model.fps.denominator;
  frameInput.max = slider.max = String(last);
  frameInput.style.width =
    Math.max(5.35, String(last).length * 0.91 + 1.5) + "rem";
  frameInput.disabled = slider.disabled = last === 0;
  let draft: Record<string, Value> = { ...model.inputs };
  let frame = model.frame,
    variant = model.variant;
  const errors = new Map<string, string>();
  let revision = 0,
    working = false;
  let queued: { revision: number; data: TuningFrame } | undefined;
  let timer: number | undefined;
  let imageUrl: string | undefined;
  const fileRoot = "zimotion-" + model.baseSha256.slice(0, 12);
  const visible = new Map<string, HTMLButtonElement>();
  function setFrame(n: number) {
    errors.delete("#frame");
    frameInput.removeAttribute("aria-invalid");
    frame = Math.min(last, Math.max(0, n));
    slider.value = frameInput.value = String(frame);
    fill(slider);
    prev.disabled = !frame;
    next.disabled = frame === last;
  }
  function setVariant(id?: string) {
    variant = id;
    for (const [name, b] of visible)
      b.setAttribute("aria-pressed", String(name === (variant ?? "")));
    const spec = model.outputs.find((s) => s.id === id) ?? model;
    byId("size").textContent = spec.width + " × " + spec.height;
  }
  function showControls() {
    sectionControls(draft, model.controls, (key, value, warning) => {
      draft[key] = value;
      if (warning) errors.set(key, warning);
      else errors.delete(key);
      schedule(155);
    });
  }
  async function render() {
    if (working || !queued) return;
    const request = queued;
    queued = undefined;
    working = true;
    let pending: string | undefined;
    try {
      const response = await fetch("frame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request.data),
      });
      if (request.revision !== revision) {
        await response.body?.cancel();
        return;
      }
      if (!response.ok) {
        const failure = (await response.json()) as { message?: string };
        throw new Error(failure.message || "画面生成失败");
      }
      const blob = await response.blob();
      if (blob.type !== "image/png") throw new Error("预览响应不是 PNG");
      pending = URL.createObjectURL(blob);
      const decoded = new Image();
      decoded.src = pending;
      await decoded.decode();
      if (request.revision !== revision) return;
      const spec =
        model.outputs.find((item) => item.id === request.data.variant) ?? model;
      if (
        decoded.naturalWidth !== spec.width ||
        decoded.naturalHeight !== spec.height
      )
        throw new Error("预览尺寸有误");
      const old = imageUrl;
      imageUrl = pending;
      pending = undefined;
      picture.src = imageUrl;
      picture.alt = (variant ?? model.name) + " · 第 " + frame + " 帧";
      picture.hidden = false;
      if (old) URL.revokeObjectURL(old);
      status("ready", "已更新");
    } catch (error) {
      if (request.revision === revision) {
        picture.hidden = true;
        const text = error instanceof Error ? error.message : "渲染失败";
        status(
          "error",
          error instanceof TypeError
            ? "本机会话未连接，请重新运行 tune。"
            : text.slice(0, 450),
          true,
        );
      }
    } finally {
      if (pending) URL.revokeObjectURL(pending);
      working = false;
      if (queued) void render();
    }
  }
  // Coalesce bursts and serialize renders. Never allow a returned older
  // image to be downloaded under the name or values of the next request.
  function schedule(delay = 0) {
    revision++;
    queued = undefined;
    clearTimeout(timer);
    if (errors.size) {
      picture.hidden = true;
      status("error", errors.values().next().value!);
      return;
    }
    status("busy", "正在更新");
    timer = window.setTimeout(() => {
      const data: TuningFrame = {
        schemaVersion: 1,
        inputs: { ...draft },
        frame,
        ...(variant !== undefined && { variant }),
      };
      queued = { revision, data };
      void render();
    }, delay);
  }
  retry.onclick = () => schedule();
  resetButton.disabled = !Object.keys(model.defaults).length;
  resetButton.onclick = () => {
    draft = { ...model.defaults };
    errors.clear();
    setFrame(frame);
    showControls();
    schedule();
  };
  dataButton.onclick = () => {
    if (dataButton.disabled) return;
    const dataUrl = URL.createObjectURL(
      new Blob([JSON.stringify(draft, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    download(dataUrl, fileRoot + ".json");
    window.setTimeout(() => URL.revokeObjectURL(dataUrl), 5000);
  };
  saveButton.onclick = () => {
    if (imageUrl && !saveButton.disabled)
      download(
        imageUrl,
        fileRoot + (variant ? "-" + variant : "") + "-" + frame + ".png",
      );
  };
  function seek(n: number, delay = 0) {
    setFrame(n);
    schedule(delay);
  }
  for (const spec of model.outputs.length ? model.outputs : [undefined]) {
    const item = outputButton(spec);
    visible.set(spec?.id ?? "", item);
    item.onclick = () => {
      if (variant === spec?.id) return;
      setVariant(spec?.id);
      picture.hidden = true;
      seek(spec?.frame ?? 0);
    };
  }
  prev.onclick = () => seek(frame - 1);
  next.onclick = () => seek(frame + 1);
  frameInput.oninput = () => {
    const value = frameInput.valueAsNumber;
    if (!Number.isSafeInteger(value) || value < 0 || value > last) {
      frameInput.setAttribute("aria-invalid", "true");
      errors.set("#frame", "请输入 0–" + last + " 之间的整数帧");
      schedule();
      return;
    }
    if (value !== frame || errors.has("#frame")) seek(value, 120);
  };
  frameInput.onkeydown = (event) => {
    if (event.key === "Enter") frameInput.blur();
    if (event.key === "Escape") {
      if (errors.has("#frame")) seek(frame);
      frameInput.blur();
    }
  };
  slider.oninput = () => seek(slider.valueAsNumber, 80);
  const marks = byId("ticks");
  function ticks() {
    const interval = Math.max(
      1,
      Math.ceil(last / Math.max(1, Math.floor(marks.clientWidth / 11))),
    );
    const count = Math.ceil(last / interval);
    const items = Array.from({ length: count + 1 }, (_, i) => {
      const tick = element("i");
      if (i % 5 === 0 || i === count) tick.className = "major";
      return tick;
    });
    marks.replaceChildren(...items);
  }
  new ResizeObserver(ticks).observe(marks);
  showControls();
  setFrame(frame);
  setVariant(variant);
  visible
    .get(variant ?? "")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  schedule();
}
function toggle() {
  const big = document.body.classList.toggle("expanded");
  expand.setAttribute("aria-pressed", String(big));
  expand.setAttribute(
    "aria-label",
    (expand.title = big ? "收起画面" : "展开画面"),
  );
}
expand.onclick = toggle;
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("expanded"))
    toggle();
});
async function start() {
  try {
    const res = await fetch("model.json");
    if (!res.ok) throw new Error("无法读取工程参数");
    tune((await res.json()) as TuningModel);
  } catch {
    status("error", "无法读取工程，请检查本机会话。", true);
    retry.onclick = () => location.reload();
  }
}
void start();
