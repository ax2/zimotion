# 用程序创作图片与视频

用户决定内容、审美和交付规格。创作助手可以写完整的 TypeScript、HTML 和 CSS，执行检查并向用户呈现实图。ZiMotion 管理时间、资源、参数、输出和复核。内置模型可起草受约束的分镜，外部编程助手还可以自行实现任何场景。样例用于验收。没有 AI Key 时，所有本地编程接口仍可使用。

## 第一次使用

按 [README](../../README.md) 安装并构建。在可写目录创建 `idea.zim`。命令在仓库根执行，在其他目录可用 `node <引擎目录>/scripts/zimotion.mjs` 代替 `pnpm zimotion`。

```sh
pnpm zimotion init idea.zim --template program
pnpm zimotion source idea.zim --file scenes/main.ts
pnpm zimotion check idea.zim
pnpm zimotion produce idea.zim output/proofs
```

打开返回的 `page`。输出根目录中的每次执行都有独立子目录，`report` 列出规格、帧序号和文件路径，`sheet` 是与 `outputs` 数组同序的缩略图。单张 PNG 和视频样帧都保留目标分辨率。该步骤不要求 FFmpeg。喜欢 HTML 时选择 `--template page`，入口为 `scenes/main.html`。用 `--template mixed` 可检查旧工程在两类场景间切换的兼容性。

## 由用户工程定义能力

[工程 v2](../../packages/core/src/project-v2.schema.json) 中的以下字段可按需添加。示意工程需至少有 150 帧。基础画布、场景和镜头的时长仍由已有字段定义。

```json
{
  "inputs": {"headline": "年度观测", "fraction": 0.64, "details": true},
  "outputs": [
    {"id": "ticket", "kind": "image", "width": 725, "height": 1241, "frame": 0},
    {"id": "panel", "kind": "image", "width": 2048, "height": 512, "frame": 100},
    {"id": "mobile", "kind": "video", "width": 1080, "height": 1920, "frame": 149}
  ]
}
```

- 用户决定参数名称和语义。文本、数字与布尔值按默认值的类型校验，未提供的参数保留默认值。大型表格、图片、字体与音频素材通过带来源和内容摘要的资源清单管理。生产输入会进入渲染快照，请勿传入凭证。
- 输出可命名为 `ticket`、`panel` 等任意合法 ID。1–16 项，不重复。ID 使用小写字母开头的可移植短文件名，由小写字母、数字、下划线和短横线构成，长度不超过 48。图像宽高允许奇数。H.264 视频要求偶数。帧号从零计，必须小于项目时长。
- 一张静态图可以是时长一帧、只声明 image 的程序。也可以和视频共用代码与时间轴。视频的 `frame` 决定取哪个全局帧做样张，整个视频包含完整时间线。所有尺寸重新执行布局与绘制程序。作者决定如何在各个比例重排内容。
- `inputs` 最多 64 项，名称以字母开头，使用字母、数字、下划线和短横线，不超过 64 字符，不能用 `constructor` 或 `prototype`。单项字符串最多 4096 个码点。场景用 `inputs` 读取值，`output` 读取当前规格。未选择规格时沿用基础宽高，`output` 可以为空。

## 编写自己的场景

以下 TS 用上面的参数展示画幅重排。将初始文件替换成自己的程序即可改变全部目标输出。可同时修改模块和清单。

```ts
import { defineCanvas, fitText } from "/@zimotion/v1/canvas.js";

export default defineCanvas((c, { view, inputs, progress, output, audio }) => {
  const { safe, width, height, short } = view;
  const value = Number(inputs?.fraction);
  if (!(value >= 0 && value <= 1)) throw new RangeError("fraction must be 0..1");
  const phase = output?.kind === "image" ? 1 : Math.min(1, progress * 2);
  c.fillStyle = "#08182a";
  c.fillRect(0, 0, width, height);
  c.fillStyle = "#ffb945";
  c.shadowColor = "#ffc046";
  c.shadowBlur = 24 * Math.min(1, (audio?.rms ?? 0) * 5);
  const distance = value * (1 - (1 - phase) ** 3);
  if (width > height) c.fillRect(0, height * 0.93, width * distance, height * 0.07);
  else c.fillRect(0, height * (1 - distance), width * 0.05, height * distance);
  c.shadowBlur = 0;
  c.fillStyle = "#fff6de";
  const copy = String(inputs?.headline) +
    (inputs?.details ? " " + Math.round(value * 100) + "%" : "");
  fitText(c, copy, safe, { family: "system-ui, sans-serif", min: 14, max: Math.floor(short * 0.2) });
});
```

可选的 `audio` 让高光随混音变化。具体用法见[素材与声音](15-MEDIA.md)。

