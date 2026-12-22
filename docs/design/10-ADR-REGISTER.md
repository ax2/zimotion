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

## ADR-022 · 在指定工作区使用本地 MCP

M2 的本地 stdio 工具复用作者服务和作业目录，支持外部 Agent 接手工程、查看实际帧以及重连后恢复渲染。[边界和验收](../adr/022-local-mcp.md)

## ADR-023 和 ADR-024 · 单镜改稿与复查

[改稿](../adr/023-shot-edit.md)保留原方案，[复查](../adr/024-shot-review.md)按镜头区间采样原版和改稿工程。

## ADR-025 · 单工程质量检查

[检测规则](../adr/025-quality.md)记录 PNG 采样、像素阈值和同镜头重复检查。

## ADR-026 · DOM 文本几何检查

[文字复核](../adr/026-text-quality.md)结合实际行框、容器和镜头图层裁剪。

## ADR-027 · Canvas 绘字复核

[Canvas 检查](../adr/027-canvas-quality.md)在帧执行期间收集绘字几何，结合图层裁剪及显示缩放生成提示。

## ADR-028 至 ADR-032 · 通用程序创作与验收

- [028 · 可选视觉方向](../adr/028-art-programs.md)验收模板出图和程序交接。
- [029 · 参数与命名输出](../adr/029-program-outputs.md)允许一份源码跨媒体输出。取代 028 试验中每个画幅单独保留代码的做法。
- [030 · 逐帧设计工具](../adr/030-frame-design-tools.md)把布局、画布和文字适配开放给任意场景。
- [031 · 源码改稿](../adr/031-agent-source-revision.md)允许外部 Agent 以具体版本为基础提交代码。
- [032 · 逆序检查](../adr/032-verify-seek.md)提供可选的顺序依赖证据。

## ADR-033、034 · 用户素材和声音

- [033 · 音频时间轴](../adr/033-audio-timeline.md)定义分数帧率采样、逐帧混音响应、WAV 和 AAC 验证。
- [034 · 导入素材](../adr/034-import-assets.md)定义本地导入、新目录发布、转码和随附许可。

## ADR-035、036 · 自由绘制与运动

- [035 · 色彩、运动与镜头处理](../adr/035-visual-primitives.md)定义解析运动、光色计算、粒子、投影与按像素合成。
- [036 · 可编程曲面、布光和场景清理](../adr/036-parametric-surfaces.md)定义几何、WebGL2 运行与释放边界。

## ADR-037、038 · AI 生成和审阅程序

- [037 · 程序编写](../adr/037-program-assistance.md)规定接口发现、可审查请求和内置、外部共同提交的源码改稿。
- [038 · 静态源码对比](../adr/038-source-comparison.md)规定执行前的改动报告、摘要和展示边界。

## ADR-039 · 方案比较

- [039 · 同帧选稿](../adr/039-compare-inputs.md)规定基准、参数与规格组合、选稿页、选定参数和源版本的正式交付。

## ADR-040、041 · 字幕与文字排版

- [040 · 全局字幕](../adr/040-caption-tracks.md)规定 v2 轨道、按词定位、SRT/VTT 交换、画面叠加与检查覆盖。
- [041 · 字形测量](../adr/041-text-layout.md)规定测量与绘制分离、均衡分行、系统字体与自动叠加的关系。

## ADR-042、043 · 已有视频与作业资源

- [042 · 选片与导入](../adr/042-video-import.md)定义本机素材预检、逐帧解码、选段索引与声音处理。
- [043 · 任务资源](../adr/043-snapshot-blobs.md)定义大作业的独立二进制存放、内容校验和旧快照兼容。

## ADR-044、045 · 可编辑的程序参数

- [044 · 控件约束](../adr/044-program-controls.md)定义 v2 可选元数据、最终值校验与无执行查询。
- [045 · 本机调参](../adr/045-local-tuning.md)定义回环会话、帧请求、关闭与正式出片的一致性。

## ADR-046、047 · 批量生产

- [046 · 数据表](../adr/046-batch-records.md)定义多记录、多规格、工作量预检及双摘要锁定。
- [047 · 启动和恢复](../adr/047-batch-jobs.md)定义共享作业控制、逐项校验和按帧续算。

## ADR-048–050 · 通用路径和排版

- [048 · 弧长与形变](../adr/048-measured-paths.md)定义二维路径的构建、截取和方向。
- [049 · 路径排字和带面](../adr/049-path-typography-ribbons.md)记录两种空间的定位、字组和截面规则。
- [050 · 留位](../adr/050-clearance-layout.md)约定墨迹坐标和等比避让。

## ADR-051–053 · 图层合成与审片

