# ZiMotion Roadmap

[交付记录](../DELIVERY-PLAN.md)维护完成状态。M0、M1 已验收。当前优先交付模型从内容到成片的创作流程。引擎新增能力由真实创作失败和可复用需求驱动。五类作品和陌生题材用于衡量覆盖面。以下为各里程碑的整体范围。

## 原则

Engine First；先验证再扩展；双创作接口；内置 AI 与外部 Agent 平等；完整 GUI 后置；里程碑必须有退出条件。

## M0 — Technical Validation

目标：证明核心技术路径成立。

- Monorepo、CI、测试基建。
- Project Schema 初稿。
- FrameClock。
- Timeline。
- Animation Evaluator。
- Chromium Runtime。
- HTML Frame Bridge。
- TypeScript Scene API 原型。
- Frame Capture。
- FFmpeg 编码。
- 确定性与性能测试。
- ADR 审查。
- 三个 Demo：TS、HTML、Mixed。

退出条件：TS 和 HTML 使用同一时钟；随机访问帧；重复帧比较；可生成 MP4；关键风险有结论。

## M1 — Engine MVP

目标：无 AI 即可独立创作和渲染。

- Project Loader/Validator。
- Scene Graph、Scene、Shot、Layer。
- 完整 Timeline/Animation。
- TS API、HTML Runtime。
- DOM/SVG/Canvas。
- Browser Worker。
- Frame Capture、基础 Cache。
- FFmpeg Compositor。
- CLI。
- 工程检查。
- 五类基准作品的可运行版本。

退出条件：开发者可以用两种接口创建、检查、预览和渲染工程。

## M2 — AI & Agent

目标：内置 AI 与外部 Agent 都能完成创作闭环。

1. 原文与要求 → 可追溯口播稿 → 实际语音 → 可编辑的视觉程序与多规格交付。见 [ADR-065](../adr/065-narrated-programs.md) 和[本地交付与重建](33-HANDOFF.md)。
2. 在授权范围内给模型[实际画面和检查提示](30-VISUAL-CRITIQUE.md)。限定次数和开销，检查返修改进，允许保留原稿。声音质量仍需听审。
3. 在至少 20 篇未用于开发的文本上比较原分镜、直接编程、审片后编程。记录独立完成率、事实、声画同步、视觉盲评、局部返修、耗时与成本。模板不适用也要计入结果。[首轮技术试验和离线评审](31-AUTHORING-BENCHMARK.md)已就绪。正式验证需另取独立留出原文及目标受众反馈。

内置 AI：Provider Registry、Prompt Understanding、Creative Brief、Script、Storyboard、Asset Plan、Scene Generator、Workflow Orchestrator、Preview Review、Edit Workflow。

外部 Agent：Skills、MCP、CLI JSON、SDK、Async Job、Project/Scene/Asset/Render/Review 工具。

- [输入声明和调参](21-INPUT-CONTROLS.md)让人能在 AI 编写的工程里调整构图、材质或文案并取回参数。将快速连续编辑、改稿回放、导出一致性和本地会话关闭列入回归。
- [按表生产](22-BATCH.md)使相同程序可以交付多份数据和规格。用未知列、超限值、混合规格、失败恢复和跨进程竞争测试。下一阶段先测真实清单的耗时、空间和改动成本，再评估调度扩展。

退出条件：两种入口生成兼容工程，共享组件、检查和渲染服务。

## M3 — Professional Visuals

- 基础组件。
- Typography。
- [路径和主体留位](23-PATHS.md)。SVG 轮廓、距离、切线、形变、截段、路径文字和可布光带面共享数据。用多画幅重排、输入变化和原生测量验证。
- [图层与转场](24-COMPOSITING.md)。组合独立程序、混合和隔离组，按局部帧变换与揭示，审查时间覆盖和文字裁切。使用[单镜头编辑](25-TRANSITIONS.md)保持原时间线，增删替换过渡并报告源余量。
- [审片与复看](26-REVIEW.md)。抽样长片、锁定原稿和改稿、核对短区间与遗漏时段。结合实际画面诊断运动、声音及作者认可的例外，再扩大批量交付。
- [运动与声音复看](26-REVIEW.md#检查运动和声音)。检查实测帧对和混音，定位一帧异常、停帧、静音、削波和被误改的邻镜音轨。声音另外与编码输出听审。
- [离线批注](27-REVIEW-DESK.md)。核对实测画面、导出保留意见或修改要求并在下次审阅前验证。缺少真实 Provider 与独立创作宿主的效能评估时，继续保留 M2 的验收项。
- Particle。
- Shader。
- Camera Motion。
- 原生参数曲面、扫掠、材质与可编程布光。第三方适配需以模型和动画导入需求为依据。
- [定向反射与画面细节](28-MATERIALS.md)。先用单灯、反射板和深度夹具检验材质行为，再用无预设的新程序验证静帧、运动和构图。
- 3D Model Loader。
- 字体与中文排版。
- Audio Timeline/Mixer。
- [短视频素材](20-VIDEO.md)按显示序号选片、确定性合成、提取同期声及工程迁移。继续评估长镜头的存储成本、声音变速与按需读取。
- 多轨 SRT/VTT、逐词时序与叠加。后续审查阅读时间、字形和遮挡，评估听写与人工校正。
- 以 12 种风格做跨题材验收，分别检查哪些视觉控制能迁移到陌生程序。

用[同题双提案](13-ART-DIRECTION.md)在可移交的用户程序中验证美术方向。交付重点是每个陌生程序都能组合形体、材质、光影、运动、文字、声音和检查能力。跨题材验收只记录证据和缺口。

退出条件：五类代表作品均以实际成片、静态图、关键帧墙和可编辑工程通过视觉与技术验收。[视觉标杆](04-VISUAL-SYSTEM.md#11-成片目标与第一支视觉标杆) · [质量验收](11-QUALITY-TEST-PLAN.md#专业视觉成片验收)

## M4 — Quality & Performance

- Dependency Graph。
- Asset Hash。
- Incremental Rendering。
- Cache Invalidation。
- Worker Pool。
- Recovery。
- Contact Sheet。
- Visual/Motion/Audio Review。
- Quality Report。
- AI Quality Director。
- Safe Repair。
- Performance Regression CI。

退出条件：确定性、缓存、恢复、质量检查和性能回归测试通过。

## M5 — Plugin Ecosystem

- Manifest。
- Plugin SDK。
- Loader。
- Local Installer。
- Dependency Resolver。
- Permission Model。
- Isolation。
- 官方示例和文档。

退出条件：第三方示例插件可按权限运行。

## M6 — 1.0 Release

- Windows/macOS/Linux 打包。
- npm/CLI/MCP/Skills 发布。
- 文档站和示例。
- 许可证、安全审查。
- 兼容性矩阵。
- 性能基准。
- Release Acceptance。

## GUI

完整 GUI 后置。M0/M1 仅做预览、关键帧、Contact Sheet 和诊断页面。后续优先评估与 ZiStudio 集成。

## 调整机制

每个里程碑结束时检查技术假设、未达标项、架构返工、依赖和下一阶段接口。未满足退出条件不得仅因日程推进而关闭里程碑。
