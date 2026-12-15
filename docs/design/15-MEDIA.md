# 用本地素材创作，让画面跟随声音

图片、字体、数据和录音先导入工程。在 TypeScript 或 HTML 中决定如何排版、着色、绘制和运动。声音在全局时间轴上混合，场景通过帧上下文读取混音结果。所有命令均可离线使用，无需模型凭证。

## 不用外部素材，先试声画同步

创建 [program 工程](14-PROGRAM-AUTHORING.md)，将下面的 `audio` 加入 `zimotion.json` 根对象。需要至少 61 帧。第一段扫频给主动作一个起点，第二段短噪声偏向右侧。两者可同时发声。

```json
{
  "audio": [
    {
      "id": "arrival", "startFrame": 36, "endFrame": 61,
      "source": {"kind": "tone", "frequency": 392, "endFrequency": 98},
      "gain": 0.28, "fadeInFrames": 1, "fadeOutFrames": 21
    },
    {
      "id": "air", "startFrame": 36, "endFrame": 44,
      "source": {"kind": "noise", "seed": "wind-1"},
      "gain": 0.05, "pan": 0.6, "fadeInFrames": 1, "fadeOutFrames": 7
    }
  ]
}
```

```sh
pnpm zimotion check idea.zim
pnpm zimotion inspect idea.zim --frame 37
pnpm zimotion mix idea.zim output/review.wav --start 25 --end 61
pnpm zimotion produce idea.zim output/delivery --variant portrait --render --workers 2 --wait
```

- `check` 返回每个片段的全局帧与采样边界。区间包含开始帧，不包含结束帧。第 36 帧两个片段同时从零开始，第 44 帧仅剩 arrival，第 61 帧无活动片段。
- `inspect` 的 `audio` 含 `globalFrame`、`startSample`、`endSample`、`peak`、`rms` 和 `cues`。峰值和均方根取该帧覆盖的双声道 PCM16 采样，用 32768 归一。每个活动片段给出 `id`、片段内的 `frame` 和 `durationFrames`。电平用于连续响应，精确触发动作请用片段 ID 和局部帧。场景的 `frame` 继续随镜头入点变化。
- TypeScript 的 `defineCanvas`、`defineScene` 和 HTML 的 `window.zimotion.onFrame` 得到相同的只读 `audio`。例如把 `const energy = Math.min(1, (audio?.rms ?? 0) * 5)` 用于主光强度，把 `audio?.cues.find(c => c.id === "arrival")?.frame` 用于控制文字入场。读当前值即可，避免依靠上一帧累加。未声明声轨时 `audio` 缺省。
- `mix` 不启动浏览器。使用 `--start`、`--end` 选择全局帧区间，省略则从头到尾导出。MCP 工具 `zimotion_mix` 每次最多一分钟，4 MiB 内附 WAV。应用 SDK 为 `mixProject`。若 `clippedSamples` 大于零，请调低相应片段的增益，复听后再交付。
- MP4 中视频为 H.264，有声项目另含一条 AAC 双声道。检查 `job.output.stream.audio`。其中 `samples` 是混音长度，`pcmSha256` 是编码前 PCM 的摘要，应与整轨 WAV 除去文件头后的内容摘要一致。`primingSamples`、`packetEndSample`、`decodedSamples` 分别记录前置采样、封装终点与实际解码采样数。AAC 是有损编码，尾部可有填充。无声项目不附加音轨，PNG 与仅帧序列仍可随电平绘制，无需编码器。

## 导入素材

用自己有权使用的文件，将下列命令中的路径、来源与授权说明换成实际信息。CLI 从当前目录解析输入，MCP 限于已配置的工作区。不要提供私密路径、凭证或无权转交的素材。

```sh
pnpm zimotion asset idea.zim product.png photo.zim --id hero --source "产品组交付原图" --license "本次项目获授权"
pnpm zimotion asset photo.zim type.woff2 type.zim --id heading --source "项目指定字体" --license "见随附许可" --license-file OFL.txt
pnpm zimotion asset type.zim score.flac media.zim --id score --source "项目原创录音" --license "限本项目" --convert
pnpm zimotion source media.zim
```

