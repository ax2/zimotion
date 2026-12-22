# ZiMotion Technical Design Document

> 技术设计修订 · 2026-12-15 · 下文保留长期目标。可执行接口见[命令与 SDK](../../README.md)，技术选型以[实测记录](../M0.md)为据。

## 1. 架构目标

自主拥有 Project Model、Scene Runtime、FrameClock、Timeline、Animation Evaluator、Render Scheduler、Asset Graph、Quality System。使用通用基础设施，不依赖其他完整视频产品。

### 一次编译，多种输出

工程 v2 可声明命名输出与标量输入。CLI、MCP 和 SDK 共用输入校验，应用服务只读取一次源码和素材。在独立且不可变的模型中解析各目标，层级时间线保留局部帧，输出记录保留全局取样帧。后台剪辑使用同一快照，等待和恢复沿用 Job 接口。源码读取和版本化改稿只做依赖扫描、编译和工程校验，不执行场景。视觉程序位于用户工程和可选模板，Core 和 Renderer 不判断题材。详见 [ADR-029](../adr/029-program-outputs.md)、[ADR-030](../adr/030-frame-design-tools.md)、[ADR-031](../adr/031-agent-source-revision.md) 与 [ADR-032](../adr/032-verify-seek.md)。

### 把核验过的产物移交给下一位作者

[文字相交检查](../adr/073-text-overlap.md)在 Application 层按帧汇合已变换的图层行框和合成字幕位置，浏览器在页面内对照重复绘字。检查器将相交矩形和两侧的局部证据写入质量报告。离线检查页用容器尺寸同步计算画幅和标记位置。编辑器、取样器、出片器共用同一份检查结果。

[按画幅检查](../adr/070-output-proof-checks.md)将每张交付 PNG 绑定到一次真实捕获。具名视频的作业成功记录另含成片摘要和编码前指定帧摘要。[离线交付](../adr/071-portable-handoff.md)复用原始工程读取、作业最终状态、输入与编译快照校验、字幕序列化和源码发布。默认只复制经核对的媒体并生成离线页和清单。源码、完整稿件和选定字幕必须分别指定。离线页不执行工程代码。

## 2. 技术栈

| 领域 | 选择 | 状态 |
|---|---|---|
| 语言 | TypeScript | 已确定 |
| Runtime | Node.js 24.12+ | CI 使用 Node 24 |
| Package | pnpm workspace | 设计基线 |
| Build | TypeScript 编译器与 Schema 复制脚本 | 已采用 |
| Browser | Chromium | 设计基线 |
| Automation | Playwright | 设计基线 |
| Graphics | DOM/SVG/Canvas/WebGL2 | 设计基线 |
| 3D | WebGL2 与可编程几何 | 首版原生场景 SDK，第三方适配后续评估 |
| Encoding | FFmpeg | 设计基线 |
| Tests | Node 原生测试与 Playwright | 已采用 |
| Schema | JSON Schema + TS types | 设计基线 |

[依赖锁文件](../../pnpm-lock.yaml)记录实际版本。媒体编码器由宿主提供。性能需注明测试环境。

## 3. 模块结构

目前代码分为 core、browser、application，CLI 和 MCP 入口位于 scripts。主线由模型编写普通工程的场景代码。旧 Creative v1 的样式继续由随引擎发布的受控源文件实现。静态图和短片共用 FrameClock、浏览器和资源屏障。以下列表是未来职责拆分草案。

```text
apps/cli
apps/mcp-server
packages/schema
packages/project
packages/compiler
packages/core
packages/runtime
packages/timeline
packages/animation
packages/graphics/{dom,svg,canvas,webgl}
packages/browser-runtime
packages/renderer
packages/frame-capture
packages/render-scheduler
packages/cache
packages/compositor
packages/three
packages/effects
packages/transitions
packages/components
packages/templates
packages/assets
packages/typography
packages/audio
packages/subtitles
packages/quality
packages/ai
packages/ai-providers
packages/storyboard
packages/creative-director
packages/plugin-sdk
packages/sdk
```

初期按职责保持模块边界，不为目录数量而拆包。

## 4. Project Model

`.zim` 为目录工程：

```text
project.zim/
  zimotion.json
  scenes/
  assets/manifest.json
  assets/{images,videos,audio,fonts,models}/
  styles/
  scripts/
  plugins/
  cache/
  output/
  reports/
```

核心实体：Project、Composition、Scene、Shot、Layer、Element、Timeline、Track、Animation、Effect、Asset、AudioTrack、Caption、Camera、RenderConfig、RenderJob。

