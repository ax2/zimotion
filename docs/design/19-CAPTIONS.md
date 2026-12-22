# 字幕轨、逐词时序和文字排版

同一份工程可直接叠加字幕，也可以把字幕当作程序的数据。音频、字幕与全局帧使用同一时基。摄像机、剪辑和场景内部的局部时间各自独立。

## 给一份现成的工程加字幕

把以下 UTF-8 文本保存为 `spoken.vtt`，注意标题下的空行。替换为自己的字幕和时间即可。演示中的行从第 0.100 秒持续到第 1.100 秒，两个意群在第 0.500 秒交替。

```vtt
WEBVTT

00:00.100 --> 00:01.100
把每一束光，<00:00.500>交给时间。
```

```sh
pnpm zimotion init idea.zim --template program
pnpm zimotion caption-import idea.zim spoken.vtt spoken.zim --id narration --language zh-Hans
pnpm zimotion check spoken.zim
pnpm zimotion inspect spoken.zim --frame 15
pnpm zimotion snapshot spoken.zim still.png --variant wide --frame 13
pnpm zimotion quality spoken.zim review --variant portrait --verify-seek
pnpm zimotion produce spoken.zim delivery --variant portrait --render --workers 2 --wait
pnpm zimotion caption-export spoken.zim timed.vtt --id narration
pnpm zimotion caption-export spoken.zim plain.srt --id narration
```

导入创建新目录，保留原工程。默认 `overlay` 会将活动字幕一次性画在所有图层之上。横、方、竖的布局按实际输出独立计算，图片与视频都能看见。字幕不必为每个镜头拆分。在 30 fps 下，例子对应 [3,33)，第 15 帧开始第二个意群，第 33 帧不再显示。若需要无字幕封面，可以从原件出图，或改用下一节的程序控制。

`preview` 和 `quality` 的离线页会显示当前轨和当前词。正文中的高亮供核对时序，自动叠加默认使用整句。质量报告里的 `captions` 记录逐轨抽到的条目和带时间的词数。视频会尽量补抽未覆盖字幕、词界和出入点，最多新增 16 帧，总计不超过 48 帧。单图维持原选帧，手动指定的 `--frame` 始终保留。未被抽到的内容要另外检查。文字遮挡、翻译和语速需由人审阅。

## 换字后画面是否跟着变化

对自己绘制字幕的场景，建议在改稿后运行以下检查。尤其留意最后一句、转场附近和翻译后的字幕。

```powershell
node scripts/zimotion.mjs quality spoken.zim output/check --variant film --verify-captions --verify-seek
```

换用当前工程的视频输出名。选择 `--verify-captions` 后，对每条采样时有活动字幕的 `scene` 轨，ZiMotion 单独在内存里替换文字并复渲命中帧，保留原有时点、空白和词分段。不会改写工程、真实预览图和字幕文件。每条命中的轨道增加一次独立渲染，耗时与取样量有关。单张图片和自动叠加的 `overlay` 轨不参与。未开启时没有额外渲染和字段。

报告 `captionChecks` 里的 `track` 是轨道名，`frames` 为检查过的帧，`unchangedFrames` 是换字后整张画面像素相同的帧。空列表表示没有适用轨道。收到 `caption_unchanged` 提示时，在离线审片页定位对应帧和轨道，检查是否把字幕写死、被遮罩挡住或只用时点驱动图形。用 `frame.captions.cues` 获取当前文字，淡出处理后再画要读的字幕。可用 `evidence` 交接有提示的**原始画面**。

像素有变化仍需看实际文字是否正确、是否可读。按长度或进度绘制的画面可能故意不变。若乱序验证失败，应先排查场景状态。SDK 和 MCP 的 `quality` 选项名为 `verifyCaptions`。见 [ADR-077](../adr/077-caption-response.md)。

## 让程序响应每个词

```sh
pnpm zimotion caption-import idea.zim spoken.vtt custom.zim --id narration --mode scene --language zh-Hans
```

