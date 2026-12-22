# ZiMotion Engineering Tasks

## 1. 编号与优先级

- ZM-001–099：M0。
- ZM-101–199：M1。
- ZM-201–299：M2。
- ZM-301–399：M3。
- ZM-401–499：M4。
- ZM-501–599：M5。
- ZM-601–699：M6。

P0：里程碑关键；P1：本阶段重要；P2：增强；P3：未来。

每个 Issue 必须包含 Objective、Scope、Out of Scope、Dependencies、Technical Requirements、Acceptance Criteria、Tests、Deliverables。

## 2. M0 — Technical Validation

| ID | 任务 | 优先级 | 依赖 |
|---|---|---|---|
| ZM-001 | Monorepo 初始化 | P0 | — |
| ZM-002 | CI 与测试基础设施 | P0 | 001 |
| ZM-003 | Project Schema 初稿 | P0 | 001 |
| ZM-004 | FrameClock | P0 | 001 |
| ZM-005 | Timeline Core | P0 | 004 |
| ZM-006 | Animation Evaluator | P0 | 004,005 |
| ZM-007 | Scene Graph 原型 | P0 | 003,006 |
| ZM-008 | Chromium Runtime | P0 | 001 |
| ZM-009 | HTML Frame Bridge | P0 | 004,008 |
| ZM-010 | TypeScript Scene API | P0 | 003,007 |
| ZM-011 | Frame Capture | P0 | 008,009 |
| ZM-012 | FFmpeg Encoder 原型 | P0 | 011 |
| ZM-013 | Determinism Tests | P0 | 004,009,011 |
| ZM-014 | Render Benchmark | P0 | 011,012 |
| ZM-015 | Architecture ADR Review | P0 | 003–014 |
| ZM-016 | M0 Demo Projects | P0 | 015 |

### ZM-001 — Monorepo 初始化

目标：在 `D:\work\zimotion` 建立仓库骨架。

范围：
- pnpm workspace。
- TypeScript 基础配置。
- 根级 lint/typecheck/test/build。
- README、MIT LICENSE、.gitignore。
- 基础目录和包命名规则。

验收：
- 新环境按 README 可安装。
- workspace 可识别。
- 构建和测试命令可运行。
- 不包含密钥、私人文件和媒体临时产物。

### ZM-004 — FrameClock

目标：实现整数帧和 FPS 有理数时间模型。

验收：
- 支持 seek。
- 支持 30000/1001 等 FPS。
- 访问顺序不影响当前时间上下文。
- 边界和换算测试齐全。

### ZM-009 — HTML Frame Bridge

目标：受控 HTML Scene 可按指定帧更新。

验收：
- `setFrame()` 完成后才允许截图。
- 字体和资源加载有屏障。
- 不受控动画可检测。
- 固定环境重复帧比较通过。

### ZM-013 — Determinism Tests

必须覆盖：
- 随机顺序帧访问。
- 重复帧。
- 正反向 seek。
- 串行/并行。
- 冷/热缓存。
- 字体延迟。
- 图片/视频资源延迟。
- 渲染中断和恢复。

## 3. M1 — Engine MVP

| ID | 任务 | 优先级 | 依赖 |
|---|---|---|---|
| ZM-101 | Project Loader | P0 | M0 |
| ZM-102 | Project Validator | P0 | 101 |
| ZM-103 | Nested Scene Support | P0 | 007 |
| ZM-104 | Layer System | P0 | 103 |
| ZM-105 | Advanced Timeline | P0 | 005 |
| ZM-106 | Animation Composition | P0 | 006 |
| ZM-107 | DOM Renderer | P0 | 008,103 |
| ZM-108 | SVG Renderer | P0 | 103 |
| ZM-109 | Canvas Renderer | P0 | 103 |
| ZM-110 | HTML Runtime 完善 | P0 | 009 |
| ZM-111 | TypeScript API 完善 | P0 | 010 |
| ZM-112 | Browser Worker Pool | P1 | 008,011 |
| ZM-113 | Frame Cache | P1 | 011,014 |
| ZM-114 | Render Scheduler | P0 | 112 |
| ZM-115 | FFmpeg Compositor | P0 | 012 |
| ZM-116 | CLI 基础命令 | P0 | 101,114,115 |
| ZM-117 | Project Export | P1 | 101 |
| ZM-118 | Render Recovery | P1 | 114 |
| ZM-119 | Quality Checker | P1 | 102,107,115 |
| ZM-120 | M1 Acceptance Suite | P0 | 101–119 |