Scene 是渲染组织单元，Shot 是叙事镜头，不能混为一谈。

### 4.1 时间规范

- 内部整数帧。
- FPS numerator/denominator。
- `durationFrames`。
- 区间 `[startFrame,endFrame)`。
- 秒仅用于输入和展示，进入核心后换算。
- 所有舍入和边界规则必须有测试。

## 5. 双创作接口

### 5.1 TypeScript

目前用 [defineScene](../../packages/core/src/scene.ts) 注册按帧求值的回调，清单定义镜头和依赖。以下是预期的高级 API 草案。

```ts
defineProject({
  width: 1920,
  height: 1080,
  fps: { numerator: 30, denominator: 1 },
  scenes: [defineScene({
    id: "intro",
    durationFrames: 150,
    children: []
  })]
});
```

### 5.2 HTML/CSS

HTML Scene 通过 `window.zimotion.onFrame(callback)` 收帧。以下接口为概念说明，当前契约见[桥实现](../../packages/browser/src/bridge.ts)。

```ts
interface FrameContext {
  frame: number;
  fpsNumerator: number;
  fpsDenominator: number;
  timeSeconds: number;
  durationFrames: number;
  random(seed: string): number;
}

interface HTMLFrameBridge {
  setFrame(frame: number): Promise<void>;
  getContext(): FrameContext;
  waitUntilReady(): Promise<void>;
}
```

HTML 与 TS 共享项目级模型、时间、资源、调度和导出协议，但不强制把所有 DOM 节点转换成结构化 Element。

### 5.3 HTML 确定性约束

正式渲染不得依赖真实墙钟、未种子随机数、不受控 timeout/rAF/CSS Animation、未定位的视频播放状态或未加载资源。受控 API、静态检查、字体/资源屏障和 Deterministic/Interactive 两种运行模式必须实现。

## 6. Runtime

### 6.1 FrameClock

唯一权威时间来源。支持 seek、帧率有理数和任意帧访问。

### 6.2 Animation

纯求值优先：

```ts
interface Animation<T> {
  evaluate(frame: number): T;
}
```

支持 Keyframes、Easing、Interpolation、Sequence、Parallel、Stagger、Repeat、Reverse、Spring、Path、Morph。状态型模拟需有预计算或可恢复状态策略。

### 6.3 Determinism

- D1：逻辑状态确定。
- D2：固定环境逐帧一致。
- D3：跨环境视觉接近，定义容差。

结构化 2D 目标 D2；WebGL/3D 需要单独定义测试容差。

## 7. Renderer

Pipeline：

1. Project Loader
2. Validator
3. Compiler
4. Scene Resolver
5. Timeline Scheduler
6. Frame Scheduler
7. Browser Worker
8. Frame Capture
9. Cache
10. Compositor
11. Output Validator

每个 Worker 有独立浏览器上下文、场景状态、资源状态和错误通道。跨帧状态模拟必须显式支持状态恢复或预计算。

## 8. 缓存与增量渲染

缓存：Asset Cache、Compile Cache、Frame Cache。

缓存键应包含场景代码、Project Model、素材哈希、字体、插件版本、Runtime 版本、渲染参数和环境信息。依赖图负责失效传播。不得仅依赖 mtime。

## 9. Audio / Subtitle / Assets

v2 可选 `audio` 使用全局帧边界，在 48 kHz 时基上按绝对偏移分块混合。只向场景发送该帧电平、采样边界与活动事件。离线 PCM、静帧、作业和逐帧检查共用混音器。成片可包含 AAC，先核对 H.264 展示时间和 AAC 有效区间，再完整解码两路。已覆盖增益、声道平衡、淡入淡出、裁剪与偏移，动态压低背景声和响度归一化后续验证。[ADR-033](../adr/033-audio-timeline.md)

[视频导入](../adr/042-video-import.md)先验证源文件摘要和显示时基，再核对采样点或连续画面的解码像素、序号与 PTS。按需提取 PCM，索引和去重资源走原有 Manifest。场景用有理数时间在索引上二分查找，不在场景里启动解码器。[大资源作业](../adr/043-snapshot-blobs.md)保存任务内的独立二进制与摘要索引，恢复时逐项核验，仍能读旧任务。