打开新目录中的 `scenes/main.ts`。以下是一份可独立编译的场景程序，演示活动词怎样驱动排印和进度条。可以替换整个绘制函数，也可以只把读取当前词的逻辑移入自己的场景。

```ts
import { defineCanvas, fitText } from "/@zimotion/v1/canvas.js";

export default defineCanvas((c, { captions, view, output }) => {
  const { width, height, safe, short } = view;
  c.fillStyle = "#151825";
  c.fillRect(0, 0, width, height);
  if (output?.kind === "image") return;
  const cue = captions?.cues.find((item) => item.track === "narration");
  if (!cue) return;
  const unit = cue.word ?? cue;
  const progress = (unit.frame + 1) / unit.durationFrames;
  c.fillStyle = "#f7eee1";
  fitText(c, unit.text.trim(), safe, {
    family: "sans-serif", weight: 700, min: 16,
    max: Math.round(short * 0.15), maxLines: 2, wrap: "balanced",
  });
  c.fillStyle = "#53edc2";
  c.fillRect(safe.x, height * 0.78, safe.width * progress, short * 0.012);
});
```

```sh
pnpm zimotion preview custom.zim preview --variant portrait --frame 3 --frame 14 --frame 15 --frame 32 --frame 33
```

用 `captions.globalFrame` 得到全局帧号，`cue.frame` 和 `cue.word.frame` 分别从这条字幕和当前词的起点计数。还可以访问 `cue.word.before`、`text`、`after`。原文没有逐词时间时，`word` 缺省。HTML 在 `window.zimotion.onFrame` 中得到相同对象，展示用户内容时写入 `textContent`。在有字幕的工程中，即便当前是空档，`captions` 仍存在且 `cues` 为空数组。

封面标题、数据标注和字幕可共用 `/@zimotion/v1/canvas.js`。用 `measureTextBlock(c, text, box, style)` 取字号与行坐标，不改变像素。用 `fitText` 实际绘制。短句可选 `wrap: "balanced"` 减少行长悬殊，超过搜索预算时恢复逐行填充。用 `paintCaptions(c, cues, style)` 指定文字框、字号、字体、前景和衬底，得到绘制后的各行字形边界。自定义字体请先[导入并等待加载](15-MEDIA.md)。自动叠加使用系统字体，跨机器交付前要检查缺字和字宽。

## 交换约束

- v2 工程可有 1–16 轨，每轨 1–10000 条。轨 ID 唯一，按轨分别导入同一工程的下一份副本。同轨不得重叠，不同轨可以同帧活动。每条使用全局半开区间，必须有文字。可选的 `words` 为 2–512 个含起始帧和文字的片段。包含空格和标点，拼接结果须与整句相同。第一段从整句的首帧开始，不允许切开组合字符。
- 单文件上限 4 MiB。支持 UTF-8、可选 BOM、换行和空行分隔的普通字幕。SRT 要有数字编号和 `时:分:秒,毫秒`。WebVTT 要有文件头，毫秒用点号分隔，小时为零可省略。接受文字、行内时间、基本转义、注释和条目标识，导入后只保留纯文本和时间。WebVTT 字面上的 & 应写为 `&amp;`。样式、定位和富文本标签不在支持范围。无自动转写、翻译或配音。
- 每个时间点独立量化至最近一帧，中点向上，不能表示的时间或相同帧内多个边界会报错。导出按工程帧重新换算毫秒。SRT 不保留词内时间，查看 `wordTimingsOmitted`。输出为独立字幕文件，MP4 中的自动字幕已绘入图像。
- 使用本地有权使用的文本。工作区内的 MCP 工具为 `zimotion_caption_import` 和 `zimotion_caption_export`。Application v1 对应 `importCaptions` 和 `exportCaptions`。两种接口都支持传入 `baseSha256` 指定原始工程版本，CLI 用 `--base-sha256`。导入导出不执行场景。编写或替换程序后，先审阅再运行。

[工程定义](../../packages/core/src/project-v2.schema.json) · [时间与交换决定](../adr/040-caption-tracks.md) · [排版决定](../adr/041-text-layout.md) · [端到端检查](../../tests/captions-render.test.mjs)
