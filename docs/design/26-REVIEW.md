# 查一段画面，找出改动的位置

创作时先看整片的抽样，挑出需要复看的切点、标题入场或光效峰值，再看一小段连续帧。外部 Agent 和人可以共用本地报告。请先审查待执行的场景代码。检查过程会运行原稿与改稿，输出目录须在两个工程之外。

## 做一次可重放的比较

在已构建的仓库内执行。也可将前三行换成自己的两个工程和镜头 ID。更多操作见[修改转场](25-TRANSITIONS.md)。

```sh
pnpm zimotion init cut.zim --template mixed
pnpm zimotion transition cut.zim soft.zim --shot rings --kind wipe --frames 13 --angle=-0.31 --feather 0.16
pnpm zimotion quality soft.zim audit
pnpm zimotion review cut.zim soft.zim audit --shot rings --start 23 --end 38
pnpm zimotion quality soft.zim audit --start 23 --end 38 --verify-seek
```

区间包含 23，到 38 之前为止，一共 15 帧。先打开返回的 `sheet` 查看联系表，放大原图检查边缘、高光和字形，再看 `report`。切点在 24，效果在 36 归位。若 23 帧改变，优先检查邻镜。若 36 仍有变化，核对是否还有其他改动。标题重叠、转场停滞和构图失衡仍需人审。反序复查通过只说明同一渲染环境内这些帧可重放。

## 读懂检查范围

- **全片抽样** 默认取每个镜头的首、中、末帧。可重复传入 `--frame N` 指定最关心的全局帧。自动补入字幕与合成检查点，最多 48 帧。镜头多时优先保留手选帧，尽量保留目标镜头、相邻切点、片头片尾，再分散覆盖其余镜头。手选帧占满预算时，目标镜头可能没被检查。复查前查看 `frames` 和 `sampling`。
- **逐帧检查** 传入 `--start A --end B`，只检查 [A,B)。两值同时提供，范围位于时间线内，包含 1 到 48 帧，不能和 `--frame` 并用。长片可分段，对需要观察连续性的边界保留重叠帧。
- **静态输出** `--variant` 选择命名图片时，默认检查该输出设定的帧。另给区间会在这个画幅上逐帧检查。用同一批输入复看同一张封面，可直接重用创作时的 `--data`。
- `sampling.complete` 表示这次选定的范围全部检查过。`fullTimeline` 表示覆盖了整条时间线。`sampledShots`、`firstUnseenShot`、`gaps` 和 `adjacentPairs` 帮助定位盲点。遗漏区间按整片报告，右端不包含。抽样通过不能推出未见画面的结论。

## 找到具体的变化

`review` 要求两版的画幅、帧率、镜头编号、起止和所选输出一致。命令成功意味着报告已生成。程序判断请读 `verdict`。

| 结果 | 复看动作 |
|---|---|
| `unexpected_changes` | 先看 `unexpectedFrames`，查找影响相邻镜头的共享素材、样式、输入或代码。 |
| `target_only` | 在已检查的帧中，差异只发生于指定镜头。用 `targetFrames` 复看起止位置。 |
| `no_visible_change` | 所有已查帧的 RGBA 相同。核对抽样是否命中可见区间、输出规格和实际输入。 |

`comparison.png` 每行由原稿 A、改稿 B 和差异 Δ 组成。橙色帧号提示非目标镜头也发生了变化。最多 8 行，优先列出意外变化。青框是变化区域的缩略提示。暖色强调差异，未变区域保留暗色参照。微小差异会被放大，色彩不可用作感知强度或美学评分。

`review.json` 中的 `samples` 保留全部实测帧的相对路径和文件摘要，可随整个目录一起移动。`encodedChanged` 比较 PNG 文件，`changed` 比较原始像素。每个变化帧都有完整尺寸的 `delta-*.png`。`changes` 给出变化像素数、占比、各通道最大绝对差和整数像素外接框。原点在左上角。单个通道改变一级也计入。MP4 压缩、声音、播放设备差异另行检查。

## 从 Agent 或 Node 调用

MCP 的 `zimotion_quality` 和 `zimotion_review` 接受同名的 `start`、`end`。返回本地报告路径，小于等于 4 MiB 的联系表可随结果返回。审阅涉及敏感内容时，留意图像和文字会被接收方看到。

```ts
import { readProgramSource, reviewProject } from "./dist/packages/application/src/v1.js";

const a = await readProgramSource("cut.zim");
const b = await readProgramSource("soft.zim");
const result = await reviewProject("cut.zim", "soft.zim", "audit", "rings", [], {}, {
  start: 23, end: 38,
  baseSha256: a.baseSha256,
  revisionSha256: b.baseSha256,
});
console.log(result.sampling, result.changes, result.sheet);
```

交接时用 `source` 返回的原稿和改稿摘要锁定版本。CLI 对应 `--base-sha256` 和 `--revision-sha256`。`quality` 使用前者。内容已变化会返回 `SOURCE_STALE`。生效的输入另用 `inputsSha256` 及 `revisionInputsSha256` 标识。摘要无法还原参数，保留重放所需的输入文件。不要把敏感数据当作画面输入。

[时间覆盖](../adr/056-review-sampling.md) · [像素比较](../adr/057-review-changes.md) · [边界测试](../../tests/review.test.mjs) · [跨接口验收](../../tests/review-render.test.mjs)