`defineCanvas` 在每次调用前重置 2D 上下文。帧上下文还包含 `frame`、`timeSeconds`、`durationFrames`、帧率和 `random(seed)`。帧时间是所属场景的局部时间，`progress` 在多帧场景中从 0 到 1，单帧时为 0。用帧号驱动状态，不依赖上一次调用。需要 WebGL、自定义分层或 DOM 时可用 `/@zimotion/v1/scene.js` 的 `defineScene`。

`/@zimotion/v1/layout.js` 的 `layout(width,height,inset)` 提供边界、中心、短边和留白区。默认每边留 6%。`place(w,h,rect,mode,alignX,alignY)` 计算 contain 或 cover 的放置框，铺满时由调用方裁切。排版用实际字体测量。对自带 Web Font，先加载并等待字体就绪。未能放下时缩短文案、放宽行数或调整排版区域。检查中英混排、缺字和标点禁则。

HTML 可用 `window.zimotion.onFrame(({frame,inputs,output}) => { ... })`。将动态文本写到 `textContent`。CSS 宽高和媒体查询得到真实输出尺寸。正式动画用给定帧更新样式、DOM、SVG 或画布，避免用系统时钟、CSS 自播或未声明的网络资源。

## 让 Agent 修改程序

1. 从可信的本地工作区使用 `zimotion_init`、`zimotion_source`。先获取 `project` 和 `files`，再用 `file` 读取需要的模块。保留 `baseSha256`。如要改变算法、材质、灯光、粒子或版式，改场景代码即可。
2. 使用 `zimotion_revise`，输入 `project`、`destination` 和 `changes`。变更集是 [revision v1](../../packages/application/src/revision-v1.schema.json)，包含版本、上一步的基准摘要和完整文件数组。可同时提交 `zimotion.json`、`scenes/main.ts`、`scenes/new-module.ts`。TypeScript 中按 `./new-module.js` 导入。每次最多 32 个文件，每个最多 128 KiB。声明素材独立管理。
3. 只写新目录，检查引用和类型。编译通过后也应审阅源文件。遇到 `SOURCE_STALE` 就重新取源并合并用户变动，遇到 `TYPESCRIPT_INVALID` 则按文件、行和列修正。HTML 的执行错误需运行受信工程才能发现。已有文件工具的编程助手也可直接在独立的工程副本中编辑。
4. 使用 `zimotion_produce` 取实际图片。MCP 允许 `data` 直接传标量对象，`variants` 是输出 ID 列表。用 `zimotion_quality` 查看带帧号的联系表，`verifySeek` 可对照逆序渲染。用 `zimotion_review` 复查相同布局下的单镜改动。将结果与原始简报、文字和重要事实一起审阅。
5. 通过 `zimotion_render` 或 `zimotion_produce` 的 `render: true` 启动后台作业，按返回的 `job.directory` 查询 `zimotion_jobs`。对单独 `render` 返回的作业直接使用 `directory`。输出 JSON 中包含提交时状态，后续以查询结果为准。检查 `succeeded`、`output.video` 及实际文件。

CLI 对应写法如下。这里仍使用初始 program 的默认输入。先将 `{"title":"更新后的标题","energy":0.8}` 保存为 `inputs.json`，参数可由调用方自动生成。各命令可在不同输出目录运行。

```sh
pnpm zimotion produce idea.zim output/proofs --data inputs.json --variant wide --variant portrait --check-proofs
pnpm zimotion snapshot idea.zim output/still.png --variant wide --data inputs.json
pnpm zimotion quality idea.zim output/check --variant portrait --data inputs.json --verify-seek --frame 132
pnpm zimotion produce idea.zim output/final --data inputs.json --render --workers 2 --wait
```

`--wait` 在当前 CLI 依次等待每条视频并把通过校验的 MP4 放入预览页。后台批量请求同时最多占用两个 Worker，超出时拆分命名输出或由 CLI 依次执行。每个后台作业有独立快照、检查点和恢复目录。如需继续修改，回到母工程。不要编辑后台渲染快照。

## 选择成片画质

先用默认设置出一版，查看微小字形、暗部颗粒、光晕渐变和运动中的细线。如果压缩后细节变软，可以在每次导出时单独试用 `--crf 18`。对照时保持工程、输入与机器环境一致。

```sh
pnpm zimotion produce idea.zim output/detail --check-proofs --render --crf 18 --wait
pnpm zimotion render idea.zim output/one --variant landscape --crf 18 --wait
```