## 4. M2 — AI 与 Agent

| ID | 任务 | 优先级 | 依赖 |
|---|---|---|---|
| ZM-201 | AI Provider Interface | P0 | SDK |
| ZM-202 | Provider Configuration | P0 | 201 |
| ZM-203 | Prompt Understanding | P0 | 201 |
| ZM-204 | Creative Brief Generator | P0 | 203 |
| ZM-205 | Storyboard Generator | P0 | 204 |
| ZM-206 | Asset Planner | P1 | 205 |
| ZM-207 | Scene Generator | P0 | 205,111 |
| ZM-208 | AI Workflow Orchestrator | P0 | 204–207 |
| ZM-209 | MCP Server | P0 | SDK,116 |
| ZM-210 | Agent Skills | P0 | SDK,209 |
| ZM-211 | Async Job Management | P0 | 114,209 |
| ZM-212 | AI Preview Review | P1 | 119,208 |
| ZM-213 | AI Edit Workflow | P1 | 208,211 |
| ZM-214 | Internal/External Parity Tests | P0 | 208–213 |
| ZM-215 | 版本化参数与命名输出。任意工程声明尺寸、媒体种类和全局取帧点。 | P0 | 101、111 |
| ZM-216 | 一次编译，多画幅输出。CLI/MCP/SDK 共享参数覆盖、样张和后台作业。 | P0 | 211、215 |
| ZM-217 | TS/HTML 通用起点，安全区、几何适配、Canvas 初始化与中英文适配排版。 | P0 | 107、111 |
| ZM-218 | 外部 Agent 读取源程序，校验摘要，在新目录写改稿。未审阅前不执行。 | P0 | 117、209 |
| ZM-219 | 可选逆序像素检查，保留差异图与实测偏差。 | P0 | 119、212 |
| ZM-220 | 本地素材导入和随附许可，场景加载、格式校验与转码。 | P0 | 206、218、402 |
| ZM-221 | 按已安装版本发现公开场景 SDK 声明和类型依赖。 | P0 | 209、217 |
| ZM-222 | 离线上下文与明确选择的活动来源。保留本地摘要，按需提供工程 Schema。 | P0 | 218、221 |
| ZM-223 | 内置 Provider 提交通用 TS/HTML 文件提议，严格校验并发布待审工程。 | P0 | 201、207、218、222 |
| ZM-224 | 用独立离线报告比较两份工程的活动源码、资产和许可，禁止执行。 | P0 | 213、218 |
| ZM-225 | 一份源码的参数组、跨规格同帧采样、像素记录和离线选择。 | P0 | 216、219、321 |
| ZM-226 | 传递选定的完整输入，按原摘要复现单帧图片与正式影片。 | P0 | 218、225 |
| ZM-227 | v2 可选控件声明。类型、选项、范围、步长与 Unicode 长度校验。 | P0 | 216 |
| ZM-228 | TS、HTML 与 Agent 共享输入检查、约束及初始值。原有工程兼容。 | P0 | 227、218 |
| ZM-229 | 启动只读本机预览，固定源文件，控制并发与关闭，复用正式渲染。 | P0 | 228、219 |
| ZM-230 | 切画幅、逐帧调参、错误恢复、导出参数及与 CLI 和双进程正式帧对照。 | P0 | 229、226 |
| ZM-231 | 对 CSV 和版本化 JSON 的每行输入做类型和范围检查，预估图片、视频与帧数。 | P0 | 227、228 |
| ZM-232 | 锁定表和工程摘要，冻结资源、规格和记录，阻止数据变化后误交付。 | P0 | 231、218 |
| ZM-233 | 接入 CLI、SDK、MCP，统一后台认领、状态、取消和恢复。 | P0 | 232 |
| ZM-234 | 每条独立执行、核验和诊断，视频样帧取自正式编码序列。 | P0 | 233、219 |
| ZM-235 | 交付可离线查看的多规格索引、原图、影片与可回放参数。 | P0 | 234、226 |
| ZM-236 | 原文与用户要求生成带引用、保留项和视觉意图的可审口播稿。 | P0 | 201、203–205 |
| ZM-237 | 逐句合成或录音，按实际采样建立镜头、字幕和音轨，离线移交。 | P0 | 236、311、314、326 |
| ZM-238 | 让程序作者从时间线创作 TS 或 HTML，保留校时稿和独立封面。 | P0 | 237、221–224 |
| ZM-239 | 内置创作流程与外部 Agent 交接，共用稿件、检查和渲染。 | P0 | 208、214、238 |
| ZM-240 | 独立原文到有声片与封面，核验成片、字幕、音轨及离线改稿。 | P0 | 239、321 |
| ZM-241 | 受控视觉回看、限定返修预算和版本选择。 | P0 | 239、421 |
| ZM-242 | 20 篇留出原文的三路径对照、独立盲评和可追溯成本。[本机技术试验及评审工具](31-AUTHORING-BENCHMARK.md)已实现，独立留出和受众验证待办。 | P0 | 240、241 |
| ZM-243 | [选帧核对原文](../adr/068-selected-story-references.md)，只带选中镜头的引句和口播，复用审片摘要与批注。 | P0 | 236、241 |
| ZM-244 | [模型用量](../adr/069-provider-usage.md)，按调用分别记录成功和失败的用量、耗时与未知值。 | P0 | 239、241、242 |
| ZM-245 | [按输出检查样帧](../adr/070-output-proof-checks.md)，从一份快照生产多画幅图像，核对实际交付 PNG、独立诊断和审片交接。 | P0 | 219、241 |
| ZM-246 | [离线交付](../adr/071-portable-handoff.md)，核对已完成的各项媒体，按需打包字幕、稿件、可编辑工程及实际参数，移位复现。 | P0 | 235、240、245 |
| ZM-247 | [分阶段选模型和一次编译纠错](../adr/072-program-repair.md)，限制请求、文件与诊断，保留原稿和实测配音。 | P0 | 239、240、244 |
| ZM-248 | [复核文字相交](../adr/073-text-overlap.md)，按最终画幅比较场景文字、图层和字幕，审片页定位冲突，不改变出片。 | P0 | 212、245、408 |
| ZM-249 | [长程序完整接收](../adr/075-live-program-stream.md)，真实模型从原文和实测配音创作待审程序，取消或断流后可接着已有工程工作。 | P0 | 239、244、247 |
| ZM-250 | [让改稿作者看图](../adr/076-visual-program-review.md)，按需选择审片与改稿模型，授权同一组选帧，验证实际画面的变化。 | P0 | 241、243、249 |
| ZM-251 | [实测字幕改动](../adr/077-caption-response.md)，逐轨检查场景对字幕文字的响应，定位被遮挡或被常量替代的帧。 | P0 | 240、250 |
| ZM-252 | [三维主体留位取景](../adr/078-stage-framing.md)，按真实投影放入构图范围，支持标题、字幕留白和多姿态取景。 | P0 | 238、245、250 |
| ZM-253 | [整片原帧核对与停顿定位](../adr/080-frame-sequence.md)，普通渲染成功时汇总每个镜头的连续停顿，供审图与改稿复查。 | P0 | 112、118、245、250、321 |
| ZM-254 | [逐句映射设计帧](../adr/081-cue-map.md)，用实测字幕活动区间适配原动作，在同稿重配音和改变帧率时核对画面。 | P0 | 240、251、253 |
| ZM-255 | [建议复看帧](../adr/084-suggested-frames.md)，在实测样帧里兼顾异常、镜头和局部动作，保留作者手动换选和明确授权。 | P0 | 241、250、251 |
| ZM-256 | [在成片原图中检查局部改动](../adr/087-region-comparison.md)，读两次成功作业的全部原帧，找出变动区间与具体位置。 | P0 | 253、356 |
| ZM-257 | [按背景选择排字位置](../adr/088-text-placement.md)，在一张或多张画面上检查主体留白、候选色与局部纹理。 | P0 | 245、248 |

