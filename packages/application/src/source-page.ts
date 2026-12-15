import type { FileDetail, SourceChange, SourceRow } from "./source-lines.js";

const css = `*{box-sizing:border-box}
:root{color-scheme:dark;--ink:#f2f3f3;--soft:#a7afbb;--line:#30343c;--accent:#9ce8cf;--paper:#15181e;--pink:#ff9e99;--mono:ui-monospace,"Cascadia Mono",Consolas,monospace}
body{margin:0;background:#0e1014;color:var(--ink);font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif}
body>header,main,footer{width:min(1184px,93%);margin:auto}
a{color:inherit;text-decoration:none}
a:hover,summary:hover{color:var(--accent)}
a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
header{padding:32px 0 24px}
.brand{display:flex;align-items:center;gap:12px;font-size:18px;font-weight:720;letter-spacing:-.5px}
.brand:before{content:"";height:16px;width:9px;border-left:5px solid var(--accent);border-right:5px solid var(--accent);transform:skew(-25deg);margin-left:4px}
.brand small{margin-left:auto;font-size:13px;color:var(--soft);font-weight:450;letter-spacing:.08em}
h1{font-weight:620;letter-spacing:-.03em;margin:36px 0 4px;font-size:clamp(31px,4vw,48px);line-height:1.3}
p{margin:6px 0;color:var(--soft)}
header summary{color:#c4cdda;word-spacing:3px}
summary{cursor:pointer;padding:10px 0}
code,.stats,.numbers,.sha{font-family:var(--mono)}
.sha,code{overflow-wrap:anywhere}
.sha{font-size:13px;color:var(--soft)}
.versions{margin-top:16px}
.versions code{color:var(--accent)}
main{display:grid;grid-template-columns:minmax(198px,24%) minmax(0,1fr);gap:24px;align-items:start;padding:26px 0 60px;border-top:1px solid var(--line)}
aside{position:sticky;top:18px;max-height:calc(100vh - 36px);overflow:auto}
h2{font-size:16px;margin:0;letter-spacing:.01em}
aside h2{padding-bottom:12px}
nav a{display:block;padding:12px 6px;border-top:1px solid var(--line)}
nav a:hover{background:#191d24}
nav code{display:block;font-size:14px}
.meta{font-size:13px;color:var(--soft)}
.stats{font-size:13px;margin-left:auto;white-space:nowrap}
.plus{color:var(--accent)}.minus{color:var(--pink)}.notice{color:#ffcf88}
article{margin:0 0 20px;scroll-margin-top:16px;border-radius:12px;border:1px solid var(--line);overflow:hidden;background:var(--paper)}
article:target{border-color:var(--accent)}
.file{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;padding:15px 18px;background:#1b1f26}
.file h2{font-size:15px;min-width:0}
article .meta{padding:6px 18px}
.hash{padding:0 18px 4px;border-top:1px solid var(--line)}
.hash[open]{padding-bottom:16px}
.row{display:grid;grid-template-columns:4.5ch 4.5ch 2ch minmax(0,1fr);gap:1ch;padding:1px 10px 1px 4px;font:13px/1.7 var(--mono)}
.row code{white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2;unicode-bidi:isolate}
.row .numbers{text-align:right;user-select:none;color:#949eae;font-size:12px}
.row b{text-align:center;user-select:none}
.row.add{background:#13322e;color:#c0f4e4}
.row.remove{background:#382126;color:#ffd2cd}
.row.same{color:#c1c7d0}
.row i{font-style:normal;font-size:11px;margin-left:6px;color:#b5bcc7;border:1px solid #58636b;border-radius:3px;padding:0 3px}
mark{background:#f0bd72;color:#291805}
.context>summary{padding:7px 18px;background:#20262f;color:#acbbd0;font-size:13px}
.aside-note{font-size:13px;padding:12px 6px}
.digest{padding:12px 18px}
footer{display:flex;gap:24px;align-items:baseline;border-top:1px solid var(--line);padding:18px 0 36px;font-size:13px}
footer a{margin-left:auto;white-space:nowrap}
@media(max-width:800px){main{grid-template-columns:minmax(0,1fr);gap:14px}aside{position:static;max-height:none}header{padding-top:20px}.row{font-size:12px;gap:3px;padding-right:6px}.brand small{font-size:11px}.file{padding:12px}}
@media print{body{background:white;color:black}main{display:block}aside,.context>summary,footer a{display:none}.row,.row.same,.row.remove,.row.add,.sha,.meta,p,.file,.notice,.plus,.minus{color:black;background:white}article{background:white}.row{break-inside:avoid}}`;

