# ZiMotion Architecture Decision Records — Register

ADR-001 至 013 保留立项记录，实际评审结论见 [M0](../M0.md#退出评审)。后续契约按编号独立维护。

## ADR-001 — 独立自研引擎

**状态：** Accepted by product decision  
**决定：** 不复用其他视频产品的核心代码、运行时或核心框架。使用通用基础设施。  
**原因：** 控制架构复杂度、依赖和长期维护边界。  
**代价：** 需要自行实现项目模型、时间运行时、调度和质量系统。

## ADR-002 — TypeScript 为核心语言

**状态：** Proposed  
**决定：** 以 TypeScript 为主要开发语言。  
**原因：** 同时适配 CLI、SDK、HTML 场景、Agent 工具和浏览器 Runtime。  
**待验证：** 包构建、Worker、跨平台二进制依赖。

## ADR-003 — 整数帧时间模型

**状态：** Proposed / M0 validation  
**决定：** 内部使用整数帧，FPS 使用有理数。  
**原因：** 避免浮点秒误差，支持任意帧定位和边界一致性。  
**待验证：** 音频采样时间、非整数帧率和时间轴转换。

## ADR-004 — Project Model 为统一工程协议

**状态：** Proposed  
**决定：** TS API、HTML/CSS、内置 AI 和外部 Agent 共用 Project Model。  
**代价：** 必须设计 Schema 版本和迁移。

## ADR-005 — HTML/CSS 为一等创作接口

**状态：** Accepted by product decision  
**决定：** HTML 场景运行于受控 Chromium，通过 Frame Bridge 接受目标帧。  
**待验证：** CSS、视频、字体、WebGL 和异步资源确定性。

## ADR-006 — TypeScript API 为一等创作接口

**状态：** Accepted by product decision  
**决定：** 提供声明式 TS API，编译到 Project Model/Scene Runtime。  
**待验证：** API 形态、编译边界和错误映射。

## ADR-007 — Chromium + Playwright + FFmpeg

**状态：** Proposed  
**决定：** Chromium 提供网页渲染，Playwright 控制浏览器，FFmpeg 负责编码/封装。  
**边界：** 这些是通用基础设施，不是外部视频产品运行时。  
**待验证：** 浏览器版本锁定、截图稳定性、跨平台打包和许可。

## ADR-008 — 自研确定性动画运行时

**状态：** Proposed  
**决定：** 动画由帧求值，不能由实时播放状态作为正式渲染的权威来源。  
**待验证：** Spring、状态型模拟、随机数和 WebGL 行为。

## ADR-009 — 双 AI 入口

**状态：** Accepted by product decision  
**决定：** 内置 AI 创作与外部 Agent 创作同等重要，共享项目与渲染服务。  
**待验证：** Provider 抽象、MCP 工具边界和异步 Job。

## ADR-010 — GUI 后置

**状态：** Accepted by product decision  
**决定：** M0/M1 仅做预览、关键帧和诊断工具，完整编辑器后置。  
**原因：** 避免在工程格式和 API 未稳定前开发 UI。

## ADR-011 — 缓存基于内容哈希与依赖图

**状态：** Proposed  
**决定：** 不以文件 mtime 作为唯一缓存依据。  
**待验证：** 字体、插件、浏览器、GPU 和跨镜头依赖如何纳入键。

## ADR-012 — 质量系统作为标准工作流

**状态：** Proposed  
**决定：** 静态、视觉、运动、音频和整片检查进入正式流程。  
**待验证：** 自动评分与人工盲评相关性。

## ADR-013 — MIT

**状态：** Accepted by user  
**决定：** ZiMotion 仓库使用 MIT。  
**约束：** 第三方依赖、字体、图片、音乐、模型和示例素材仍需单独审查许可。

## ADR-014 至 020 · 可移植工程与渲染

[工程边界](../adr/014-portable-project.md) · [加载器](../adr/015-project-directory-loader.md) · [静态图片](../adr/016-static-images.md) · [图层与局部帧](../adr/017-layered-project.md) · [动画组合](../adr/018-animation-composition.md) · [渲染作业](../adr/019-render-jobs.md) · [本地作者接口](../adr/020-authoring-cli.md)

## ADR-021 · 可接手的创作简报和分镜

M2 第一阶段接受独立版本的创作方案。内置 Provider 和外部 Agent 共用校验及工程生成，用同一 v2 工程预览和渲染。[契约](../adr/021-creative-planning.md)

## ADR-022 · 本地 MCP

本机外部 Agent 通过标准输入输出调用同一应用服务，在指定工作区交接方案、PNG 和作业。[契约](../adr/022-local-mcp.md)