验收题必须包含用户自定义画幅和自定义绘制程序。更换主题不应引发 Core、Runtime、Renderer、CLI 或 MCP 题材分支变更。样片用于比较能力和发现缺陷，单纯新增样片不标记引擎任务通过。

## 5. M3 — Professional Visual System

| ID | 任务 | 优先级 |
|---|---|---|
| ZM-301 | Base Visual Components | P0 |
| ZM-302 | Typography Components | P0 |
| ZM-303 | Shape and Path System | P0 |
| ZM-304 | Transition Library | P1 |
| ZM-305 | Particle System | P1 |
| ZM-306 | Shader Effects | P1 |
| ZM-307 | Camera Motion | P1 |
| ZM-308 | Three.js Adapter | P1 |
| ZM-309 | 3D Model Loader | P1 |
| ZM-310 | Font and Typography Manager | P0 |
| ZM-311 | Audio Timeline | P0 |
| ZM-312 | Audio Mixer | P1 |
| ZM-313 | Subtitle System | P0 |
| ZM-314 | TTS Provider | P0 |
| ZM-315 | Music/SFX Provider | P2 |
| ZM-316 | 12 Style Systems | P1 |
| ZM-317 | Visual Example Gallery | P1 |

### 按作品验收的增量任务

| ID | 交付和范围 | 前置条件 | 验收和测试 |
|---|---|---|---|
| ZM-318 · P0 | 两套独立图形与动作进入分镜，保留旧方案。 | 207、301、303 | 同一简报改主体后轮廓和节奏可辨，邻镜、反向定位、触发峰值均有对照。 |
| ZM-319 · P0 | 同题的横方公众号封面和横竖视频。 | 318、302、310 | 新入口覆盖固定种子、不同种子、长标题、无 Key、独立构图。交付小图、全图和改稿证据。 |
| ZM-320 · P0 | 将主动作与声音落点一起编排。 | 311、312、318 | 实测分数帧率边界、静音兼容、音视频解码和尾音。 |
| ZM-321 · P0 | 为交接提供帧级联系表和复看记录。 | 212、407、411 | 标出已测帧、切镜与峰值。以故意出错工程验证，避免将抽样当作全片通过。 |
| ZM-323 · P0 | 首次创作一步得到实图和可编辑程序，向 Agent 提供扩写方法。 | 209、318、319 | 从空工作目录一次本地调用得到两种方向、双封面和横竖工程。输入校验、拒绝覆盖、无 Key、程序改稿和复看有证据。 |
| ZM-322 · P1 | 将验证过的视觉方法推广到五类作品。 | 316、317、319–321 | 每类有可改工程、来源、质量与独立观众记录。正式风格不重复计算配色。 |
| ZM-324 · P0 | 让场景直接组合色彩、镜头、弹簧、粒子和光效。 | 217、219、301、305、307 | [数值回归](../../tests/visual.test.mjs)核对明度、透明边缘、分数帧率、速度连续性、随机访问、辉光范围及固定噪声。 |
| ZM-325 · P0 | 参数曲面和扫掠网格、可编程材质、灯光与清理。 | 303、306、324 | [实图测试](../../tests/visual-render.test.mjs)核对深度与遮挡、投影与反射、清理异常、Worker 一致性。再从文档和独立 TS 程序验收多规格生产。 |
| ZM-326 · P0 | 全局多轨字幕与逐词数据，SRT/VTT 导入导出，SDK、CLI 与 MCP。 | 311、313 | 分数帧率、时基边界、跨镜头与回放，抽样覆盖和失真报告。 |
| ZM-327 · P0 | 标题与字幕的实际字形测量和均衡分行。 | 302、310、326 | 横竖屏、中文标点、长词和组合字符，字幕层质量检查。 |
| ZM-328 · P0 | 本机视频选片、双摘要核对和连续解码。 | 220、320 | 时间戳、B 帧、VFR、独立 RGB、PCM 对照。错误和中断不发布残件。 |
| ZM-329 · P0 | 程序读帧、变速、停留、倒放、循环。 | 219、328 | 大帧号和非整数速率、TS/HTML 切换、多画幅与逆序取帧。 |
| ZM-330 · P0 | 作业大资源快照与迁移。 | 328、329 | 旧版回读、重复内容去重、更改和丢失检测、移走源片后双进程输出。 |
| ZM-331 · P0 | 测量 SVG、折线、纯函数曲线。 | 303 | 多轮廓、椭圆弧、非法文法、封口和原生曲线数值对照。 |
| ZM-332 · P0 | 按弧长运动、局部描边及可控形变。 | 331 | 逆序取样、可调方向跨度、反向与同形异序。 |
| ZM-333 · P0 | 实际测量路径文字与墨迹，允许按字组排版。 | 327、331 | 组合字符、反向、最小字号溢出、测量与实际像素。 |
| ZM-334 · P0 | 二维路径生成有宽度、拱高、起伏和扭转的带面。 | 325、331 | 接缝、单位法向、深度独立于绘制顺序和跨 Worker 一致。 |
| ZM-335 · P0 | 计算标题、标志等保留区域以外的最大等比留位。 | 333 | 40 组穷举对照、重叠、无解、锚点、多画幅实图。 |
| ZM-336 · P0 | v2 Layer 声明复用运动片段。 | 304 | 兼容旧工程，支持五类运动组织、范围和附加字段校验，Agent 上下文附关联 Schema。 |
| ZM-337 · P0 | 计算每层的局部运动、源时钟和矩阵。 | 336 | 采样可逆、入点偏移、横竖输出与变换栈。 |
| ZM-338 · P0 | 在场景 SDK 生成和求值过渡声明。 | 337 | 六种进出场、延迟、边界和序列化回读。 |
| ZM-339 · P0 | 对组实现独立透明合成与混合。 | 337 | 重叠区透明度、嵌套预算、裁剪、顺序与旧工程兼容。 |
| ZM-340 · P0 | 变换后使用线性、径向、扇形蒙版。 | 338、339 | 比对程序内逐帧绘制，覆盖硬边、软边及全显全隐。 |
| ZM-341 · P0 | 将字形外包框映射到最终画面。 | 339、340 | 区分字号、越界和过渡中揭示不全。 |
| ZM-342 · P0 | 在审片与改稿时补取实际合成中的关键时刻。 | 337、341 | 覆盖局部动画与父层区间，限制枚举，报告漏采，双 Worker 有声影片逆序复核。 |
| ZM-343 · P0 | v2 镜头入口的可选转场声明，按需编译图层。 | 338、339 | 六种切换，覆盖边界、素材余量、连续切点、深度预算与旧工程。 |
| ZM-344 · P0 | 普通图层定帧，保留父级动画与全局声画时钟。 | 337 | 单帧、冻结嵌套组、错误入点、子树选择与乱序检查。 |
| ZM-345 · P0 | 审片与帧检查支持镜头转场与定帧组。 | 342–344 | 检查余量、实际尾帧策略、转场中段、完成帧和冻结区间。 |
| ZM-346 · P0 | SDK、CLI、MCP 共享单镜头的转场设置、替换和删除。 | 218、343 | 旧版升到 v2 副本，写入确定的字节顺序，拒绝过期请求和目标冲突。 |
| ZM-347 · P0 | 审查改动范围与声音、字幕时序。 | 345、346 | 双 Worker 输出，逐帧比较邻镜，无关帧全部相同。 |
| ZM-348 · P0 | 拉丝金属的方向跟随 U、V 和表面变换。 | 306、325、334 | 闭合切线、镜像、退化、非等比变换、亮斑主轴与旧网格。 |
| ZM-349 · P0 | 独立调整清漆和底材，在助手中发现参数。 | 306、348 | 方向光、反射板、天空、同帧复查、关闭兼容与模块范围。 |
| ZM-350 · P0 | 固定网格超采样，保留表面细亮边。 | 325、349 | 透明边、线性平均、奇数尺寸、内存限制、定位与释放。 |
| ZM-351 · P0 | 按场景收紧深度范围。 | 307、325 | 薄层前后关系、变换实例、相机裁切与空场景。 |
| ZM-352 · P0 | [带状环境反射](../adr/079-environment-bands.md)，让光带随几何、材质与机位变化。 | 325、348、349 | 颜色、方向、粗糙度、叠层、边界、旧工程兼容及同机位实图。 |
| ZM-353 · P0 | [程序化曲面蒙版](../adr/082-surface-inlay.md)，在同一张网格上绘制不同材质和浅浮雕。 | 325、348、350、352 | 实图检验缩小过滤、表面方向、运动、实例共享、兼容、跨 Worker 及资源释放。 |
| ZM-354 · P0 | [三轴连续噪声](../adr/083-noise-field.md)，按固定种子生成可平铺的图案与可循环的运动。 | 305、353 | 接缝数值、负坐标、分层、旧序列兼容、跨 Worker 和实际画幅。 |
| ZM-355 · P1 | [按交付选择 MP4 画质](../adr/085-video-quality.md)，验证原创程序中细线、渐变和颗粒的压缩损失。 | 112、233、245、253、353 | 单片、批量、恢复、原帧和声音一致性，交接后复现与错误输入。 |
| ZM-356 · P0 | [从实际亮点生成定向光芒](../adr/086-light-streaks.md)，保留标题与半透明字幕区的对比。 | 305、352、353 | 方向、衰减、保护区、透明层、连续运动、原帧对比、兼容与乱序渲染。 |

