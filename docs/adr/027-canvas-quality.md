# ADR-027 · Canvas 2D 绘字复核

2026-12-12 · ZM-212、408 · 本地实现

quality 在执行目标帧时记录 Canvas 2D 的 fillText 与 strokeText 调用，以 TextMetrics 墨迹边界、当前绘制矩阵、画布尺寸和 CSS 显示区域推算文字范围。与 DOM 同用安全区、图层裁剪及字号提示。每帧独立采集，在 finally 中恢复原方法。只返回几何量，不记录原文。正式渲染和普通预览继续使用原有调用路径。

本检查针对本帧直接绘制到可见 HTMLCanvasElement 的文字。启动时绘制、预绑定的原生方法、离屏中转、复杂 CSS 变换、路径裁剪、后续覆盖或擦除均可能造成遗漏或误报。检测结果需结合实帧复核。

报告中 example.source 为 canvas 时，node 是本帧可测绘字调用的记录序号。尺寸基于实际字形边界、描边半宽、maxWidth 水平压缩和当前坐标矩阵，再按 CSS 内容盒换算为视口像素。字号使用变换后字体纵轴的长度。每层最多记录 512 次绘制，超过上限或原型不可写时提示 text_scan_limit。textLayers.lines 汇总 DOM 和 Canvas，canvasLines 单列可测绘制数。

Windows 用例使用 1280 × 720 位图、640 × 360 显示区、旋转描边、限宽居中、隐藏的离屏画布及越界文字。三个关键帧与普通预览逐字节一致。