可选范围是 0 到 51 的整数。数值越低通常保留越多细节，体积也会增加。省略时沿用编码器默认值。即使选择 0，视频仍经过颜色转换和 4:2:0 色度采样，有些播放器也可能无法播放。需要精确保留 RGB 时请取 `job.output.frames` 目录中的 PNG。只输出原帧的 `--frames-only` 与 `--crf` 互斥。

该选择只影响视频编码。一次生产里的各条 MP4 共用同一值，封面与视频样帧仍由原程序生成。只有图片或样帧的请求不接受该选项。Application v1 的 `startRenderJob` 末项参数、`produceProject`、`checkBatch` 和 `startBatch` 的选项都可传 `crf`，MCP 工具也使用同名整数。作业状态在显式指定时返回 `crf`。恢复作业时沿用原值。换画质需要重新提交，批次应重新预检。

核对两次渲染时，先看 `job.output.frameSequence.sha256` 是否相同，再以实际播放、细节和文件大小选择交付版本。整片原帧对得上时，不同压缩设置仍可产生不同的 MP4。详见[编码和恢复约定](../adr/085-video-quality.md)。

## 核对每种尺寸的图片

在 `produce` 中加 `--check-proofs`。SDK 的 `produceProject` 和 MCP 的 `zimotion_produce` 对应 `checkProofs: true`。适用于任意输出 ID。默认行为和回执保持不变。一次选定多种画幅时，各尺寸读取同一份程序快照和输入，用各自的实际宽高和指定帧作图。检查与交付共用一次捕获。

1. 打开返回的 `page`，逐项看缩略图和原图。每项 `outputs[i].quality` 都有 `viewer`、`report`、`reportSha256` 和去重的 `warningCodes`。例如，横图通过而方图出现 `text_clipped` 时，检查方图字框、基线和上下留白。查看对应报告里的 `warnings`，同一类提示可能涉及多个图层。
   若有 `text_overlap`，在审片页点“文字范围重叠”，[查看两个外框](26-REVIEW.md#找到可能互相遮挡的文字)。检查改动是否只影响预期画幅，防止调整封面时移动正片的标题和字幕。
2. 可在该项的审片页导出批注，配合该项的 `quality.report` 传给 `context`。要交接实际画面，使用 [evidence](30-VISUAL-CRITIQUE.md) 并指定该项的 `frame`。批次总表 `production.json` 只用于查找各项。若使用过 `--data`，交接和复核也要传回相同输入。检查本身在本地完成。
3. 调整程序时按横幅、方图和竖屏分别测量文字、分配主体区域。审阅改动，再用同一份数据重跑所有尺寸，核对其他交付物。原稿和改稿的源码摘要不同，应分别使用对应版本的摘要。

这里仅检查每种输出指定的一帧。检测范围限于可观测的文字和像素信号。零提示也可能存在遮挡、误导性图表或不合适的构图。提示不会阻止显式请求的渲染。需要先改稿时省略 `--render`，对视频另用 `quality` 核对动作、切点和音轨，最后再启动正式作业。见 [ADR-070](../adr/070-output-proof-checks.md)。

## 软件能力验收

| 用户任务 | 自动证据 | 仍需人工检查 |
|---|---|---|
| 从空目录开始，无预置主题 | [程序接口](../../tests/program.test.mjs)覆盖合法性、变体、层级时间和手写场景 | 能否在第一次交接中读懂入口和修改范围 |
| 单次改稿带动两种非标准尺寸 | [MCP 源码改稿](../../tests/program-render.test.mjs)通过实际像素证明两张图改变，保留原稿 | 作者意图、构图、内容准确性 |
| CLI、MCP、TS、HTML 同一份参数 | 同一测试以 511×389 图片、290×476 分数帧率短片对照目标帧，检查误写和越界 | 真实模型与不同创作宿主分别记录，不能用协议测试代替 |
| 设计表达上限 | [光影与线刻程序](../../tests/artwork-render.test.mjs)覆盖双方向、倒序、切镜和局部编辑 | [视觉评审](13-ART-DIRECTION.md)要求独立受众、声音和最终解码对照 |

运行 `node examples/program/acceptance.mjs output/custom-review` 会从本文读取 JSON 和 TypeScript，合并[声音指南](15-MEDIA.md)中的合成声轨，生成独立新目录，检查原稿、两种尺寸的改稿像素、六个逆序定位点、180 帧成片、混音摘要和第 149 帧的编码前原图。动画在半程后定格，采样提示 `repeated_sample` 符合此程序的设计。对其他程序应逐项确认重复画面是否符合意图。

直接对标同类工具应固定任务、模型、工具版本与设备。先做陌生题材任务，再做同一题材质量对比。记录首次可看输出时间、失败诊断次数、源代码改动量、重复排版工作、相邻镜头影响及受众偏好。没有同条件实测时不发布领先结论。