[范围、取舍和退出条件](../DELIVERY-PLAN.md) · [设计和风险清单](13-ART-DIRECTION.md)

## 6. M4 — Quality & Performance

| ID | 任务 | 优先级 |
|---|---|---|
| ZM-401 | Scene Dependency Graph | P0 |
| ZM-402 | Asset Content Hashing | P0 |
| ZM-403 | Incremental Rendering | P0 |
| ZM-404 | Cache Invalidation | P0 |
| ZM-405 | Worker Pool Optimization | P1 |
| ZM-406 | Render Recovery | P1 |
| ZM-407 | Contact Sheet | P1 |
| ZM-408 | Visual Review | P1 |
| ZM-409 | Motion Review | P1 |
| ZM-410 | Audio Review | P1 |
| ZM-411 | Quality Report | P0 |
| ZM-412 | AI Quality Director | P1 |
| ZM-413 | Safe Automated Repair | P2 |
| ZM-414 | Performance Regression CI | P1 |
| ZM-415 | 恢复前校验引擎、环境和内容摘要，完成视频后清理所属帧，失败时保留断点。 | P0 |
| ZM-416 | 复查指定区间的每一帧，标明长片盲点、镜头与生效输入，支持双版本锁定。 | P0 |
| ZM-417 | 同帧对照两版，列出意外变化、实测差异图与像素范围，保留可移动的本地证据。 | P0 |
| ZM-418 | 同镜头按连续帧检查停留和闪烁，按镜头定位实测变化峰值。 | P1 |
| ZM-419 | 按全局采样位置追踪静音、峰值、削波，两版声音独立于画面比较。 | P1 |
| ZM-420 | 直接打开离线报告，查看同帧划分和差异，对单张图片、实测帧和警告做批注。 | P0 |
| ZM-421 | 让 CLI、MCP 和 SDK 以相同范围传递已核对批注，拒绝串稿、错误参数和越权文件。 | P0 |

