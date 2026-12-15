# 从本地视频选取画面与同期声

编写海报程序时，可以从视频中挑一帧做主图。在影片里，同一份素材可以正常播放、变速、停留或倒放。时间、取景与合成都留在程序中，选片和素材转换只需做一次。TypeScript 与 HTML 共用 [video.js](../../packages/core/src/video.ts)。

## 先选片，再导入

需要本机可用的 FFmpeg。只输入已获授权、可信的本地素材。先执行 `pnpm build`。以下命令使用一段至少 28 帧且含声音的自制影片。导入你自己的素材时，替换路径、区间、来源与真实许可。无声片段去掉 `--audio`。

```sh
pnpm zimotion init edit.zim --template program
pnpm zimotion video-info my-shot.mp4 overview.png
pnpm zimotion video-info my-shot.mp4 detail.png --frame 4 --frame 15 --frame 27
pnpm zimotion video-import edit.zim my-shot.mp4 cut.zim --id shot --start 4 --end 28 --width 720 --audio --source "Self-recorded footage" --license "Author-owned"
pnpm zimotion sdk --module video
```

- `video-info` 生成带源帧序号的 PNG，返回 `sourceFrames`、源尺寸、编码、整数时基、首尾时间和抽样点。默认均匀取最多 9 个序号，重复 `--frame` 可以选 1–24 个不同序号。缩略图按显示顺序排列。序号从 0 开始，间隔按帧数均分，时长可能不等。
- 为避免选错版本，将 `video-info` 的 `inputSha256` 传入下一条命令的 `--input-sha256`。将 `source edit.zim` 的 `baseSha256` 传入 `--base-sha256` 保护原工程。若返回 `VIDEO_STALE` 或 `SOURCE_STALE`，重新看素材或工程的改动。
- `video-import` 把源帧 4 到 27 及选定的声音写入新工程。宽度上限只缩小画面，适用于实际交付。原件和旧工程不改写。可用 `--license-file NOTICE.txt` 将授权说明带入副本。素材许可须由作者确认。
- 返回的 `asset.path` 是 `assets/shot/video.json`。文件里有每帧相对于工程根的路径、呈现时间戳（PTS）、选段末端和原片摘要。图片、声音和索引都是 SHA-256 校验过的声明资源。相同的 PNG 只保留一份。迁移时用 `export` 带走完整目录。保留原片供以后重选。
- `frames` 是选中的源画面数量。`projectFrames` 是按当前工程帧率原速播放一遍占用的帧数，可超过工程时长。输出时基改变后，可在场景中用 `videoFrameCount(clip.index, fps, rate)` 重新计算，其中 `fps` 与 `rate` 都是正有理数。

## 在程序中使用

将以下代码写入 `cut.zim/scenes/main.ts`，即可在同一个程序中指定海报帧和视频播放方式。宽画幅按左右区域并置两个时刻，竖画幅使用整幅画面。替换分区、蒙版、颜色及其他绘制操作即可继续设计。

```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { paintImage } from "/@zimotion/v1/media.js";
import { loadVideo, paintVideo } from "/@zimotion/v1/video.js";

const footage = loadVideo("assets/shot/video.json");
export default defineCanvas(async (c, f) => {
  const clip = await footage;
  const { width, height, bounds, aspect } = f.view;
  if (f.output?.kind === "image") {
    // 从选段内的第 12 个画面取主图。短素材使用最后一帧。
    const n = Math.min(11, clip.index.frames.length - 1);
    const hero = await clip.frame(n);
    if (aspect > 1.6) {
      const still = await clip.frame(clip.index.frames.length - 1);
      const split = Math.round(width * 0.5);
      paintImage(c, hero.image, { x: 0, y: 0, width: split, height });
      paintImage(c, still.image, { x: split, y: 0, width: width - split, height });
    } else {
      paintImage(c, hero.image, bounds);
    }
    return;
  }
  await paintVideo(c, clip, f, bounds, { mode: "cover", after: "hold" });
});
```

```sh
pnpm zimotion snapshot cut.zim poster.png --variant wide
pnpm zimotion quality cut.zim qc --variant portrait --verify-seek --frame 0 --frame 15
pnpm zimotion produce cut.zim delivery --variant wide --variant portrait --render --workers 2 --wait
```

`init` 的工程时长与输出位置独立于选段。长于素材的部分按上述代码保持末帧。需要刚好播完时，在 `zimotion.json` 一起修改工程时长、场景时长、镜头终点与输出的代表帧。已有工程按所需时长剪辑，注意已经存在的字幕和轨道。

### HTML、自定义采样和时间

