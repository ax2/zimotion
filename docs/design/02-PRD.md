# ZiMotion Product Requirements Document

> Version 1.1 · 2026-12-11 · MIT · Zicode

## 1. 产品摘要

ZiMotion 是面向开发者、创作者和 AI Agent 的独立程序化视频创作引擎。它将自然语言、TypeScript 程序和 HTML/CSS 场景转换为可编辑、可复现的视频工程与媒体文件。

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
- 基础视觉组件和风格。
- 内置 AI 创作。
- 外部 Agent Skills/MCP。
- 异步渲染 Job。
- 帧缓存、依赖图和增量渲染。
- 质量检查和报告。
- 跨平台安装。

### P2/P3：扩展
- 高级粒子、Shader、Motion Blur。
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

### 7.1 提示词创建

```bash
zimotion create --prompt "制作60秒人工智能科技宣传片" --style cinematic-tech --ratio 16:9
```

生成 Creative Brief、Storyboard、素材计划、工程、预览和质量报告。

### 7.2 代码渲染

```bash
zimotion init demo
zimotion render ./demo.zim
```

无 AI Key 也能完成渲染。

### 7.3 局部修改

修改指定 Scene/Shot 时，通过依赖图确定受影响内容，保留无关缓存和工程结构。

### 7.4 外部 Agent

Agent 通过 Skills/MCP/CLI 调用同一 Application Service，长任务采用 job ID + 状态查询。

## 8. AI Parity

内置 AI 和外部 Agent 共享 Prompt Schema、Creative Brief、Storyboard、Asset Plan、Project Model、Component Registry、Validation、Render API 和 Quality Report。两条路径不要求模型或内部推理步骤相同，但必须输出兼容工程。

## 9. 视觉风格目标

12 个首批方向：科技未来、高端商业、现代极简、电影质感、科普信息图、3D 几何、复古未来、手绘白板、动漫漫画、动态文字、纪录片、游戏像素。

每种风格需包含设计 Token、排版、构图、动画曲线、转场、镜头运动、组件组合、完整示例。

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

## 11. 验收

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
