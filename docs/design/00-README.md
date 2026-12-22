# ZiMotion 设计与工程索引

2026-12-15 · 本目录承接 Complete Design Baseline 1.1。历史材料保存在原资料包。工作区和 GitHub 的实际进展由交付记录维护。

| 需要决定的事 | 入口 |
|---|---|
| 这次做什么、做到哪一步 | [交付计划](../DELIVERY-PLAN.md) · [当前产品与架构](../PROJECT-PLAN.md) · [运行命令](../../README.md) |
| 谁要用、要做成什么样 | [愿景](01-PRODUCT-VISION.md) · [PRD](02-PRD.md) · [竞品研究](12-COMPETITIVE-RESEARCH.md) |
| 如何让 Agent 编写任意程序并批量交付 | [程序创作与验收](14-PROGRAM-AUTHORING.md) · [接口决策](../adr/029-program-outputs.md) |
| 如何从一段原文得到口播、原创场景和多种封面 | [编导、配音与程序](29-NARRATION.md) · [选帧核对与改稿](30-VISUAL-CRITIQUE.md) · [离线交付](33-HANDOFF.md) |
| 如何对比不同创作路线与成本 | [匿名评审](31-AUTHORING-BENCHMARK.md) · [模型用量](32-PROVIDER-USAGE.md) |
| 如何知道本机有哪些可用接口、审阅 AI 写的程序 | [AI 编程与审阅](17-ASSISTED-AUTHORING.md) · [协议](../adr/037-program-assistance.md) · [源码比较](../adr/038-source-comparison.md) |
| 如何按同一时刻比较参数并交接选稿 | [同帧选稿](18-COMPARE-INPUTS.md) · [协议和上限](../adr/039-compare-inputs.md) |
| 如何让人和 AI 共同调整参数 | [调参操作](21-INPUT-CONTROLS.md) · [控件契约](../adr/044-program-controls.md) · [本地预览](../adr/045-local-tuning.md) |
| 如何从表格交付多批图片和短片 | [表格和恢复操作](22-BATCH.md) · [输入契约](../adr/046-batch-records.md) · [作业生命周期](../adr/047-batch-jobs.md) |
| 如何从已有视频选片并控制播放 | [选帧与声音](20-VIDEO.md) · [时基](../adr/042-video-import.md) · [作业大资源](../adr/043-snapshot-blobs.md) |
| 如何导入素材并让画面响应混音 | [素材与声音](15-MEDIA.md) · [全局时基](../adr/033-audio-timeline.md) |
| 如何导入、导出和渲染字幕，按词驱动动画 | [字幕及排版](19-CAPTIONS.md) · [时序](../adr/040-caption-tracks.md) · [字形测量](../adr/041-text-layout.md) |
| 如何控制形体、质感、灯光和动力学 | [视觉编程](16-VISUAL-TOOLS.md) · [运动与后期](../adr/035-visual-primitives.md) · [曲面与灯光](../adr/036-parametric-surfaces.md) |
| 拉丝和清漆怎么分开调，细边断线和闪点怎么排查 | [材质与细节](28-MATERIALS.md) · [测试](../../tests/material-render.test.mjs) |
| 如何沿线运动、排字、展开立体带面并保持留白 | [路径和文字](23-PATHS.md) · [弧长](../adr/048-measured-paths.md) · [立体带面](../adr/049-path-typography-ribbons.md) · [主体留位](../adr/050-clearance-layout.md) |
| 如何让两个独立程序同屏、转场并定位被裁掉的标题 | [图层与转场](24-COMPOSITING.md) · [控制](../adr/051-layer-composition.md) · [隔离](../adr/052-isolated-compositor.md) · [抽帧](../adr/053-composite-coverage.md) |
| 如何给相邻镜头换转场并保留时间线 | [镜头编辑](25-TRANSITIONS.md) · [时钟与余量](../adr/054-shot-transitions.md) · [离线改稿](../adr/055-transition-edit.md) |
| 如何复查一个切点，找出误改的画面 | [逐帧对照](26-REVIEW.md) · [范围](../adr/056-review-sampling.md) · [差异图](../adr/057-review-changes.md) |
| 如何找出一帧闪烁、画面停顿、静音或邻镜声音变化 | [复看声画](26-REVIEW.md#检查运动和声音) · [运动](../adr/058-motion-evidence.md) · [混音](../adr/059-audio-evidence.md) |
| 如何在画面上写意见并交给 AI | [离线审片](27-REVIEW-DESK.md) · [页面](../adr/060-review-desk.md) · [批注交接](../adr/061-review-feedback.md) |
| 图片和视频怎样才算好 | [同题设计与评审卡](13-ART-DIRECTION.md) · [风格系统](04-VISUAL-SYSTEM.md) · [五类作品](05-SHOWCASE-BENCHMARKS.md) |
| 如何实现与回归 | [技术设计](03-TDD.md) · [ADR](10-ADR-REGISTER.md) · [质量计划](11-QUALITY-TEST-PLAN.md) · [M0 实测](../M0.md) |
| 怎么组织工作 | [路线图](07-ROADMAP.md) · [任务编号](08-TASKS.md) · [工程规范](../../AGENTS.md) · [创作提示](06-PROMPT-COOKBOOK.md) |

公开仓库 [ax2/zimotion](https://github.com/ax2/zimotion) 遵循 [MIT](../../LICENSE)。已交付公共接口以版本化 Schema、ADR 和对应的验收工程为准。PRD 与技术设计中标明的未来接口供规划使用。

## 已确认的项目决策

1. 产品名称 ZiMotion，属于 Zicode 产品矩阵。
2. 本地代码目录 `D:\work\zimotion`。
3. GitHub 目标 `ax2/zimotion`，公开开源。
4. MIT 许可证。
5. 不复用其他视频产品的核心代码、运行时或核心框架实现。
6. 内置 AI 创作与外部 Agent 创作同等重要。
7. 完整可视化编辑器后置。
8. TypeScript API 与 HTML/CSS 都是一等创作接口。
9. 第一阶段优先 Engine、确定性渲染和 M0 技术验证。
10. 无 AI Key 时，CLI 仍能渲染代码工程。