## 7. M5 — Plugin Ecosystem

| ID | 任务 | 优先级 |
|---|---|---|
| ZM-501 | Plugin Manifest | P0 |
| ZM-502 | Plugin SDK | P0 |
| ZM-503 | Plugin Loader | P0 |
| ZM-504 | Local Plugin Installer | P1 |
| ZM-505 | Dependency Resolver | P1 |
| ZM-506 | Permission Model | P0 |
| ZM-507 | Plugin Isolation | P0 |
| ZM-508 | Official Example Plugins | P1 |
| ZM-509 | Plugin Developer Docs | P1 |

## 8. M6 — Release

| ID | 任务 | 优先级 |
|---|---|---|
| ZM-601 | Windows Packaging | P0 |
| ZM-602 | macOS Packaging | P0 |
| ZM-603 | Linux Packaging | P0 |
| ZM-604 | npm Release Pipeline | P0 |
| ZM-605 | CLI Release | P0 |
| ZM-606 | MCP Release | P0 |
| ZM-607 | Skills Release | P0 |
| ZM-608 | Documentation Site | P1 |
| ZM-609 | License Audit | P0 |
| ZM-610 | Security Audit | P0 |
| ZM-611 | Compatibility Matrix | P0 |
| ZM-612 | 1.0 Release Acceptance | P0 |