```html
<!doctype html>
<body style="margin:0;background:#090a12">
<canvas style="display:block"></canvas>
<script type="module">
  import { loadVideo, paintVideo } from "/@zimotion/v1/video.js";
  const source = loadVideo("assets/shot/video.json");
  const canvas = document.querySelector("canvas");
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const c = canvas.getContext("2d");
  const box = { x: 0, y: 0, width: innerWidth, height: innerHeight };
  window.zimotion.onFrame(async (f) => {
    c.reset();
    await paintVideo(c, await source, f, box, {
      mode: "contain", startFrame: 3, rate: { numerator: 1, denominator: 2 },
      reverse: true, after: "loop"
    });
  });
</script>
```

- HTML 场景需注册帧回调。加载和绘制都要等待完成。使用场景提供的帧号与帧率，重用镜头时可传入自己的 `{frame, fpsNumerator, fpsDenominator}`。不要用本机时钟控制播放。
- `clip.frame(n)` 从选段内的 0 开始，`sourceFrame` 是原始素材的序号。`clip.at(f, options)` 返回该时刻的样本，可将 `image` 用于任意 Canvas 蒙版、合成或纹理。用 `videoFrameAt` 只查序号。默认结束后隐藏，`hold` 停留，`loop` 循环。延迟开始前及隐藏状态返回 `undefined`。
- `rate` 为正有理数，默认 1。普通播放由当前 PTS 起至下一 PTS 前有效。倒放从选段终点左侧开始，刚好在源切点时取较早的图像。通过整数比较处理可变帧率、跳帧与循环，无需从头播放。

## 声音

`--audio` 从选段时间边界提取首条声音，得到 48 kHz 立体声 PCM16 WAV。返回 `audio.path`、`audio.samples` 和 `audio.frames`。最后一项是从工程零点开始、在当前工程内可填满的整帧数。音频持续时间按绝对采样边界舍入，末帧可能只有部分声音。视频变速和倒放不会隐式修改混音。按需要添加到项目 v2 的 `audio` 数组。

若素材和工程均为 30 fps 且选了 24 帧，得到 38,400 个双声道采样点，可使用以下条目。

```json
{
  "id": "sync",
  "startFrame": 0,
  "endFrame": 24,
  "source": { "kind": "wav", "path": "assets/shot/sound.wav" },
  "gain": 1
}
```

音频不够一整帧时缩短音轨。更换帧率或延后入点时，用目标工程的起止采样边界检查长度。使用 [mix 和逐帧响度](15-MEDIA.md) 实听检查。

## 接口与约束

- SDK 使用 `inspectVideo(input, output, options)` 与 `importVideo(project, input, destination, options)`。传入 `ffmpeg` 时只由本机调用方指定可执行文件。CLI 和 MCP 读取 `ZIMOTION_FFMPEG` 或 PATH。MCP 使用 `zimotion_video_info` 和 `zimotion_video_import`，路径均在工作区内。小于等于 4 MiB 的总览图可直接回传。预览与导入都不调用模型。
- 使用 FFmpeg 的本地 MP4、MOV、WebM 子集。首条普通视频需具备可验证的包、呈现时间和尺寸，且一包对应一幅画面。可处理已验证的固定和可变时距。兼容性取决于封装和 FFmpeg 构建。逐行方形像素 SDR 为验收范围。无 HDR、透明通道、网络流及实时播放保证。对不明确的末帧、重复时间戳或不匹配画面会拒绝解码。
- 现阶段适合短镜头。单文件至多 256 MiB，最多 150,000 个视频包，每次导入 1–600 帧，每边至多 8192 像素，单帧不超过 10 × 1024² 像素，总计 4.8 亿解码像素，PNG 序列上限 256 MiB，附加同期声至多 120 秒。受限时缩小宽度、缩短选段。临时输入、输出目录和作业盘都需要足够空间。大作业按摘要分开保存二进制，尚未按需流式读取长片。
- 素材来自可信本机。解码器接收独立副本，关闭 MOV 外部引用，使用固定解复用器。场景无法取得原片路径和解码工具权限。原生 HTML 视频、音频元素仍被禁用。总览仅核验抽到的画面。不同 FFmpeg 版本和色彩转换策略可能产生不同字节。
- [选择与导入决策](../adr/042-video-import.md) · [作业快照](../adr/043-snapshot-blobs.md) · [数据契约](../../packages/core/src/video-index-v1.schema.json) · [单元验证](../../tests/video.test.mjs) · [画面和声音验证](../../tests/video-render.test.mjs)。执行下列验收流程，使用本仓库程序生成的测试片段，重建一份新工程并运行本页两段场景代码。

```sh
node examples/program/surfaces.mjs output/surfaces --render
node examples/program/video.mjs output/surfaces output/video
```
