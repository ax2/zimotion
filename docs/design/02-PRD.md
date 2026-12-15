# ZiMotion Product Requirements Document

> 产品修订 · 2026-12-15 · MIT · Zicode

## 1. 产品摘要

ZiMotion 是面向开发者、创作者和 AI Agent 的独立程序化图像和视频创作引擎。它将分镜、TypeScript 或 HTML/CSS 转换为可编辑的作品。第一优先级是任意题材的编程、批量交付和反馈修订，公众号封面与短片都是验收场景。[已交付范围](../DELIVERY-PLAN.md) 与下列版本目标分开管理。

AI 的首要产物是可以复看和修改的创作程序。用户只需说明目标与必须保留的内容。程序提供易懂的文字、形体、材质、光照和时间控制，Agent 负责将程序运行到实图与成片并按评审返修。[Remotion 对标任务](12-COMPETITIVE-RESEARCH.md#专项对标-remotion)

### 通用性验收

- 用户不提供风格名时，Agent 能创建源工程、编写新场景、调整数据并选择新的输出尺寸。开发者也可以不用模型完成相同操作。
- 同一个程序既能独立制作一帧图片，也能定义动画时钟和多个输出。改变一个控制值即可生产多版，不复制源码。需要不同构图时，可按输出 ID、种类、实际宽高编程。
- 用户可以给已有视频工程增加跨镜头的字幕，直接叠入画面或让程序在任意画幅读取当前词。导出前查看抽样覆盖、实际文字和画面，另交付可编辑字幕。[字幕与文字排版](19-CAPTIONS.md)
- 作者和助手可将同一工程的任意输入组成多组候选，同时看多个画幅的同一帧，下载完整参数，并按原版本复现样张和成片。[同帧选稿](18-COMPARE-INPUTS.md)
- 内置模型能按明确的文件范围提交待审程序。作者与外部 Agent 可离线获取相同请求、有效版本的 SDK 类型和工程 Schema。源码对比禁止执行场景或工作目录中的脚本。[程序生成与代码审阅](17-ASSISTED-AUTHORING.md)
- 外部创作客户端无需通用文件写入工具就能获取工程接口、改指定源文件、遇到过期版本或编译错误时取得诊断。用户能在新目录审阅改稿，原稿不变。
- 创作者可导入自己的图片、数据、字体和录音。在同一份工程切换出图和视频时，可取任意帧的混音电平、事件及来源位置。试听选段与最终交付可以核对。[素材与声音](15-MEDIA.md)
- 使用者能在普通 TS 或 HTML 场景自定义参数曲面、缠绕路径、运动、镜头和灯光，不需要把题材注册到引擎。用户能单独调整材质、透视、投影或后期。对照实图验证修改，切镜与结束后释放资源。[视觉编程](16-VISUAL-TOOLS.md)
- [程序创作验收](14-PROGRAM-AUTHORING.md)通过后，才用艺术样例追加构图、节奏、材质、声音与辨识度要求。展示素材单独评价。

## 2. 产品原则

Engine First、Agent Native、Dual Creation、AI Parity、Deterministic by Design、Composable、Independent、Portable、Extensible、Quality First。

## 3. 用户群体

| 用户 | 任务 | 需求 |
|---|---|---|
| 普通创作者 | 提示词生成视频 | 简单、高质量、低配置 |
| Agent 用户 | 委托智能体制作 | Skills、MCP、CLI、可诊断错误 |
| 开发者 | 编程制作视频 | 类型安全、精确控制、复现 |
| 企业团队 | 批量制作 | 自动化、模板、稳定 |
| Zicode 用户 | 产品矩阵协作 | 独立 SDK、可集成 |

## 4. 核心场景

- 公众号横方封面、活动主视觉、视频海报及任意指定帧配图。
- 科技产品宣传片。
- 动态文字和品牌片头。
- 科普与数据可视化。
- 动态漫画与故事视频。
- 纪录片、历史和地图演示。
- 3D 产品展示。
- 数据驱动的批量视频。
- 多语言配音和字幕。
- AI 图片/视频素材与程序化图形混合。

## 5. 产品范围

### P0：引擎成立所需
- Project Model、Schema、Loader、Validator。
- Scene Graph、Layer、Composition、Shot。
- FrameClock、Timeline、Animation Runtime。
- TypeScript API。
- HTML/CSS Runtime。
- DOM/SVG/Canvas 渲染。
- Chromium 帧采集。
- FFmpeg 编码。
- CLI 基础命令。
- 工程检查和可诊断错误。

### P1：1.0 核心能力
- 素材管理。
- 音频、字幕。
- Three.js 3D 适配。
- 可复用的高规格图形、材质、局部光照、运动与粒子。每个正式方向能在同一分镜上展示独特的形体与节奏。
- 保留可编辑标题的横方封面、横竖视频，支持无 Key 运行。
- 内置 AI 创作。
- 外部 Agent Skills/MCP。
- 异步渲染 Job。
- 帧缓存、依赖图和增量渲染。
- 质量检查和报告。
- 跨平台安装。

### P2/P3：扩展
- 通用物理解算器、全场景运动模糊和开放式着色器编辑。
- 自动质量修复。
- 插件市场。
- HTTP API、批量生产。
- 云渲染、团队协作。
- 完整可视化编辑器。

## 6. 非目标

- 不在 1.0 替代 Premiere/DaVinci Resolve。
- 不训练自有视频基础模型。
- 不绑定一家 AI Provider。
- 不要求 Agent 或 ZiStudio。
- 不以 FFmpeg 命令包装作为核心价值。
- 不复用其他视频产品核心代码和运行时。
- 不在 M0/M1 开发完整 GUI。
- 不承诺任意 GPU 间无条件逐像素一致。

## 7. 核心体验

### 7.1 看方向

用同一简报和不可改文案看两套主视觉，在手机尺寸和原图各看一次。选择后导出视频工程和封面。文字单独编辑，外部素材需要来源说明。

### 7.2 重建与改稿

```sh
pnpm zimotion build examples/m2/afterlight-plan.json output/first.zim
pnpm zimotion preview output/first.zim output/first-review --frame 47 --frame 132 --frame 250
pnpm zimotion render output/first.zim output/jobs --wait
```

修改方案中的第二镜标题，在新目录构建并对比实际帧。当前能检查相邻帧的像素，基于依赖图只重算相关镜头属于 M4。

### 7.3 外部 Agent

Agent 通过 Skills/MCP/CLI 调用相同应用服务，长任务采用作业 ID 和状态查询。交接物包括实际 PNG、可编辑工程、终态和本机路径。

## 8. AI Parity

内置 AI 和外部 Agent 共享 Prompt Schema、Creative Brief、Storyboard、Asset Plan、Project Model、Component Registry、Validation、Render API 和 Quality Report。两条路径不要求模型或内部推理步骤相同，但必须输出兼容工程。

## 9. 视觉风格目标

12 个首批方向：科技未来、高端商业、现代极简、电影质感、科普信息图、3D 几何、复古未来、手绘白板、动漫漫画、动态文字、纪录片、游戏像素。

每种风格需包含设计 Token、排版、构图、动画曲线、转场、镜头运动、组件组合、完整示例。

正式风格的验收采用[主视觉与成片评审](13-ART-DIRECTION.md)。技术样例、已接入的视觉方向和已通过独立评审的标杆分别计数。

## 10. 非功能需求

- Windows/macOS/Linux。
- x64/ARM64 按依赖情况验证。
- 1080p 为标准基准，4K 分阶段验证。
- 24/25/30/50/60 FPS，内部支持有理数 FPS。
- 工程 Schema 版本化。
- 固定环境可复现。
- 类型安全、稳定错误码。
- 渲染过程可取消、恢复和诊断。
- AI 凭证与场景执行隔离。

## 11. 1.0 验收

- 同题提案具备实质差异。真实图像和视频通过小图辨识、材质局部、动作节奏、声画重音、独立画幅与改稿复核。
- TS 和 HTML/CSS 都能生成完整工程。
- 两者共用同一帧时钟和调度。
- 任意帧可定位。
- 访问顺序不影响帧状态。
- 固定环境下满足确定性测试标准。
- 无 AI Key 时可渲染。
- 内置 AI 和外部 Agent 都可完成完整流程。
- 文字溢出、资源缺失、音频时长异常可检测。
- 五类代表作品达到基准验收要求。

## 12. 成功指标

- 五类作品基准全部通过。
- TS/HTML 两种接口均有真实示例。
- 内置 AI 与外部 Agent parity 测试通过。
- 确定性、缓存、恢复和跨平台测试通过。
- 用户可通过 CLI 独立完成创建、检查、预览、渲染和导出。

## 13. 风险

自研范围、HTML 非确定性、GPU 差异、缓存失效、中文字体、AI 输出波动、插件安全、依赖许可证和跨平台浏览器行为。缓解策略见 TDD 与 Quality Test Plan。
