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

## 从样帧里挑一组复看

打开 `quality` 返回的 `viewer`，在“检查点”中展开“审片选帧”。点图查看原帧。要替换一张，先点它并选“移出本帧”，再从完整缩略图条选另一帧，点“加入本帧”。复制下方的帧号参数用于[生成本地审片图](30-VISUAL-CRITIQUE.md)。改选不写入原报告或批注，重新打开页面会恢复建议。

`quality.json` 和 SDK、命令行、MCP 返回相同的 [`suggestedFrames`](../../packages/application/src/suggested-frames-v1.schema.json)。`frame` 是全局帧号，`codes` 只列该帧同一镜头的画面提示。`reason` 说明进入建议的主要原因。

| 原因 | 查看重点 |
|---|---|
| `signal` | 先看对应文字、空白、倒序、字幕或运动提示。同类问题可能还有其他发生位置。 |
| `only` | 唯一样帧，常见于独立封面或单帧检查。 |
| `first`、`last` | 本次取样的两端。检查区间从中间开始时，起点也在中间。 |
| `shot`、`variation` | 补看其他镜头和构图变化。先判断焦点和叙事关系，再看细节。 |

最多建议六张。选择顺序优先覆盖不同提示，随后补采样两端和未选镜头，参考分区色差和时间间隔。清单最终按帧号排列。短暂动作、局部小字、声音、不在抽查范围的镜头都可能被遗漏。需要时补一轮连续帧或换一组选帧。`review` 的双版本检查、`evidence` 指定的帧号和发送权限均保持独立。[选择依据与限制](../adr/084-suggested-frames.md)

## 读懂检查范围

- **全片抽样** 默认取每个镜头的首、中、末帧。可重复传入 `--frame N` 指定最关心的全局帧。自动补入字幕与合成检查点，最多 48 帧。镜头多时优先保留手选帧，尽量保留目标镜头、相邻切点、片头片尾，再分散覆盖其余镜头。手选帧占满预算时，目标镜头可能没被检查。复查前查看 `frames` 和 `sampling`。
- **逐帧检查** 传入 `--start A --end B`，只检查 [A,B)。两值同时提供，范围位于时间线内，包含 1 到 48 帧，不能和 `--frame` 并用。长片可分段，对需要观察连续性的边界保留重叠帧。
- **静态输出** `--variant` 选择命名图片时，默认检查该输出设定的帧。另给区间会在这个画幅上逐帧检查。用同一批输入复看同一张封面，可直接重用创作时的 `--data`。
- `sampling.complete` 表示这次选定的范围全部检查过。`fullTimeline` 表示覆盖了整条时间线。`sampledShots`、`firstUnseenShot`、`gaps` 和 `adjacentPairs` 帮助定位盲点。遗漏区间按整片报告，右端不包含。抽样通过不能推出未见画面的结论。

## 找到可能互相遮挡的文字

