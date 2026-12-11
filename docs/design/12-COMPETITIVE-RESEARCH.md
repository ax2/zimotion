# ZiMotion Competitive & Technology Research Notes

> 本文件记录本次产品设计讨论中的研究方向和判断。项目热度、Star、许可、功能和版本会变化；正式立项/发布前必须重新核验官方仓库、文档和许可证。

## 1. 研究结论

市场已出现“AI Agent + 程序化视频”产品。基础的 Agent Skills、MCP、CLI、HTML/CSS 截图转视频不构成长期差异化。

ZiMotion 应聚焦：
- 自主项目模型。
- 确定性帧运行时。
- TS + HTML/CSS 双接口。
- 内置 AI + 外部 Agent 双入口。
- 多轨音频和字幕。
- 依赖图增量渲染。
- 视觉导演和质量审查。
- 专业视觉系统。

## 2. 值得研究的项目

### Remotion
研究点：React 视频组件、Composition、渲染工作流、Agent Skills、许可模式。  
不复用：核心运行时、组件和渲染实现。

### HyperFrames
研究点：HTML/CSS/GSAP 风格的网页动画视频表达、Agent 工作流。  
不复用：其运行时和产品实现。

### Givemotion
研究点：Agent 生成 HTML/CSS、预览、修订、确定性帧和质量审查思路。  
不复用：代码、内部缓存和运行时。

### OpenMontage
研究点：脚本、素材、分镜、MCP、视频生成和完整生产流程。  
不复用：其工作流代码和产品实现。

### Smashcut
研究点：本地 Agent 视频工作室、3D/Blender、素材和编辑流程。  
不复用：其实现。

### Motion Canvas
研究点：TypeScript 动画表达、时间线、旁白同步和预览。  
不复用：其核心动画框架。

### aidemo / mcp-video
研究点：结构化 Storyboard、确定性重放、FFmpeg 工具化和 Agent 调用方式。  
不复用：其代码。

## 3. 技术选型比较

| 方向 | 优势 | 风险 | ZiMotion 决策 |
|---|---|---|---|
| HTML/CSS | Agent 熟悉、视觉自由 | DOM/CSS 非确定性 | 一等接口，受控运行 |
| TypeScript API | 类型安全、结构清晰 | 需要设计组件 API | 一等接口 |
| Chromium | 成熟网页渲染 | 版本/GPU差异 | 通用基础设施 |
| Playwright | 浏览器控制和截图 | 不是视频时间引擎 | 只负责控制/采集 |
| FFmpeg | 编码和封装成熟 | 复杂参数和跨平台构建 | 通用媒体基础设施 |
| Three.js | 3D 生态 | GPU 确定性差异 | 3D 表现层 |
| 自研 FrameClock | 精确控制 | 需要严谨测试 | 核心自研 |
| 自研 Project Model | 统一工程 | 初期设计成本 | 核心自研 |

## 4. 研究原则

- 只研究公开资料和合法可用的功能。
- 不复制代码或产品内部实现。
- 任何外部依赖逐项审查许可证、维护状态、平台支持和安全。
- 不以 Star 数量作为唯一成熟度指标。
- 对竞品使用同一提示词和同一验收集进行实测。
- 对性能比较记录机器、版本、分辨率、帧率和场景复杂度。

## 5. 待验证问题

1. 当前 Node LTS 版本与 Playwright/Chromium 的兼容矩阵。
2. Windows/macOS/Linux 的 FFmpeg 分发与许可证义务。
3. Playwright 截图在目标 GPU 和驱动下的稳定性。
4. HTML 视频元素随机 seek 的准确性。
5. WebGL 场景跨帧渲染的可复现边界。
6. Chromium Worker 的内存上限和最佳并发。
7. 4K 与高帧率的性能瓶颈。
8. 字体打包和授权方案。
9. AI Provider 的能力差异与成本控制。
10. 插件沙箱的现实安全边界。

## 6. 最终判断

不应为了“先进”而一次性实现多引擎适配或微服务。采用单一自研 Project Model、受控 Runtime 和模块化单体，先通过 M0 证明核心假设，再扩展 3D、AI、插件和 GUI。