function display(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/gu,
      (ch) =>
        "<mark>U+" +
        ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") +
        "</mark>",
    );
}
function row({ line, type, before, after }: SourceRow) {
  const end = line.endsWith("\r\n")
    ? "CRLF"
    : line.endsWith("\r")
      ? "CR"
      : line.endsWith("\n")
        ? ""
        : "无换行";
  const body = display(line.replace(/[\r\n]+$/u, ""));
  const symbol = type === "add" ? "+" : type === "remove" ? "−" : " ";
  return `<div class="row ${type}"><span class="numbers">${before ?? ""}</span><span class="numbers">${after ?? ""}</span><b>${symbol}</b><code dir="ltr">${body}${end ? "<i>" + end + "</i>" : ""}</code></div>`;
}
function changes(rows: SourceRow[]) {
  let content = "";
  for (let i = 0; i < rows.length; ) {
    if (rows[i]!.type !== "same") {
      content += row(rows[i++]!);
      continue;
    }
    let j = i + 1;
    while (j < rows.length && rows[j]!.type === "same") j++;
    if (j - i <= 8) content += rows.slice(i, j).map(row).join("");
    else {
      const start = i === 0 ? i : i + 3,
        stop = j === rows.length ? j : j - 3;
      content += rows.slice(i, start).map(row).join("");
      content += `<details class="context"><summary>${stop - start} 行未改动</summary>${rows.slice(start, stop).map(row).join("")}</details>`;
      content += rows.slice(stop, j).map(row).join("");
    }
    i = j;
  }
  return content;
}
function stats(detail: FileDetail) {
  if (detail.mode === "digest") return '<span class="notice">仅摘要</span>';
  return `<span class="stats"><span class="plus">+${detail.insertions}</span>　<span class="minus">−${detail.deletions}</span></span>`;
}

const labels = { added: "新增", modified: "修改", removed: "移除" };
const reasons = {
  resource: "素材、许可证或非场景文本",
  size: "文件超过 128 KiB",
  encoding: "非 UTF-8 文本",
  budget: "超过报告的文本或行数上限",
};
function hashes(name: string, file: SourceChange["before"]) {
  return file
    ? `<div class="sha">${name}　${file.bytes} B　${file.sha256}</div>`
    : "";
}

export function sourcePage(
  base: string,
  revision: string,
  files: readonly SourceChange[],
  rows: SourceRow[][],
) {
  const nav = files
    .map(
      (file, i) =>
        `<a href="#file-${i}"><code>${display(file.path)}</code><span class="meta">${labels[file.status]}　</span>${stats(file.detail)}</a>`,
    )
    .join("");
  const cards = files
    .map((file, i) => {
      const { detail } = file;
      const contents =
        detail.mode === "digest"
          ? `<p class="digest notice">${reasons[detail.reason]}。请单独核对原文件。</p>`
          : (detail.mode === "block"
              ? '<p class="digest notice">大范围改写，按整段增删显示。</p>'
              : "") + changes(rows[i]!);
      return `<article id="file-${i}"><div class="file"><span class="meta">${labels[file.status]}</span><h2><code>${display(file.path)}</code></h2>${stats(detail)}</div>${contents}<details class="hash"><summary>文件大小与 SHA-256</summary>${hashes("原稿", file.before)}${hashes("改稿", file.after)}</details></article>`;
    })
    .join("");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>源码对比 · ZiMotion</title><style>${css}</style></head>
  <body id="top"><header><div class="brand">ZiMotion<small>离线审阅　/　未执行场景</small></div>
  <h1>${files.length ? "源码对比" : "活动文件一致"}</h1>
  <p>${files.length ? "请先核对代码、素材与许可变动，再决定是否渲染。" : "这两份工程的活动依赖逐字节相同。"}</p>
  <details class="versions"><summary>原稿 <code>${base.slice(0, 12)}</code>　→　改稿 <code>${revision.slice(0, 12)}</code></summary>
  <div class="sha">原稿　${base}</div><div class="sha">改稿　${revision}</div></details></header>
  <main><aside><h2>变更文件　${files.length}</h2><nav aria-label="变更文件">${nav}</nav>
  ${files.length ? '<p class="aside-note">左侧两列依次为原稿与改稿行号。<br>+ 表示新增，− 表示删除。<br>部分不可见字符用码点标出。</p>' : ""}</aside>
  <section>${cards || "<p>没有需要对比的变更。</p>"}</section></main>
  <footer><p>仅比较活动依赖及随附许可。请妥善保存含源码的本地报告。静态检查无法保证执行安全。</p><a href="#top">回到顶部 ↑</a></footer></body></html>`;
}