每条 `asset` 命令都生成完整的新工程，返回 `asset.path`、内容与输入摘要。输入版本可用 `--base-sha256` 绑定。MCP 对应 `zimotion_asset`，参数有 `project`、`input`、`destination`、`id`、`source`、`license` 以及可选的 `licenseFile`、`baseSha256`、`convert`。SDK 对应 `importAsset`。取新工程的 `source` 可得到新的版本摘要和资源清单。改稿仍使用 `revise`，可同时改时间轴和场景源码。

| 输入 | 如何使用 |
|---|---|
| PNG、JPEG、静态 WebP | `loadImage` 解码后作为 Canvas 或 WebGL 的图像源。HTML 使用根相对路径，例如 `/assets/hero.png`。 |
| WOFF、WOFF2、TTF、OTF | `loadFont` 或 CSS 字体声明。核对字重、字符覆盖和发布权限。随附 UTF-8 许可正文可用 txt、md，最多 256 KiB。 |
| JSON | 使用相对路径导入。例如在 `scenes/main.ts` 中写 `import data from "../assets/stats.json" with { type: "json" };`。 |
| 48 kHz PCM16 单声道或双声道 WAV | 可直接导入。工程内以 `{"kind":"wav","path":"assets/score.wav","startSample":0}` 引用，不使用浏览器的媒体元素。 |
| MP3、FLAC、其他采样率的 WAV | 显式指定 `--convert`，由本机 FFmpeg 转成双声道 48 kHz PCM16 再保留到工程。记录转码后的内容摘要。 |

单个导入文件和转码输出上限均为 256 MiB。导入核对格式标识与清单，交付前仍要在实际工程渲染，检查解码结果和许可条件。图像字体用资源的工程相对路径加载，路径来自 `asset.path`。在模块顶层保存就绪 Promise，在绘制中等待它，避免反复读取。

```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { loadImage, loadFont, paintImage } from "/@zimotion/v1/media.js";

const ready = Promise.all([
  loadImage("assets/hero.png"),
  loadFont("assets/heading/heading.woff2", "Heading")
]);

export default defineCanvas(async (ctx, { view, audio }) => {
  const [image] = await ready;
  const energy = Math.min(1, 5 * (audio?.rms ?? 0));
  paintImage(ctx, image, view.bounds, { mode: "cover", alignX: 0.75 });
  ctx.fillStyle = "white";
  ctx.font = Math.round(view.short * 0.07) + "px Heading";
  ctx.shadowColor = "rgba(0,0,0,.75)";
  ctx.shadowBlur = 8 + 16 * energy;
  ctx.fillText("01", view.safe.x, view.safe.y + view.short * 0.08);
});
```

`paintImage` 默认采用 cover，裁剪到目标框，返回真实放置矩形。可用 contain 和 `alignX`、`alignY` 控制对齐。函数退出时恢复原来的画布裁切和状态。画幅改变时应重审主体位置与文字对比度。

## 声轨和时基

- 最多 4096 条片段，ID 唯一。振荡器支持 1–22000 Hz 正弦波与线性扫频，噪声接受非空种子。数字增益范围 0–16，WAV 默认 1，合成音默认 0.2。`pan` 为 −1 到 1 的线性左右平衡，居中保留源通道，单声道复制到左右。淡入与淡出帧数之和不能超过片段时长。包络作用于原始片段，裁一段试听不会从头淡入。
- 以 `roundHalfUp(f × 48000 × denominator / numerator)` 求每个边界的采样点。用两个绝对边界之差求长度。导入返回的 `audio.frames` 是从工程零帧起能完整覆盖的帧数，上限为工程总时长。非零入点或 `startSample` 另计。素材不足时缩短区间或调整入点。
- WAV 导出受 RIFF 大小限制，每帧至少覆盖一个采样点。当前尚未提供自动压低背景音乐、响度标准化、自动配音或图形字幕编辑器。字幕交换、叠加和时序编程见[字幕与排版](19-CAPTIONS.md)。声轨合法、解码通过和声画同期均不能代替听感审查。

[音频决策](../adr/033-audio-timeline.md) · [导入决策](../adr/034-import-assets.md) · [声画实测](../../tests/audio-render.test.mjs) · [素材实测](../../tests/assets-render.test.mjs)
