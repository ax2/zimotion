# ZiMotion · 每一帧，都可定位

ZiMotion 的 30 秒科技宣传片。原生画幅为 1920×1080、30 fps、900 帧。工程副本的宽高对调为 1080×1920 后，标题和图形会按竖屏重新排版。

| 时间 | 镜头 | 画面 |
|---|---|---|
| 0–4 秒 | origin | 固定种子的粒子沿目标位置收束，字标从中心显现。 |
| 4–9 秒 | globe | 随局部帧旋转的线框球体，信号沿示意链路移动。 |
| 9–15 秒 | chip | 三块芯片展开，标注工程快照、场景求值和 PNG 帧。 |
| 15–22 秒 | metrics | 三组指标依次出现，展示本片的 6 镜头、30 fps、900 帧。 |
| 22–27 秒 | pulse | 多层波纹和扫光随帧推进，切入品牌页。 |
| 27–30 秒 | brand | 品牌字标落定，提示通过 CLI 开始创作。 |

球体和芯片使用 Canvas 2D 投影，链路是示意线。这份 M1 基础版为无声视频，专业 3D 与音乐节拍对齐在后续作品中验收。

## 导出 PNG、预览和成片

在已安装依赖和 Chromium 并完成 `pnpm build` 的 ZiMotion 目录运行。MP4 还需要支持 libx264 的 FFmpeg。

```sh
pnpm zimotion export examples/m1/signal.zim output/signal-source.zim --include README.md
pnpm zimotion check output/signal-source.zim --frame 269 --frame 270
pnpm zimotion preview output/signal-source.zim output/signal-review --frame 77 --frame 192 --frame 380 --frame 585 --frame 742 --frame 868
pnpm zimotion snapshot output/signal-source.zim output/signal-chip.png --frame 380
pnpm zimotion render output/signal-source.zim output/signal-jobs --workers 2 --wait
```

预览命令返回离线页面路径，成片命令在 FFmpeg 校验完成后返回 `output.video`。逐帧位置及镜头源帧可以用 `pnpm zimotion inspect output/signal-source.zim --frame 380` 查看。

## 修改芯片镜头

在导出工程的 `scenes/chip.ts` 中，把第三层的名称由“PNG 帧”改为“PNG 输出”，并将其表面色从 `#ad5337` 改为 `#257c77`。重新导出第 380 帧，核对标签和芯片色。第 192、585 帧可作为前后镜头的对照。改稿验证比较这些实际 PNG，工程级检查点的局部复用由 M4 验收。

## 素材与许可

图形由本工程代码绘制，场景和图形以 MIT 许可提供。内置字体为 Noto Sans SC 2.04 的 WOFF2 可变字体子集，包含本片文案、改稿示例和可打印 ASCII。新增汉字时须确认字形覆盖。原始字体摘要见素材清单，授权随工程提供。[字体授权](assets/OFL.txt)
