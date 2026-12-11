# ZiMotion Complete Project Knowledge Base

**版本：** Complete Design Baseline 1.1  
**日期：** 2026-12-11  
**所属产品矩阵：** Zicode  
**本地目标：** `D:\work\zimotion`  
**GitHub 目标：** `ax2/zimotion`（公开仓库，尚需实际创建）  
**许可证决策：** MIT

## 本资料包的目的

本资料包是 ZiMotion 本次设计会话的完整工程知识库，补充此前精简版 `zimotion-engineering-docs.zip` 未包含的产品分析、完整架构、视觉系统、代表作品、示例、验证标准和技术决策。

它不是代码仓库，也不代表项目已经完成 M0 技术验证。文档中将内容分成：

- **已确定决策**：用户明确确认，后续不得随意偏离。
- **设计基线**：当前推荐方案，可在 ADR 审查后细化。
- **待验证假设**：必须通过 M0 原型、基准或依赖审查才能冻结。
- **未来规划**：M1 之后的目标，不代表 1.0 前全部实现。

## 文件索引

| 文件 | 内容 |
|---|---|
| `01-PRODUCT-VISION.md` | 产品定位、Zicode 矩阵、竞品分析、自研原则 |
| `02-PRD.md` | 完整产品需求、用户、场景、范围、验收 |
| `03-TDD.md` | 完整技术设计、数据模型、Runtime、渲染、AI、安全 |
| `04-VISUAL-SYSTEM.md` | 12 种视觉风格系统与设计规范 |
| `05-SHOWCASE-BENCHMARKS.md` | 五类代表作品、分镜、技术覆盖和验收 |
| `06-PROMPT-COOKBOOK.md` | 提示词、Storyboard、TS/HTML 示例和 CLI 工作流 |
| `07-ROADMAP.md` | M0–M6 里程碑和退出条件 |
| `08-TASKS.md` | ZM-001 起任务编号、依赖、验收和并行边界 |
| `09-AGENTS.md` | Codex / WorkBuddy / OpenCode 工程规范 |
| `10-ADR-REGISTER.md` | 架构决策记录草案 |
| `11-QUALITY-TEST-PLAN.md` | 测试金字塔、质量评分、确定性和性能基准 |
| `12-COMPETITIVE-RESEARCH.md` | 竞品与技术选型研究结论、待核实项 |
| `README.md` | 仓库入口说明 |
| `LICENSE` | MIT |
| `.gitignore` | 初始忽略规则 |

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

## 重要状态说明

- 本资料包是设计与规划成果，不是实际仓库初始化证明。
- 不能据此声称 `D:\work\zimotion` 已写入。
- 不能据此声称 GitHub `ax2/zimotion` 已创建或推送。
- Node、Chromium、Playwright、FFmpeg、Three.js 等版本必须在 M0 依赖审查中确定。
- 任何渲染速度、质量分数或兼容性目标，在基准测试完成前均是目标，不是已验证事实。