## 9. 并行边界

可并行：
- Project Schema 与 FrameClock 的接口设计。
- FFmpeg 原型与基础 Scene Runtime。
- AI Provider 抽象与 Engine 原型。
- 文档、CI、基准测试框架。

接口冻结后可并行：
- TypeScript API 与 HTML Runtime。
- SVG、Canvas 和基础组件。
- CLI 与 MCP 服务层。
- 音频系统与视觉组件。

单一 Owner：
- Project Schema。
- FrameClock。
- 公共 SDK 类型。
- RenderJob 状态机。
- 插件权限模型。

多 Agent 不得同时修改同一核心协议。

## 10. Definition of Done

- 功能符合 Scope。
- 类型检查通过。
- 单元/集成测试通过。
- 错误处理完整。
- 文档和示例更新。
- 性能影响评估。
- 许可证和安全影响检查。
- PR 审查完成。
- 渲染任务附真实帧/视频、日志和视觉测试结果。

## 11. Issue 模板

```markdown
# [ZM-XXX] Title

## Objective
## Scope
## Out of Scope
## Dependencies
## Technical Requirements
## Acceptance Criteria
- [ ] ...
## Tests
## Deliverables
## Risks
```

## 12. M0 初始执行顺序

ZM-001 → ZM-002 → ZM-003/004 → ZM-008 → ZM-005 → ZM-006 → ZM-007/009 → ZM-010 → ZM-011 → ZM-012 → ZM-013/014 → ZM-015 → ZM-016。

M0 验收前不大规模开发组件库、3D、完整 AI 或 GUI。