如果标题盖住了图形，且附近没有第二段文字，下面的文字相交检查也可能没有提示。编写程序时可以用[基于背景的选位](16-VISUAL-TOOLS.md#在实际背景上给标题选位)比较候选位置，给主体留出空间。改稿后再检查实际输出。

`quality` 和 `produce --check-proofs` 在实测帧中比较文字范围。公众号横封面与方封面分别检查。视频版还比较场景里的图例、标题与合成字幕。用 CLI、MCP 与 SDK 均可读取相同的 `text_overlap` 提示。

1. 打开 `viewer`。点击“文字范围重叠”，页面跳到对应帧，用绿色实线和橙色虚线标出两处外框。点“文字范围”可关掉标记，对照原始图像。放大到原尺寸可看清字形边缘。标记不会写进图片或视频。
2. 核实这两处文字实际是否可读。若需调整，记录要挪动的对象和必须保持的尺寸、邻镜及素材，选“需要修改”并导出批注。有意叠印可选“符合预期”。用 `context` 传回批注和同一份报告，继续创作。`evidence` 只给所选帧附上提示名，不额外发送文字和框坐标。
3. 改稿后在相同输入、帧号和画幅重查。调整贯穿多镜的图表时，`review --shot` 会标出目标镜头之外的变化。逐个确认变化符合要求，并检查是否引入跳位。补看未采样时段和其他输出。

报告每帧最多列出面积最大的一个交集。`layer`、`example` 和 `otherLayer`、`other` 为两处文字的位置，`intersection` 为交集的水平外框，`overlapRatio` 为交集与较小文字框的面积比。坐标单位是输出像素。不会把图表单位或字幕原文另存进该提示。

默认交集的宽、高各至少 1 像素，且各达到两框对应较短边的 10%，占较小框面积至少 5%。排除已裁切、正在揭示、同一 DOM 文本节点和同画布同位置的重复绘字。每帧最多比较 1024 个合格框。出现 `text_scan_limit` 时无法覆盖全部文字。

Canvas 绘制或图层合成中发生旋转、错切时，检查器会按[变换后的四个角](../adr/074-oriented-text.md)计算相交面积。页面仍用水平外框标出两处文字。HTML 标题中直接由 `<br>` 连接的行按同一段文字处理，每行分别与外部文字比较。极小行距导致的段内挤压需要看图确认。

这是基于 DOM 行框与 Canvas 墨迹外框的[几何提示](../adr/073-text-overlap.md)。字间留白、元素自身的 CSS 旋转、后续擦除、透明图层或创意叠印都可能触发提示。字幕底板、装饰图形和已经画在素材里的文字仍需肉眼确认。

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

## 检查运动和声音

```sh
pnpm zimotion quality soft.zim audit --motion --audio --start 23 --end 38
pnpm zimotion review cut.zim soft.zim audit --shot rings --audio
```

第二条命令核对全片声音。第一条只查 15 帧及对应的声音。示例工程没有音轨，所以声音部分会标明无轨。要实际听审，可换用任何已声明[混音](15-MEDIA.md)的 v2 工程。用 `pnpm zimotion mix project.zim listen.wav --start 23 --end 38` 导出相同片段。

### 从整段成片定位停留

在 `produce --render --wait` 生成的 `index.html` 里，展开视频下方的「画面停留」。短线标出这段在片中的位置。点击时长会打开 MP4，从停留开始前半秒回看。若播放器不支持时间片段，可按标出的帧号查找。点击帧号打开该段第一张原图。页面显示首尾两张图的帧号，JSON 使用半开区间。没有满足阈值的片段时不显示该栏。

视频渲染完成后，如果要确认改封面是否动了正片，或检查某个镜头停留多久，可查看普通渲染作业的 `output.frameSequence`。使用 [produce](14-PROGRAM-AUTHORING.md) 的 `--render --wait` 时，按输出 ID 取出对应的 `job`。后台作业等到成功再用 `job status`、`zimotion_jobs` 或 SDK 的 `jobStatus` 读取。旧作业可能没有此字段。

```powershell
$film = ($run.outputs | Where-Object id -eq 'film').job
$film.output.frameSequence.sha256
$film.output.frameSequence.longestHolds | Format-Table shot,startFrame,endFrame
```

- `sha256` 覆盖编码前全部 PNG 字节及顺序。两个结果相等，说明两次写入的原帧序列相同。另行核对帧率、音频和文件。`videoSha256` 覆盖产出的 MP4，`stream.audio.pcmSha256` 覆盖编码前的混音。摘要不同也可能只是编码方式不同。
- `holdThresholdFrames` 为停顿阈值，等于 0.2 秒向上取整，最低 3 帧。镜头内连续相同的 PNG 达到阈值时，计入 `holdCount` 和总停留帧数 `heldFrames`。跨切镜分开算。最长的八段列入 `longestHolds`，结束帧不包含在内。停留秒数等于帧数乘帧率分母再除以分子。
- 检查停留前后的关键帧。片头可能迟迟没有动作，片尾也可能刻意给人留出阅读时间。微小噪点、字幕或颜色变化会打断连续相同的序列。需要量出变化幅度时，按下方办法复查连续帧。详见 [ADR-080](../adr/080-frame-sequence.md)。

### 比较两版成片的指定区域

只改光效时，可以保留一版原片，再检查每一帧中字幕、台标或插图的位置。用 `compare-frames` 指定两次已完成的渲染作业目录。用 `render` 时取返回的 `directory`。用 `produce` 时从同一输出的 `job.directory` 取值。两边须保留渲染作业和整套原帧，媒体交付目录里没有这些文件。移动作业时保留目录结构。

以下例子检查两支 1280 × 720 影片底部的 132 行。坐标以最终画布左上角为原点。四个值都是整数，限定 `[x,x+width) × [y,y+height)`，矩形须完全位于画布内。省略全部四项即可只查整幅。

```powershell
$zi = 'scripts/zimotion.mjs'
$a = '原版作业目录'
$b = '改版作业目录'
$check = node $zi compare-frames $a $b output/recheck --x 0 --y 588 --width 1280 --height 132 --proof --wait | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '未完成比对，请查看作业诊断' }
$check.output.full
$check.output.region
$check.output.proof
```

- `output.differentFiles` 按 PNG 文件字节计数。`full` 与 `region` 按解码后的 RGBA 分别统计整幅和所选区域。文件可以采用不同压缩方式而像素一致。成功表示完成核对，要判断区域是否未变，请看 `region.changedFrames` 是否为 0。
- `changedPixels` 逐帧累计，包含透明度或任一颜色分量的变化。`maxChannelDelta` 是单通道最大绝对差，范围 0–255。出现变化时看 `firstFrame`、`lastFrame`，两者均为实际变化的帧号。`rangeCount` 为连续变化段数，`ranges` 按时间顺序列出前八段，每段的结束帧不计入。`peak` 指变化像素最多的首帧及其变化范围，坐标始终相对于整张画布。
- `--proof` 可选。在所查区域变化最多的帧，取变化框和周围少量内容生成 A、B、Δ 三栏图，裁切范围不会超出所选区域。未指定矩形时以全画幅为准。`output.proof` 给出 `path`、`frame`、`crop` 和 `sha256`。区域没变时没有这项。差异图会突出细微变化。预览在黑底上显示，零透明度下隐藏的颜色分量发生变化也会计数。
- 画幅、帧数、帧率要一致。逐帧按编号读取作业原图，要求普通非交错的 8 位 PNG，每张最多 1200 万像素与 32 MiB。缺帧、多余文件、解码失败、摘要不符或取消时均不发布比对结果。两边都校验 `output.frameSequence.sha256`。可另用 `--before-sha256`、`--after-sha256` 传入事先保存的两串原帧序列摘要。旧作业缺少摘要时需要补上相应值。
- 默认后台执行。用 `jobs status`、`jobs cancel` 或 `jobs wait` 管理。`rendering` 阶段只读原图，`completed` 为已比对的帧数。重新执行时再次指定两个原作业目录。该操作不会运行工程、编码或调用在线模型，压缩效果、音轨和文字含义另查。
- MCP 用 `zimotion_compare_frames`，传 `directory`、`revision`、`output` 与可选的 `x`、`y`、`width`、`height`、`beforeSha256`、`afterSha256`、`proof`。用 `zimotion_jobs` 查询或取消，无内联截图。SDK 用 `startFrameComparison(a, b, output, {region, proof: true})` 和 `frameComparisonStatus`、`waitForFrameComparison`、`cancelFrameComparison`。详见[状态格式](../../packages/application/src/frame-comparison-v1.schema.json)与[比较边界](../adr/087-region-comparison.md)。

### 一帧异常还是正常切镜

`quality` 的 `--motion` 只比较同一镜头内部、帧号连续的两幅画面。默认抽样在原有帧之外尽量补入左右邻帧，逐帧区间严格按指定范围执行。已经占满预算且没有相邻帧时，状态为 `no_adjacent_pairs`，下一次应缩小区间。检查一张图片的默认状态为 `image`。

- `motion.pairs` 提供帧号、实际变化像素数和占比、最大通道差、平均变化强度及整体明暗变化。`cuts` 列出两侧都有实测帧的切点。`peaks` 每个有比较数据的镜头取一对变化最大的画面。检查这里的遮挡、阅读时间和运动速度。未采样时间的峰值未知。
- `motion_pulse` 标出中间一帧与两边都明显不同、随后恢复原像素或整体明暗的三帧片段。`motion_hold` 标出至少 0.2 秒且至少三帧逐像素相同的一段。报告列出实际阈值。判断是否有意使用闪光或停顿前，连同前后的动作一起复看。
- 变化强度按每个像素四通道中最大的绝对变化求平均，再归一化到 0–1。它不能衡量动作方向、物理速度、观众舒适度或艺术水平。转场开头可能连续多帧沿用上一镜头的像素。

### 画面相同，声音也要单独核对

`--audio` 检查整个时间范围的 48 kHz 立体声混音，不随画面抽样跳过某些时间。按绝对帧号换算采样边界，支持 30000/1001 等有理帧率。静态输出报告 `image`。单版无轨显示 `no_track`，双版都无轨显示 `no_tracks`。没有原始素材时不会合成一份虚构的检验结果。

- `quality` 的 `audio.peakAt`、`firstClipAt` 提供量化前峰值和首次削波的采样帧号、影片帧号、镜头以及当时重叠的片段 ID。片段清单只说明当时正在播放，不能单独归因。全静音时没有峰值位置。`clippedSamples` 按左右声道各计一次。`waveform` 是最多 120 个等长分区的最终幅度峰值。监听时检查 `rms`、`peak`、`peakBeforeClipping` 和实际听感。
- `audio_silence` 只在左右声道同时为数字零、连续至少半秒或整个所选窗口都静音时出现。保留前 16 段，`silenceCount` 为总数。声音淡入淡出、混音留白可能是有意安排。`audio_clipping` 表示量化时至少一个样本超出范围。两种情况都需实际听审。
- `review` 的 `audio.verdict` 独立给出 `unchanged`、`target_only` 或 `unexpected_changes`。任一声道变化即计为一个采样帧差异。`first`、`last` 和 `firstUnexpected` 都是实际变化点。`targetSamples`、`unexpectedSamples` 区分镜头内外。另读 `trackChange` 检查增删，因为增加一条全静音轨也可能保持相同的零信号。
- `pcmSha256` 只对不含 WAV 文件头的混音字节计算。每次最多分析 600 秒，每版各片段与检查范围相交的累计时长上限为 2400 秒。大工程可分段复查，留意跨段静音会被截断。成片还需单独核验编码后音轨。

SDK 和 MCP 的 `quality` 对应 `motion: true`、`audio: true`，`review` 对应 `audio: true`。同一组参数、同一版本与同一渲染环境才能复现这些结果。

[运动判据](../adr/058-motion-evidence.md) · [声音判据](../adr/059-audio-evidence.md) · [时基验证](../../tests/time-review.test.mjs) · [实际声画对照](../../tests/time-review-render.test.mjs)

用 `viewer` 打开当前报告，把需要修改和有意保留的设计分别记录到具体帧上。[批注、定位与改稿](27-REVIEW-DESK.md)
