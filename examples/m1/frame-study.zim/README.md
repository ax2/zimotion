# 两路采帧，能快多少？

一部 45 秒的无声科普信息图。六个镜头说明 ZiMotion 如何用两个 Worker 采集同一段 48 帧的影像，以及在一次固定设备基准中观察到的耗时与内存变化。工程为 1920×1080、30 fps、1350 帧。把工程副本的宽高对调，六镜会重新排成竖版。

用 `node scripts/zimotion.mjs quality examples/m1/frame-study.zim output/study-review` 复核各镜头的首帧、中点和末帧。默认数据下，实验设计、采集耗时和实验结论在动画结束后留出阅读时间，末帧可能提示 `repeated_sample`。更换数据后请同时检查横竖版的长标签。

| 时间 | 镜头 | 画面与依据 |
|---|---|---|
| 0–5 秒 | question | 叠放的帧卡引出问题，片名由 JSON 的两行标题决定。 |
| 5–12 秒 | design | 展示帧数、分辨率数、冷启动轮数和测试机器。 |
| 12–22 秒 | bars | 四根柱子从共同的零点生长，按分辨率比较单路、双路的采集耗时中位数。 |
| 22–32 秒 | dispatch | 两名 Worker 各采集一个连续区间，按原帧号归序。进度线示意分工。 |
| 32–40 秒 | stages | 按实际耗时分配色带，默认展示 1080p 双路第 2 轮的启动、采集、写 PNG、编码核验。合计为四段计时之和。 |
| 40–45 秒 | finding | 比较 1080p 两种配置的采集耗时与峰值提交内存，显示原始记录的位置。 |

## 从工程导出

在已安装依赖并完成 `pnpm build` 的引擎目录运行。MP4 需要带 libx264 的 FFmpeg。预览和静态图只需 Chromium。

```sh
pnpm zimotion export examples/m1/frame-study.zim output/study.zim --include README.md
pnpm zimotion check output/study.zim --frame 560
pnpm zimotion snapshot output/study.zim output/study-chart.png --frame 560
pnpm zimotion preview output/study.zim output/study-review --frame 100 --frame 330 --frame 560 --frame 870 --frame 1130 --frame 1320
pnpm zimotion render output/study.zim output/study-jobs --workers 2 --wait
```

预览命令返回离线页面和六张 PNG 的路径。渲染命令等待视频解码校验完成，返回 `output.video` 和流信息。

将同一篇文章做成公众号封面时，可以保留标题，在横版和方版之间独立选择风格与效果。例如用工程线框配发光效果制作横版，用纸张颗粒制作方版。

```sh
pnpm zimotion cover output/study-blueprint.png --title "两路采帧，能快多少？" --subtitle "同一段 48 帧影像的冷启动实测" --style blueprint --effect glow --format wide
pnpm zimotion cover output/study-editorial.png --title "两路采帧，能快多少？" --subtitle "同一段 48 帧影像的冷启动实测" --style editorial --effect grain --format square
```

## 改数据、单位或文案

编辑导出副本的 `assets/study.json`。默认 12 行采样取自引擎仓库的 `docs/benchmarks/m0-windows.csv`。原记录包括每帧分位数等字段，本工程只带入图表和结论所用的列。在 Windows、Ryzen 7 H 255、固定 Chromium 软件光栅上，对同一份 Mixed 工程按两种分辨率、两种 Worker 数分别冷启动三次。

- `title` 是开场两行文案。`source` 是各镜页脚来源，`reference` 是结论镜头中的原记录位置，`machine` 描述测量环境。
- 每行的时间字段始终存毫秒。`timeUnit` 可设为 `s` 或 `ms`，影响图上刻度、数值和结论。`detailRound` 选择阶段色带使用的实测轮次。
- 每个分辨率均需提供单、双 Worker 的相同轮次，使用同一帧数。采集柱值分别取各组中位数。结论用大分辨率两组的中位数作差。内存取 Windows 进程组峰值提交字节，除以 1,048,576 得到 MiB。画面数字在计算后才舍入。
- 要看数据变化，可在测试副本中将 1080p 双路的三行 `capture_ms` 都改成 `4000`，把 `timeUnit` 改为 `ms`，把来源改为“实验复测”。第四根柱子将显示 4000 ms，结论显示节省 4437 ms。这些改数仅用于测试。

有意编辑后，在工程副本目录执行下列 PowerShell 命令更新对应素材摘要，再运行检查、预览或渲染。

```powershell
$manifest = Get-Content -Raw -Encoding utf8 assets/manifest.json | ConvertFrom-Json
($manifest.assets | Where-Object id -eq 'study-data').sha256 = (Get-FileHash assets/study.json -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Resolve-Path assets/manifest.json), ($manifest | ConvertTo-Json -Depth 5))
```

## 字体和许可

场景、图形、数据与程序随 ZiMotion 以 MIT 许可提供。工程内置 Noto Sans SC 2.04 可变字体的 WOFF2 子集，含本片文字、示例改稿用字和可打印 ASCII。新增汉字前请确认字形覆盖，必要时替换或扩展授权字体并更新清单摘要。原始字体摘要记录在 `assets/manifest.json`，字体遵循 [SIL Open Font License 1.1](assets/OFL.txt)。
