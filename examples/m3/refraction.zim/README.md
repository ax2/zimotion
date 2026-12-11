# 折光

ZiMotion 的第一支专业视觉标杆样片。原创机械光圈由拉丝金属、蓝灰色玻璃和 11 片曲面叶片组成。光沿金属倒角扫过，镜头再进入玻璃，最后由缠绕的金属带和撞击落地的粒子完成收束。

## 参考到画面的取舍

| 参考案例 | 提取的做法 | 《折光》中的验证 |
|---|---|---|
| 《The Crown》片头 | 以微距、暗部和边缘高光逐次交代材质，再揭示整体。 | 第一镜只给出部分壳体，第二镜才交代玻璃下的叶片。片尾保留完整轮廓和充足的阅读时间。[创作团队与成片档案](https://www.oneclub.org/awards/adcawards/-award/27329/the-crown/) |
| Territory Studio 的 Volvo ES90 发布片 | 先做独立的金属与玻璃材质试验，通过改变光源和观察距离确认它们各自的质感。 | 暖色长条反射交代拉丝金属，偏冷的掠射光和屏幕空间折射说明玻璃的厚度。两者共用同一个灯光环境。[制作过程](https://territorystudio.com/project/volvo-es90-reveal/) |
| ManvsMachine 的 iMac Pro 创作 | 用程序结构贯穿造型、运动和细节。 | 旋转剖面生成倒角与壳体。由同一条空间曲线生成带材边缘、厚度和运动，横竖版沿用同一组几何。[案例](https://mvsm.com/project/imac-pro) |
| OpenPBR 与 Material Motion | 区分金属反射与绝缘体透射，让运动依次引导注意力。 | 屏幕空间折射与金属高光分开求值。镜头先移动，缠绕随后发生，粒子最后接管注意力。核心光照按各自的材质响应独立设计。[OpenPBR](https://academysoftwarefoundation.github.io/OpenPBR/) · [Material Motion](https://m1.material.io/motion/material-motion.html) |

第一轮实渲染发现背景有一条突兀的地平线，同时玻璃的青色盖住了机械结构。第二轮把地台边缘融入环境光，提高折射层的透过率，对叶片建出弯曲法线，并放大材质镜头。金属微纹以屏幕导数抑制远处闪烁。开场、片尾和横方封面均通过实际取帧审看。

## 分镜与渲染

| 工程时间 | 镜头 | 视觉动作 |
|---|---|---|
| 0–4 秒 | edge | 金属倒角微距，光源滑过弧面。 |
| 4–9 秒 | glass | 切到玻璃和叶片，打开整个外形。 |
| 9–14.5 秒 | wrap | 实体金属带沿空间曲线绕过光圈。 |
| 14.5–19 秒 | impact | 金属微粒从交汇区发散，触地后反弹并逐渐散开。 |
| 19–24 秒 | signature | 运镜放缓，字标和产品在各自留白处停稳。 |

1920×1080、30 fps、720 帧。画面使用场景内 WebGL 2。固定时间步为 1/120 秒，粒子由种子初始化，并预先保存运动结果。碰撞求值覆盖粒子与地台。玻璃通过读取场景色与深度计算屏幕空间折射，地台使用柔化的近似阴影。模型、材质、灯光和字幕皆为项目代码生成。这支样片为无声版。

在安装依赖、Chromium 与 FFmpeg 并完成 `pnpm build` 的 ZiMotion 目录运行：

```sh
pnpm zimotion export examples/m3/refraction.zim output/refraction-source.zim --include README.md
pnpm zimotion preview output/refraction-source.zim output/refraction-review --frame 67 --frame 200 --frame 375 --frame 492 --frame 684
pnpm zimotion render output/refraction-source.zim output/refraction-jobs --workers 2 --wait
```

横竖版视频和两种封面从同一份工程导出。复制源工程，分别将宽高改成 `1080×1920`、`1880×800` 或 `1080×1080`。两个封面均取第 684 帧，使用 `pnpm zimotion snapshot <工程> <图片.png> --frame 684`。标题与主体位置按画幅重新排布。

`scenes/motion.ts` 控制镜头和粒子，`scenes/geometry.ts` 控制剖面与缠绕形体，`scenes/light.ts` 控制色彩、软光和反射。独立素材只有内置的 Noto Serif SC 字体子集，源字体为 2.02。项目代码与原创模型、图形遵循 MIT。[字体授权](assets/OFL.txt)