[全局字幕](../adr/040-caption-tracks.md)与音轨都基于全局整数帧。导入 UTF-8 SRT、VTT 时从绝对毫秒换算帧，工程中有序存放字幕与可选逐词起点。场景通过 FrameContext 获得活动轨。自动字幕只在画面合成后叠加。自绘可以用同一套[文字测量](../adr/041-text-layout.md)控制多行中文、字形与安全区。视频额外采样字幕进出点，记录单句与词的时间覆盖。

Asset Manifest v1 记录 ID、路径、MIME、内容摘要、来源和授权。导入服务随结果另附音频采样信息。分辨率、处理状态与依赖属于后续扩展。生成式素材需固化成工程内文件后参与正式渲染。[ADR-034](../adr/034-import-assets.md)

## 10. Graphics / 3D

- DOM：布局和文字。
- SVG：矢量、路径、遮罩。
- Canvas：自定义图形、粒子。
- WebGL2 提供原生网格、相机、深度、灯光和投影。材质使用微表面近似与艺术调色。可继续自定义着色器。
- 由网格切线建立局部反射方向，叠加独立的介质涂层。旧网格保留逐面估算。按需从变换后的包围盒收紧相机范围，独立采样面在线性光下按覆盖率合成。[方向与清漆](../adr/062-layered-materials.md) · [空间采样](../adr/063-spatial-sampling.md) · [深度区间](../adr/064-depth-precision.md)。

[视觉编程 SDK](16-VISUAL-TOOLS.md) 的颜色、运动、几何与像素处理可独立求值。阶段性重用静态几何，每帧以当前物体列表重建缓冲。每个场景独占 Stage。切镜、关闭和异常时，Frame Bridge 按注册的相反顺序执行清理，并释放上下文。渲染器等待清理至多三秒。数值计算和画布适配边界见 [ADR-035](../adr/035-visual-primitives.md)，深度、光照与资源生命周期见 [ADR-036](../adr/036-parametric-surfaces.md)。未来如接入 Three.js，仍由 ZiMotion 提供时间与清理策略。

## 11. AI 双入口

[视觉审片](../adr/066-visual-critique.md)从已核验的质量报告和原帧像素生成指定帧的缩略图，按展示的请求摘要校验选帧和图片。Responses 视觉请求默认只含审片说明、画面和必要的检测信息。另选[原文依据](../adr/068-selected-story-references.md)时，校验整份稿件与镜头、字幕的关系，在请求及其摘要中加入所选镜头的引句和口播句。可选的程序改稿复用先前版本的源码范围、批注和输入校验。

[编导与配音](../adr/065-narrated-programs.md)将编导请求、可审口播稿和实测时间线分开。内置模型与外部 Agent 使用相同的结构和 SDK，模型输出先限权再编译。语音提供者可单独替换。语音素材和逐句时间固化到 v2 工程，反馈修改沿用现有审片报告、基线摘要和程序改稿。

[一次编译纠错](../adr/072-program-repair.md)由 Application 在校验失败后按显式授权调用程序作者。使用 TypeScript 的结构化位置与错误号，核对所有诊断均属于本次实际改动的已选文件。仅重发这些文件的首稿与原指令、SDK 和诊断坐标。沿用原始基线合并、重编译和发布。默认关闭，CLI 的 `--usage` 单列此次调用。

内置 AI 与外部 Agent 共享 Prompt、Brief、Storyboard、Asset Plan、Project Model、Registry、Validation、Render Job 和 Quality Report。

Provider 必须声明能力。模型凭证只能在受控 Provider 层读取，不得传入场景代码或插件。

[同帧选稿](../adr/039-compare-inputs.md)由 Application 从同一份活动源码选取不同参数和输出。每个参数与画幅组合单独采样，复用正式渲染器。总览按输出、帧号、选项排序。比较解码后 RGBA，逐帧读取基准图。外部助手或用户把完整参数与原始摘要交给单帧或多规格生产，复用已核对的源码快照。

[程序编写](../adr/037-program-assistance.md)复用场景模块清单与源码变更集。调用方选择活跃文件和 SDK 范围。SDK 声明按实际构建提取，提供所选类型的依赖。内置 Provider 只填写完整文件文本，主机保留基线并重新检查权限和摘要。网络与本地 MCP 分离。待审结果与普通改稿都可用[静态对比](../adr/038-source-comparison.md)复核。浏览器实际执行与像素检查是后续独立动作。

## 12. CLI / MCP / Skills

CLI 支持非交互、JSON 输出、退出码、进度、取消和恢复。

现有 CLI 操作见[应用 Schema](../../packages/application/src/authoring-v1.schema.json)，本地 MCP 见 [ADR-022](../adr/022-local-mcp.md)。自动审阅、插件管理和素材生成将在单独契约评审后开放。

