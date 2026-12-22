# 从原文到有声工程

ZiMotion 把文字策划、配音、视觉程序和正式渲染分开，方便作者换声音、保留稿件或只改一段动画。模型自行选择表现形式。例如在“将这段内容做成未来风格的口播视频”的任务中，先解释原文中的因果关系，再设计读者需要看见的变化。题材、构图、配色与镜头内容均由作者决定。

## 内置模型

可为 `direct` 和 `draft` 加上 `--usage` 查看每次请求的[返回用量和耗时](32-PROVIDER-USAGE.md)。未知值记为 null。

从仓库运行 `pnpm build`。下面的 PowerShell 命令使用调用者选择的支持结构化输出的 OpenAI Responses 模型。仅在有权发送材料和使用账号额度时设置 `OPENAI_API_KEY` 并执行。模型名由调用者设置。每次选择新目录。

```powershell
node scripts/zimotion.mjs direct article.txt output/film --instruction "做成未来风格的中文口播视频，普通话用 zh-CN。让普通读者看懂关键变化。" --model $model --speech windows
```

1. 内置模型只接收创作要求、所选原文、保留项和格式约束。完整的 `story.json` 含原文和引句，分享前检查内容。请自行核对语义、数字、单位和引用依据。
2. Windows 合成器按 `script.language` 匹配已安装的语音，逐句生成音频。需要 Windows PowerShell 5.1、系统语音和本地 FFmpeg。用 `--voice` 指定同语言的语音显示名。文字按纯文本传入，不接受语音标记。合成器留出的尾部纯零样本最多保留 180 毫秒。请在分发前确认许可并标明合成语音。
3. `timed.zim` 固化声音、字幕和时间。第二次模型请求只带创作要求、方向、标题、逐句文案、镜头意图和帧区间、输出规格、已选场景源码和安装版本的 SDK。不会自动发送文章、引用、音轨、其他文件或用户凭证。用户写进文案、创作要求或程序中的信息也将随选定内容发出。
4. `draft.zim` 是已静态检查的待审程序。仅授权模型修改场景，执行前检查代码，特别是 HTML 中的活动脚本。默认不会额外请求模型。断网、拒绝或编译失败时复用已完成的稿件与校时工程，不覆盖原件。

省略 `--speech windows` 可只调用一次编导模型，审完稿再用其他声音。程序入口默认 TS，`--template page` 改用 HTML。正片默认 1920 × 1080、30 fps。支持偶数宽高 2–8192 和 1–120 fps 的整数或分数，如 `--width 1080 --height 1920 --fps 30000/1001`。同时生成横封面 `wide` 与方封面 `square` 的输出声明，程序可独立排版。正式出片前请在目标尺寸复核。

## 给编导与视觉作者分别选模型

在自己的账号里选好支持结构化输出的两个模型，将其名称分别赋给 `$writer` 与 `$artist`。下面的命令允许发送原文、生成脚本与视觉程序，还明确允许一次额外的编译纠错。最多三个请求，均可能计费。

```powershell
node scripts/zimotion.mjs direct article.txt output/film-v2 --instruction "将这段内容做成未来风格的中文口播视频，用 zh-CN。让画面呈现原文的推理过程。" --model $writer --speech windows --program-model $artist --repair-once --usage
```

`--model` 写口播稿，`--program-model` 读实测时间和所选素材写程序。省略后者时两步使用相同模型。只要脚本时去掉配音和程序选项。HTML 仍可选择程序模型，不能启用 TypeScript 纠错。

