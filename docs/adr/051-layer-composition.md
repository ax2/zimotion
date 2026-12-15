# ADR-051 · 图层的局部合成控制

2026-12-15 · ZM-304、336–338。Owner 为 Core。依赖 [v2 图层](017-layered-project.md)和[动画](018-animation-composition.md)。既有 v1 工程不变。v2 Layer 可选 `composite`，没有该字段的工程继续原路径。场景 SDK v1 增加 `/@zimotion/v1/composite.js`，可在程序内生成同一对象、求值和绘制。

## 目的

程序作者常需要让来自不同场景的图形和文字整体转场。应能在清单内叠放独立的 HTML 和 TS，改变进入方式和混合，不改内部实现。保留既有 Shot 顺切和帧区间约定。切镜前后需要真实重叠时，在一个组内显式安排两层的时间。组的效果不更改工程总时长、音频和字幕。

## 表达方式

- `composite` 为非空对象。可选 `opacity`、`x`、`y`、`scaleX`、`scaleY`、`rotation`、`originX`、`originY`、`blend` 和 `reveal`。每个数值为常量或 [MotionClip](../../packages/core/src/motion.ts)。复用 keyframes、hold、sequence、repeat、reverse 的编译、时长、缓动和边界语义。嵌入清单的动画片段与外部 motion v1 的 clip 保持结构兼容。清单 Schema 以相对路径引用 motion v1。选择 v2 清单时两份 Schema 一同交付给 Agent，回归直接对照 motion v1。所有控制点执行范围校验，避免只验证几个采样帧。
- 效果帧是该层在父场景中的当前帧减 `startFrame`。图像的 `sourceStartFrame` 仅影响源帧。动画超过层尾时截断，早结束时保持末值。位置分量为输出宽、高的比例（各自 ±16），默认 0。缩放为 0.001–64，默认 1。锚点各在 0–1，默认居中。先绕锚点缩放，再按弧度旋转，最后平移。方向遵循 Canvas 坐标系。透明度 0–1，默认 1。输出画幅变化按新尺寸求矩阵。
- `blend` 使用受限的 Canvas 合成模式，默认 source-over。`reveal` 选 wipe、iris 或 clock，`progress` 为 0–1。wipe 按方向与视口投影划开，iris 从中心向最远顶点展开，clock 顺时针扫描。角度为弧度。wipe、iris 可用 0–1 的 `feather` 控制相对软边，进度 0 完全隐去，1 完整显示。支持中心与角度动画。蒙版在目标坐标中计算。
- `compileComposite` 返回校验后的独立声明和按局部整数帧、宽高采样的函数。`transition` 提供淡入、滑入、缩放、线性、圆形和扇形揭示，支持延迟、退出、缓动，输出同一种声明。`paintComposite` 可以把同样的求值结果用于程序内 Canvas 图层。没有新的时间协议。

## 验收

检查非法范围、未知键、循环、极限嵌套、首末帧、源入点、跨父场景、采样顺序、预设展开、序列化回读、旧版工程和多画幅。图层无效果时保留原有像素。正式渲染按[隔离合成](052-isolated-compositor.md)执行。
