# ZiMotion Product Vision & Strategy

## 1. 一句话定义

ZiMotion 是一个自主研发、Agent-native、可独立运行的程序化视频创作引擎：让用户通过提示词、TypeScript 或 HTML/CSS 创建专业视频，并通过确定性渲染、质量检查和可复用工程实现持续修改与自动化生产。

## 2. 产品愿景

让视频制作像软件开发一样可描述、可编程、可测试、可复现、可版本管理、可修改和可批量生产。

ZiMotion 不等同于传统视频编辑器，也不等同于一个调用视频生成模型的提示词包装器。它的长期价值在于拥有一套可被人类开发者和 AI Agent 共同使用的项目模型、时间运行时、渲染引擎、组件系统、素材系统和质量闭环。

## 3. Zicode 产品矩阵定位

ZiMotion 是 Zicode 产品矩阵中的独立产品，不是 ZiStudio 的内部模块。

- 独立仓库、npm 包、CLI、文档、版本和许可证。
- 不依赖 ZiStudio 才能运行。
- ZiStudio 将来可以通过 SDK、CLI、MCP 或本地服务调用 ZiMotion。
- 外部 Codex、WorkBuddy、OpenCode、Claude Code 等可直接使用 ZiMotion。
- Zicode 网站可以提供产品介绍、文档、案例和下载入口。

## 4. 已确认产品决策

| 项目 | 决策 |
|---|---|
| 名称 | ZiMotion |
| 本地目录 | `D:\work\zimotion` |
| GitHub | `ax2/zimotion` |
| 可见性 | Public |
| 许可证 | MIT |
| 核心实现 | 自主研发 |
| AI 模式 | 内置 AI 与外部 Agent equal |
| GUI | Later |
| 创作接口 | TypeScript API + HTML/CSS |
| 第一阶段 | Engine First |

## 5. 产品分层

### 5.1 三种用户入口

1. **自然语言创作**：输入创意，内置 AI 生成计划和工程。
2. **Agent 创作**：外部 Agent 通过 Skills/MCP/CLI 操作引擎。
3. **程序化创作**：开发者用 TypeScript API 或 HTML/CSS 精确编排。

三种入口最终进入同一个工程模型和渲染管线。

### 5.2 核心系统

- Project Model：统一工程格式。
- Creative Pipeline：Prompt、Brief、Script、Storyboard、Asset Plan。
- Scene Runtime：结构化场景与 HTML 场景执行。
- Deterministic Runtime：时钟、时间轴、动画求值。
- Render Engine：帧调度、浏览器 Worker、帧采集。
- Media Pipeline：音频、字幕、编码、合成。
- Quality System：静态检查、视觉审查、音频审查。
- Extension System：组件、特效、Provider、插件。

## 6. 为什么不直接做 Remotion 替代品

单纯复刻 React 视频组件和渲染 CLI 的差异化不足。ZiMotion 应建立更完整的产品能力：

- 双创作接口：TS + HTML/CSS。
- 内置 AI 和外部 Agent 双入口。
- 自主项目格式和时间运行时。
- 面向任意帧访问的确定性求值。
- 多轨音频、字幕和素材管理。
- 依赖图驱动的增量渲染。
- 面向 Agent 的质量检查和可修复报告。
- 视觉系统、模板和组件的可组合设计。
- 独立 CLI 和 SDK，不依赖 Agent。

## 7. 自研边界

### 不复用

不得将 Remotion、HyperFrames、Givemotion、OpenMontage、Smashcut、Motion Canvas 等完整视频产品作为 ZiMotion 的核心运行时、核心代码或核心框架依赖。

不得通过 fork、复制源码、复制内部实现或把某产品改名包装来构建 ZiMotion。

### 可以使用的通用基础设施

- Node.js、TypeScript。
- Chromium、Playwright。
- FFmpeg。
- Three.js。
- WebGL2、GLSL。
- JSON Schema。
- Vitest、Playwright Test。
- 通用音频/图像/数学工具库（须逐项审查许可证、维护状态和依赖影响）。

“自主研发”不是要求重写浏览器、视频编码器或 3D 图形 API，而是自主拥有 ZiMotion 的工程协议、运行时、调度、组件接口和质量流程。

## 8. 竞品研究摘要

### Remotion
优势：成熟的 React 视频表达、渲染和生态。  
启发：组件化工程、预览/渲染工作流、Agent Skills。  
不采用：作为 ZiMotion 核心运行时。

### HyperFrames
优势：HTML/CSS/JS 到视频的思路，与 Agent 编码习惯接近。  
启发：HTML 场景、动画编排、网页到视频的流程。  
不采用：其产品代码或运行时。

### Givemotion
优势：Agent 驱动的 HTML/CSS 视频创建、预览、修订和渲染。  
启发：Agent 自检、关键帧墙、场景迭代、确定性帧段思想。  
不采用：其实现代码、内部运行时或产品架构依赖。

### OpenMontage / Smashcut
优势：覆盖脚本、素材、视频、3D、剪辑和 Agent 工作流的更完整生产流程。  
启发：素材搜索、分镜、混合媒体、端到端制作。  
不采用：其实现作为核心依赖。

### Motion Canvas
优势：TypeScript 动画表达、时间线与实时预览。  
启发：动画编排、旁白同步、程序化图形表达。  
不采用：其动画运行时或框架作为 ZiMotion 核心。

### 结论
这些项目证明市场已出现“Agent + 程序化视频”的需求，但基础的 Skills、MCP、CLI、HTML 截图转视频并不足以构成差异化。ZiMotion 应竞争于统一工程模型、可靠确定性、双入口创作、专业视觉系统和自动质量闭环。

## 9. 产品差异化六支柱

1. 多种创作入口统一到一个项目格式。
2. Agent 能理解工程结构并局部修改。
3. 确定性时钟与任意帧求值。
4. 专业视觉系统与可组合组件。
5. 自动视觉导演：叙事、节奏、镜头、风格审查。
6. 可解释、可复现、可恢复的渲染和质量系统。

## 10. 产品成功标准

不是“Agent 成功执行命令”，而是能稳定产出完整、有审美、可修改、可复现的视频。第一阶段必须用五种代表作品验证引擎，而不是用单一动态文字 Demo 证明产品成功。
