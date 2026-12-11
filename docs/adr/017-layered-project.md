# ADR-017 · 可寻址镜头、图层与局部帧

2026-12-11 · Accepted for M1 · ZM-103/104，关联 105、107–111。Project Schema 负责人维护工程契约，FrameClock 负责人维护逐帧映射。

工作包 B 需要让同一 HTML 或 TS 场景同时出现在多个镜头和图层中，并从源场景的不同帧开始。v1 的场景直接占用工程时间轴。v2 使用同一个 `zimotion.json` 入口，由 `schemaVersion` 选择解析器。现有 v1 文件、示例和 Frame Bridge 继续工作。

- 工程保留画布、FPS 和总帧数。`shots` 按工程时间顺序连续覆盖全长，每个镜头有独立 ID。`scenes` 是可复用的场景定义表，有唯一 ID 和源时长。叶场景保留 HTML 或 TypeScript 入口。组场景的 `layers` 按数组顺序从底到顶绘制，允许重叠与留空。
- Shot 和 Layer 都用 `scene` 指向定义，并用 `startFrame`、`endFrame` 指定父时间轴的半开区间，用 `sourceStartFrame` 指定源入点。目标源帧为 `父帧 - startFrame + sourceStartFrame`。每一层独立执行该换算。叶场景收到自己的源帧、完整源时长和工程 FPS。
- Layer ID 在组内唯一，实例用镜头 ID 加逐级 Layer ID 寻址。可选的 `clip` 用相对于整个画布的 left、top、right、bottom（0 至 1）给出矩形。嵌套裁剪取交集，变更横竖屏尺寸时保持相对位置。
- 解析阶段检查镜头连续性、源区间、引用、ID 和所有组的循环。每个活动叶实例独立执行帧回调，等待已有资源屏障，透明像素按图层顺序合成到白色底图。首版几何与透明度动画由场景的 CSS、Canvas 或 SVG 按局部帧实现。
- 截图、视频与检查点读取相同的工程快照。用嵌套复用、不同源入点、随机定位、切镜边界、跨 Worker 和横竖屏实际成图验证此契约。后续工作另行定义可复用动画组合与作业生命周期。

Core 的 `createLayerTimeline(project).seek(frame)` 对两版工程均返回镜头和有序叶实例。`upgradeProject(v1)` 返回新的 v2 清单，一个旧 Scene 对应一个同 ID 的镜头和源场景，可先检查结果再保存到工程副本。原始 v1 采集沿用浏览器直接截图。v2 让每个实例在独立的浏览器上下文执行，把透明 PNG 送到专用 Canvas 按绘制顺序合成。该实现每帧有像素传输开销，吞吐量需按实际图层数测量。[v2 Schema](../../packages/core/src/project-v2.schema.json) · [基准工程](../../examples/m1/echo.zim/README.md)
