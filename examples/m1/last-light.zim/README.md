# 末班灯

雨夜，一名送灯人赶到末站，用随身的灯芯点亮站灯。30 秒原创动态漫画，1920×1080，30 fps，900 帧。将工程副本中的宽高改为 1080×1920，可输出竖版。气泡换到人物上方，三格漫画由左一右二重排为上下三格。

| 时间 | 镜头 | 内容与做法 |
|---|---|---|
| 0–4 秒 | district | 从站区远景推进，雨线分前后两层，人物剪影逐渐显出颜色。 |
| 4–9 秒 | closeup | 放大同一个人物绘图，保留帽子、围巾与提灯。HTML 旁白在下方独立显示。 |
| 9–15 秒 | dialogue | 两个 HTML 对白气泡依次进场，避开面部和提灯。 |
| 15–22 秒 | contact | 送灯人沿台阶上行，速度线汇到站灯。第 528–530 帧为冲击画面，第 531 帧回到夜景，站灯随后亮起。 |
| 22–27 秒 | panels | 灯、角色和站区组成三格漫画，各自裁剪，并依次出现。 |
| 27–30 秒 | chapter | 章节标题以暖色纸面收尾。 |

工程使用 v2 镜头与图层。画面为 TypeScript Canvas，气泡和旁白为独立的透明 HTML 场景。人物使用同一份本地插图，站区、人物和前景雨线独立移动。雨线位置来自固定种子和目标帧。基础版输出为无声视频。

## 预览和导出

在已安装依赖与 Chromium 的 ZiMotion 目录完成 `pnpm build`，然后运行：

```sh
pnpm zimotion export examples/m1/last-light.zim output/last-light-source.zim --include README.md
pnpm zimotion inspect output/last-light-source.zim --frame 370
pnpm zimotion preview output/last-light-source.zim output/last-light-review --frame 90 --frame 205 --frame 370 --frame 529 --frame 592 --frame 759 --frame 875
pnpm zimotion snapshot output/last-light-source.zim output/last-light-dialogue.png --frame 370
pnpm zimotion render output/last-light-source.zim output/last-light-jobs --workers 2 --wait
```

预览返回离线页面位置。视频需要支持 libx264 的 FFmpeg，实际路径和核验信息由 `output.video` 与 `output.stream` 返回。

## 改对白和画面

在导出的工程副本中，把 `scenes/lettering.html` 的第二句替换为“马上就亮起来。”，再比较第 370 帧。第 205 帧的旁白、动作帧和多格排版可作为对照。HTML 源文件由加载器直接读取。编辑 `assets/courier.svg` 或 `assets/district.svg` 后，须在 `assets/manifest.json` 更新对应的 SHA-256。新增文字应确认字体覆盖。

人物和站区均为本项目原创插图，以 MIT 许可提供。内置 Noto Sans SC 2.04 可变字体子集包含本片文案、改稿用字与可打印 ASCII。原字体摘要记录在素材清单中，授权文本随工程交付。[字体授权](assets/OFL.txt)
