# 字有回声

20 秒中文动态文字练习，960×540，30 FPS，共 600 帧。主题是用字的出现、间距和重量表现声音。横屏中排字与印纹左右并置，竖屏中上下排列。文字与印纹在独立图层渲染，镜头引用相同源工程的不同区间。

| 工程帧 | 镜头 | 画面 |
|---|---|---|
| 0–89 | imprint | 四个字依次显现，弧形印纹慢慢展开 |
| 90–209 | spacing | “行与行之间”配合留白和短句 |
| 210–329 | weight | 深底反白，标题从轻字重进入重音 |
| 330–479 | rhythm | 疏朗与紧密的字距交替，第 402 帧换句 |
| 480–599 | echo | 字与弧线收束到“回声” |

从已构建的仓库执行 `pnpm render:project examples/m1/echo.zim output/echo --resume`。单帧检查可用 `pnpm image examples/m1/echo.zim output/echo-270.png --frame 270`。在工程副本将宽高改为 540×960 后，使用同一命令和新的输出路径即可导出竖屏。

文案、排版、SVG 与 Canvas 图形由本项目创作。工程附带 Noto Sans SC 的可变字重 WOFF2 子集，仅覆盖示例文案，更换文案时应按需更新字体与素材摘要。原字体的来源、版本和摘要见素材清单。字体采用 SIL Open Font License 1.1。[字体项目](https://github.com/notofonts/noto-cjk) · [随附许可](assets/OFL.txt) · [素材清单](assets/manifest.json)