程序请求可持续到 6 分钟。只有收到模型的完整结果且通过校验后才写成新工程。若连接中断，先查账号用量，再用已保存的稿件与校时工程[接着创作](34-LIVE-AUTHORING.md)。不要重跑已完成的配音。画面应使用真实活动字幕，避免复制某一句到源文件里。核对留白、片尾与[换字响应](19-CAPTIONS.md#换字后画面是否跟着变化)。

启用 `--repair-once` 后，若程序未能通过编译且符合[纠错条件](17-ASSISTED-AUTHORING.md#只纠正一次编译错误)，仅由程序模型再处理报错文件。成功时 `draft.repair.issues` 记录初次错误位置。原文、稿件、配音和未报错的文件不会被另外发送。已写入程序或指令的内容会随它们发出。再次失败时保留 `story.json` 和 `timed.zim`，可接着走下方的外部创作流程。SDK 通过 `directStory` 的 `production.repairOnce` 选择该行为。

## 用外部 Agent 编导

以下步骤不依赖内置模型或 AI Key。原文为本地 UTF-8 .txt 或 .md，最多 24,000 个字符。可选 `--verbatim` 锁定全文顺序和标点，允许在分句边界省去空白。改写模式允许节选和重组。每个 `--keep` 都必须是原文中有且在单句中完整读出的文字。

```powershell
node scripts/zimotion.mjs story article.txt --instruction "让观众看见间距的变化" --keep "12厘米"
```

创作助手将返回的 `request` 原样保留，遵循 `instructions` 和 `responseSchema` 写出 script，组合成如下 [Story v1](../../packages/application/src/story-v1.schema.json) 文件。示例只说明格式，实际原文由用户提供。

```json
{
  "schemaVersion": 1,
  "request": {
    "source": "两块木板相距12厘米。移开其中一块，缝隙变宽。",
    "instruction": "让观众看见间距的变化",
    "keep": ["12厘米"]
  },
  "script": {
    "title": "打开缝隙",
    "language": "zh-CN",
    "direction": "用俯拍和光带的宽度讲清两块木板的关系。",
    "segments": [
      { "id": "gap", "quote": "两块木板相距12厘米。", "narration": "两块木板相距12厘米。", "visual": "木纹暗部中出现两条清晰边界，标线跨越两板。" },
      { "id": "open", "quote": "移开其中一块，缝隙变宽。", "narration": "移开一块，缝隙就变宽了。", "visual": "保留左侧木板，右侧平移。标线淡去，日光从中间铺开。" }
    ]
  }
}
```

每稿 1–48 句，每句最多 180 个字符。短句通常更适合字幕。ID 使用字母开头的短英文标识，可包含数字、短划线和下划线。每句引用必须来自原文连续区间。校验器会查找口播句中未出现在引文里的数字，无法判定单位、中文数词、语义或引文是否足以支持结论。逐字模式的每句必须等于引文。

## 录音和程序交接

```powershell
node scripts/zimotion.mjs narrate story.json timed.zim --speech clips --clip first.wav --clip second.wav --source "作者录音" --license "作者授权本项目使用"
node scripts/zimotion.mjs context timed.zim --file scenes/main.ts --story story.json --instruction "按镜头说明设计连续运动，封面单独构图" --module canvas --module dynamics
node scripts/zimotion.mjs revise timed.zim changes.json draft.zim
$comparison = node scripts/zimotion.mjs diff timed.zim draft.zim output/diff.html | ConvertFrom-Json
$comparison.path
```

`clips` 按句指定 48 kHz PCM16 单声道或双声道 WAV，必须提供真实来源和授权。Windows 本机合成可改用 `--speech windows`。每段最多 64 MiB，总长最多 5 分钟。单声道复制到左右，逐段拼接，按累计采样定位最近的切镜帧并向上覆盖尾音。无逐词时间时只提供逐句时序。录音内容和口播文案是否一致需要听审。镜头区间使用全局帧，左闭右开，`frame.captions.cues[0].frame` 是本句的局部帧。

将 `context` 的 `baseSha256` 和完整新文件写入 [改稿 v1](../../packages/application/src/revision-v1.schema.json) 供 `revise` 使用。可参照[完整文件改稿示例](17-ASSISTED-AUTHORING.md#用外部助手直接提交)。要用内置模型写第二步，可改用 `draft timed.zim draft.zim --model $model --story story.json --file scenes/main.ts --instruction "按稿件设计视觉程序"`。传入 `--story` 时会检查当前口播轨的语言、句子、镜头 ID 和帧区间。所有模型输出均需审查。

## 换配音后保留原动作

重新校时会改变每句的起止帧、总时长和代表帧。连续运动可按当前句的 `cue.frame / Math.max(1, cue.durationFrames - 1)` 插值。若已有按帧绘制的动作，希望复用原有关键姿态，在 TypeScript 或 HTML 模块里用 `createCueMap` 将当前句映回设计稿。下面的两句原本依次是 40 帧和 50 帧，横线表示动作位置。

```ts
import { createCueMap } from "/@zimotion/v1/clock.js";
import { defineCanvas, paintCaptions } from "/@zimotion/v1/canvas.js";

const designAt = createCueMap([0, 40, 90]);
export default defineCanvas((ctx, { captions, output, view }) => {
  const { width, height } = view;
  const cue = captions?.cues.find((item) => item.track === "speech");
  const still = output?.kind === "image";
  const f = still ? 60 : cue ? designAt(cue) : 0;
  ctx.fillStyle = "#082935";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#ffe39b";
  const y = output?.id === "square" ? 0.42 : 0.5;
  ctx.fillRect(width * 0.1, height * y, width * (0.1 + 0.7 * f / 89), 6);
  if (!still && cue?.mode === "scene") paintCaptions(ctx, [cue]);
});
```

一次创建时传**原设计**的起点和各句的独占终点，严格递增。每次传入同一轨当前的字幕。按从零开始的句序匹配，首尾对应，取最近的整数帧，等距时向后取。只有一帧时取起点。长句可能重帧，短句会跳帧。多轨、空档和封面由作者决定。不要把映射值传给实际声音或字幕。只用输出 ID、类别和尺寸决定封面构图。

换配音时用同一稿件再次运行 `narrate`，将已审查的场景文件通过 `revise` 写到**新**校时工程的副本。核对新工程中的依赖、输入和素材。增删或调换句子时先重做对应关系，旧程序不会被自动转换。用 `sdk --module clock` 查阅[帧边界格式](../../packages/core/src/cue-map-v1.schema.json)。见[设计决定](../adr/081-cue-map.md)和[双入口实图测试](../../tests/story-render.test.mjs)。

## 核对与交付

先查看 `$comparison.path` 指向的源码差异及未展开的文件。通过 `direct` 得到草稿时，用其实际目录中的 `timed.zim` 和 `draft.zim` 做同样的比较。确认可信后将 `revisionSha256` 用于后续命令。任何一步失败都先检查诊断，源码变化后重新审查。

```powershell
$reviewedSha = $comparison.revisionSha256
node scripts/zimotion.mjs quality draft.zim output/review --variant film --audio --motion --verify-seek --base-sha256 $reviewedSha
node scripts/zimotion.mjs produce draft.zim output/proofs --base-sha256 $reviewedSha --check-proofs
node scripts/zimotion.mjs caption-export draft.zim output/voice.srt --id speech --base-sha256 $reviewedSha
$run = node scripts/zimotion.mjs produce draft.zim output/delivery --base-sha256 $reviewedSha --check-proofs --render --workers 2 --wait | ConvertFrom-Json
# 查看 $run.page 和各项作业，再准备面向观众的目录
node scripts/zimotion.mjs handoff draft.zim $run.report output/viewer --report-sha256 $run.reportSha256
```

检查语音重音、字幕遮挡、事实准确度、画面针对性、不同画幅的重排和成片解码结果。校时稿可以预览，但它只代表时间与声音。审片抽样不能保证其余每一帧的效果。背景声、自动识别已有录音、逐词强制对齐、口型和真人生成另行处理。

交给作者继续编辑时，见[可编辑交付](33-HANDOFF.md)。显式附上 `--story story.json` 才会包含完整原文并提供逐句定位。

## SDK 和 MCP

- Application v1 提供 `prepareStory`、`createStory`、`parseStory`、`narrateStory`、`directStory`、`createRecordingProvider`、`createWindowsSpeechProvider`。自定义 `SpeechProvider.speak` 只接收当前段 ID、序号、语言和口播文本，返回 48 kHz PCM16 WAV。内置 `createOpenAIStoryProvider` 和 `createOpenAIProgramProvider` 可独立选模型。
- `zimotion_story` 读取用户指定工作区文件，返回编导约束和包含原文的请求。`zimotion_narrate` 与 `zimotion_context` 接受 `story` 对象或工作区文件路径。每个录音路径也须在工作区内。用 `zimotion_revise` 提交源程序，经审查后调用 `zimotion_quality` 与 `zimotion_produce`。后台作业通过 `zimotion_jobs` 查询。MCP 不调用在线模型。宿主可能转交工具结果。
- [架构决策](../adr/065-narrated-programs.md) · [校验与交接测试](../../tests/story.test.mjs) · [实际渲染与解码](../../tests/story-render.test.mjs)
