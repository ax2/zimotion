import type { Look } from "../templates/art/stage.js";

function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function selectionPage(
  title: string,
  looks: readonly { style: Look; name: string }[],
) {
  const heading = escapeText(title);
  const sections = looks
    .map(({ style, name }, i) => {
      const note =
        style === "bloom"
          ? "花瓣逐层舒展，金色花粉从花心散开。"
          : "细看潮头的金线，跟着浪花退到日出时分。";
      return `<section>
      <header><span class="id">0${i + 1} / ${style.toUpperCase()}</span><h2>${name}</h2><p>${note}</p></header>
      <div class="pair">
        <a href="${style}/wide.png"><img width="1880" height="800" src="${style}/wide.png" alt="${name}横版封面"><span>公众号横版 <b>1880 × 800</b></span></a>
        <a href="${style}/square.png"><img width="1080" height="1080" src="${style}/square.png" alt="${name}方版封面"><span>方版 <b>1080 × 1080</b></span></a>
      </div>
      <details>
        <summary>继续创作　<span>查看分镜和源程序</span></summary>
        <nav><a href="${style}/plan.json">分镜方案</a><a href="${style}/project.zim/zimotion.json">输出和参数</a><a href="${style}/project.zim/scenes/program.ts">源程序</a></nav>
        <p>可以把这句话和本页路径发给创作助手</p>
        <blockquote>选择「${name}」。请从 ${style}/project.zim 的 landscape 和 portrait 两种画幅各取第 0、150、330 帧给我看。先检查字和构图，选定后再渲染整片。</blockquote>
        <p>片长 12 秒，每秒 30 帧。短片工程已就绪，视频需单独渲染。复制工程后可修改 scenes/program.ts，原稿留作对照。</p>
      </details>
    </section>`;
    })
    .join("");
  return `<!DOCTYPE html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:">
<title>${heading} · ZiMotion</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f6f4ee;color:#24231f;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:1340px;width:90%;margin:auto;padding:34px 0 68px}
.mast,header,.pair span,nav{display:flex;align-items:baseline;gap:20px;flex-wrap:wrap}
.mast,.pair span{justify-content:space-between}
.mast{border-bottom:2px solid;padding-bottom:14px;color:#39352d}
.mast strong{font:700 22px Georgia,serif;letter-spacing:-.035em}
.mast span,summary span{font-size:14px}
h1,h2{font-family:"Noto Serif CJK SC","Noto Serif SC",SimSun,serif;line-height:1.2}
h1{margin:.54em 0 .25em;font-size:clamp(42px,6.2vw,92px);letter-spacing:.06em;overflow-wrap:anywhere}
h2{font-size:clamp(25px,2.4vw,36px);margin:0}
p,summary span{margin:0;color:#686456}
header{margin:26px 0 21px}
section{border-top:1px solid #aaa596;margin-top:38px}
.id,b{font:500 13px/1.4 ui-monospace,Consolas,monospace;letter-spacing:.06em}
.id{color:#914226}
.pair{display:grid;grid-template-columns:2.35fr 1fr;gap:1.5%}
img{width:100%;height:auto;display:block}
a{color:inherit;text-underline-offset:5px}
a:hover,summary:hover{color:#914226}
.pair a{text-decoration:none}
.pair span{margin-top:8px;font-size:14px;gap:6px}
b{color:#6c635a}
details{margin-top:18px}
summary{cursor:pointer;width:fit-content;font-weight:600}
summary span{font-weight:400}
nav{margin:14px 0 18px}
blockquote{margin:8px 0 20px;padding:12px 20px;background:#ece9df;border-left:2px solid #a75630}
@media(max-width:720px){main{width:92%;padding-top:16px}.pair{grid-template-columns:1fr;gap:24px}.pair a+a{max-width:76%}header{gap:12px}header p{flex-basis:100%}.mast{gap:10px}.id{font-size:12px}}
</style>
<main><div class="mast"><strong>ZiMotion</strong><span>封面与短片选稿</span></div>
<h1>${heading}</h1><p>点击封面打开原图。每个方向都附有一份支持横竖短片与横方封面的工程。</p>
${sections}
</main></html>`;
}