[控件约束](../adr/044-program-controls.md)由 Core 校验默认和最终输入。`inputs` 经 Application Service 返回输入与规格，CLI、MCP 共享。前台 [tune](../adr/045-local-tuning.md) 仅显式绑定回环地址并持有不可变工程，同源请求通过同一 Project Model 选择规格和输入。预览在同一个浏览器内串行渲染，参数改变时释放上一个上下文。控制面与场景分开，场景不能决定服务的读写路径。

[数据表预检](../adr/046-batch-records.md)和提交共用程序读取与规格选择。应用层将 CSV 或 JSON 解释为输入增量，冻结源码、资源、记录、规格和渲染模式。Core 和场景只接收一条合并后的输入。[批次](../adr/047-batch-jobs.md)和单片作业共用排他认领、进程状态及取消裁决。完整输出按内容验证再复用，未完成视频按帧恢复。报告的计数单位为记录与输出的组合。

[二维路径](../adr/048-measured-paths.md)在 Core 中转为独立弧长表。TS 与 HTML 从同一 SDK 读位置、切向、截段和形变，在画布上沿线排字，或向 [Stage 提交带面](../adr/049-path-typography-ribbons.md)。图形移动按帧求位置。文本布局提供真实墨迹范围，[主体留位](../adr/050-clearance-layout.md)按矩形几何求解。各过程只使用声明输入和已有绘制上下文。

[v2 图层控制](../adr/051-layer-composition.md)沿用运动片段，用外层局部帧采样。对存在效果的组，[合成器](../adr/052-isolated-compositor.md)在透明缓冲内绘制子树，再对整组应用变换、局部遮罩和混合。图层文字边界经过同一变换栈。Review 和 Quality 按[关键帧与可见区间](../adr/053-composite-coverage.md)补充镜头抽样，同时记录没采到的时间段。

[Shot 的可选转场](../adr/054-shot-transitions.md)会在当前镜头入口编译为临时图层，复用同一合成栈和采样机制。尾帧不足时可以定住前镜头的源时钟。全局声音和字幕继续按工程时间推进。CLI 和 MCP 通过 [setShotTransition](../adr/055-transition-edit.md) 写入同样的清单字节，返回受影响范围和复查帧号。

[审片计划](../adr/056-review-sampling.md)以同一次读取锁定源码、编译并选择画幅，另记录生效输入摘要。离线预览按全局帧号配对。[逐像素检查](../adr/057-review-changes.md)先按文件摘要排除相同文件，必要时解码并统计 RGBA。输出独立全尺寸差异图和最多八行的同帧对照，标明目标外变化。

[运动检查](../adr/058-motion-evidence.md)在前向采集过程中只保留前一帧的完整像素，按镜头和连续性分段，用帧对、连续相同像素区间和单帧峰值提示复核。[声音检查](../adr/059-audio-evidence.md)分块读取混音，复用 WAV 的小端字节序和采样时基。混音器的 `mix` 增加绝对 `peakSample` 与可选 `firstClippedSample`，不改 PCM。单独报告画面和声音的改稿影响。

[本地审片](../adr/060-review-desk.md)与原始报告共存。页面按报告内的相对路径引用正式帧，内嵌数据与可执行脚本分开。浏览器与 Node 共用[批注校验](../adr/061-review-feedback.md)。Application 在组装上下文前核对报告字节、选定程序快照和有效输入，校验帧与镜头的归属。模型输入只增加选定批注和必要的坐标系信息。

MCP 长任务采用 job ID、状态查询、报告和产物获取。Skills 渐进式加载 API、Recipes、Style Guides、Examples 和 Troubleshooting。

## 13. 插件安全

插件声明版本、兼容范围、能力、权限、依赖和参数 Schema。外部插件默认不可信。文件、网络、进程和资源访问受限制。凭证不进入场景运行时。

## 14. 错误和日志

稳定错误码、模块、项目、Scene/Shot、帧范围、原因和修复建议。日志结构化。报告记录运行时、浏览器、操作系统、字体、GPU（可用时）、参数和缓存状态。

## 15. 测试

单元、集成、确定性、视觉回归、性能、跨平台、Agent E2E。重点测试随机帧访问、重复帧、串并行、冷/热缓存、资源延迟和中断恢复。

## 16. 关键 ADR

Project Model、FrameClock、HTML Runtime、TS API、Worker、缓存、音频时基、AI 双入口、插件安全和跨平台发布均需 ADR。