- [051 · 图层控制](../adr/051-layer-composition.md)定义局部时基、变换、揭示与清单声明。
- [052 · 隔离合成](../adr/052-isolated-compositor.md)规定混合边界、缓冲预算与文字诊断。
- [053 · 抽样覆盖](../adr/053-composite-coverage.md)规定过渡检查的预算与报告。

## ADR-054–055 · 单镜头转场编辑

- [054 · 入口转场](../adr/054-shot-transitions.md)规定可用余量、源定帧、临时层时基和恢复点。
- [055 · 修改和回读](../adr/055-transition-edit.md)规定来源锁定、旧工程迁移、退回硬切与复查区间。

## ADR-056–057 · 逐帧审片

- [056 · 选帧与覆盖](../adr/056-review-sampling.md)约定长片预算、连续帧区间和版本锁定。
- [057 · 可见变化](../adr/057-review-changes.md)记录同帧像素比较、联系表与证据范围。

## ADR-058–059 · 运动与声音

- [058 · 运动证据](../adr/058-motion-evidence.md)约定相邻帧变化和异常时间窗。
- [059 · 声音证据](../adr/059-audio-evidence.md)约定有理帧率下的混音分析和改稿对比。

## ADR-060–061 · 离线审片和改稿交接

- [060 · 本地审片页](../adr/060-review-desk.md)约定浏览器显示、文件引用和人的决定。
- [061 · 批注交接](../adr/061-review-feedback.md)规定报告、输入、版本和实际镜头的核对范围。

## ADR-062–064 · 材质与成像

- [062 · 定向高光和涂层](../adr/062-layered-materials.md)约定切线、反射方向与分层材质。
- [063 · 空间采样](../adr/063-spatial-sampling.md)约定采样网格、透明边缘、颜色与资源预算。
- [064 · 相机深度精度](../adr/064-depth-precision.md)约定网格范围与相机裁切。

## ADR-065–077 · 从原文到可编辑交付

- [065 · 口播与视觉编程](../adr/065-narrated-programs.md)按真实配音长度建时间线，交给模型写场景。
- [066 · 选帧审片](../adr/066-visual-critique.md)规定可见图像、批注和返修范围。
- [067 · 创作路线对照](../adr/067-authoring-benchmark.md)约定匿名评审和同题可比条件。
- [068 · 核对原文](../adr/068-selected-story-references.md)仅在明确选用时附上所选镜头的依据。
- [069 · 调用用量](../adr/069-provider-usage.md)保留按请求统计和未知值。
- [070 · 逐画幅检查](../adr/070-output-proof-checks.md)复用实际 PNG 进行诊断。
- [071 · 离线交付](../adr/071-portable-handoff.md)规定成片核对、资料选择与可移植目录。
- [072 · 分阶段选模型和编译纠错](../adr/072-program-repair.md)规定费用开关、诊断范围与最多一次的纠错。
- [073 · 文字相交](../adr/073-text-overlap.md)规定实测行框、跨层比较、标记范围与误报边界。
- [074 · 定向文字](../adr/074-oriented-text.md)按变换后的四角核对文字的真实交集。
- [075 · 长程序接收](../adr/075-live-program-stream.md)规定接收时限、完整响应和中断处理。
- [076 · 看图改稿](../adr/076-visual-program-review.md)规定程序作者接收图片时的选择与授权。
- [077 · 字幕换字](../adr/077-caption-response.md)检查画面是否响应逐轨文字变化。

## ADR-078–087 · 三维表现、时间适配、复看与交付

- [078 · 按网格取景](../adr/078-stage-framing.md)在指定区域内容纳真实几何与多个姿态。
- [079 · 环境反射](../adr/079-environment-bands.md)提供固定世界方向的反射带。
- [080 · 整段帧序列](../adr/080-frame-sequence.md)记录原帧摘要与连续停留。
- [081 · 逐句映射](../adr/081-cue-map.md)把实际字幕时间映回设计帧。
- [082 · 局部材质](../adr/082-surface-inlay.md)按覆盖率控制第二种材质和浅浮雕着色。
- [083 · 连续纹理](../adr/083-noise-field.md)规定独立求值、平铺与循环。
- [084 · 建议复看帧](../adr/084-suggested-frames.md)在实测样帧中挑选检查起点，保留手选和分享边界。
- [085 · 成片压缩质量](../adr/085-video-quality.md)按交付选择 MP4 画质，保留默认编码和原帧。
- [086 · 定向光芒](../adr/086-light-streaks.md)按亮度选择光源，沿多个方向扩散，在排字区内抑制发光与受光。
- [087 · 成片局部核对](../adr/087-region-comparison.md)校验两版原帧，在指定位置汇总整段改动和可选的峰值对照图。
- [088 · 按背景排字](../adr/088-text-placement.md)从作者提供的位置和颜色中选择在各张参考画面里都可用的组合。
