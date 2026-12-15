# ZiMotion Agent Engineering Instructions

适用于 Codex、WorkBuddy、OpenCode、Claude Code 及其他参与本仓库的 Agent。

## 1. 项目身份

- ZiMotion，Zicode 产品。
- 本地路径：`D:\work\zimotion`。
- 目标 GitHub：`ax2/zimotion`。
- MIT。
- TypeScript 核心。
- **产品交付物是通用的 AI 辅助图像与视频编程软件。** 样例用于验收。优先交付能在任意题材上复用的场景接口、工具、参数、质量检查和导出能力，题材绘制留在用户工程、模板或测试夹具。新增能力应能用一个未预置题材的最小工程验证，不能以新增样片数量代替功能完成。
- 当前阶段和优先级以 `docs/DELIVERY-PLAN.md` 的验收记录为准。

开始任务先阅读 PRD、TDD、ROADMAP、TASKS、相关 ADR 和本文件。

## 2. 不可违反的决策

1. 不复用其他视频产品的核心代码、运行时或基础框架。
2. TypeScript API 和 HTML/CSS 是一等接口。
3. 内置 AI 与外部 Agent 是一等创作入口。
4. 完整 GUI 后置。
5. Engine First。
6. 无 AI Key 时，代码驱动渲染必须可用。
7. 工程 Schema、时间模型和公共 API 必须版本化。

允许使用通用基础设施，如 Node.js、TypeScript、Chromium、Playwright、FFmpeg、Three.js、WebGL2。

## 3. 开始任务前

- 检查 `git status`，不得覆盖未提交改动。
- 阅读相关文档、代码和测试。
- 确认任务编号、依赖和验收标准。
- 明确 Scope 和 Out of Scope。
- 接口不明确时先提交提案/ADR，不得擅自创建平行协议。

## 4. 架构边界

- Core 不依赖 CLI、MCP、AI Provider 或 GUI。
- Runtime 不依赖业务创作流程。
- Renderer 不依赖模型供应商。
- CLI/MCP/内置 AI 通过公共 SDK/Application Service 操作。
- 禁止循环依赖。
- 禁止绕过 Project Model 修改工程。
- 不为目录数量拆分包。
- 公共 API 变化同步更新类型、Schema、测试、文档和 ADR。

## 5. 确定性规则

正式渲染：
- 内部时间使用整数帧和有理数 FPS。
- 动画由目标帧求值或可恢复状态求值。
- 不使用真实墙钟推进动画。
- 随机行为必须有固定种子。
- 不依赖帧访问顺序。
- 资源加载有明确屏障。
- 视频元素显式定位目标帧/时间。
- CSS/JS 动画必须受 Runtime 控制。
- 不确定行为必须检测、拒绝或标记。

## 6. HTML/CSS 规则

- HTML Scene 通过 Frame Bridge 获取时间。
- 正式渲染使用受控 Chromium。
- 不使用未受控 Date.now、Math.random、timeout、rAF 或 CSS Animation 推进正式动画。
- 等待字体和素材加载完成。
- 资源依赖必须声明。
- 不可信 HTML/JS 不得读取 AI 凭证。
- 不得绕过网络和文件权限限制。

## 7. 渲染规则

- RenderJob 有稳定 ID 和状态。
- 帧范围使用半开区间。
- Worker 可独立失败、重试、释放。
- 不共享可变场景状态给多个 Worker。
- 缓存键覆盖代码、素材、字体、插件、Runtime 和渲染参数。
- 不仅凭 mtime 判断缓存有效。
- 输出校验帧数、时长、帧率、音频和文件可读性。
- 渲染中断不得破坏源工程。
- GPU/浏览器资源必须显式释放。

## 8. AI 与 Agent

- AI 输出先经过 Schema 校验。
- Provider 凭证只由 Provider 层读取。
- Agent 不直接操作 Renderer 内部对象。
- 长任务采用异步 Job。
- CLI、MCP、内置 AI 共享 Application Service 和参数 Schema。
- 错误提供可诊断信息。
- 不得在未核验输出时声称渲染成功。
- 两种 AI 路径生成的工程必须兼容。

## 9. 编码规范

- 严格 TypeScript。
- 优先显式类型。
- 避免 any；使用时说明边界。
- 不使用隐式全局状态。
- 不把时钟、随机数、文件、网络隐藏在纯函数中。
- 不吞异常。
- 不增加无用抽象。
- 不过度设计未经验证的未来需求。

## 10. 测试要求

覆盖正常、边界、错误、资源释放、兼容和性能。时间/动画模块必须测随机帧访问。渲染模块必须测串并行、重复帧、冷/热缓存和中断恢复。视觉模块必须有基准工程或截图测试。

## 11. 并行开发

- Schema、FrameClock、公共 SDK、RenderJob 状态机各指定单一 Owner。
- 多 Agent 不得同时修改同一核心协议。
- 并行任务必须有文件/包边界。
- 共享接口先提案，再通知依赖任务。
- 不得复制类型定义绕开冲突。
- 合并前运行受影响包测试和全局 typecheck。

## 12. 文档与 ADR

Project Model、API、CLI、MCP、插件、渲染参数、确定性行为和兼容性变化必须更新文档。重大变化必须新增 ADR。

## 13. Git 与安全

- 不提交 API Key、Token、密码、私人素材或本机敏感信息。
- 不覆盖用户未提交文件。
- 未经明确要求不执行破坏性 Git 操作。
- 不 force push 或删除远端分支。
- 第三方依赖和素材审查许可证。
- 新增网络和文件访问必须说明。
- 不可信插件和场景代码受限运行。

## 14. Definition of Done

### 本机 WorkBuddy 版本同步

- **每次 Git 提交（含 amend）都要同步本机 WorkBuddy 的 ZiMotion Skill。** 同步以提交的完整 SHA 为准，Skill 指向该提交的独立源码快照，WorkBuddy 可直接按快照中的说明测试。
- 本机首次在仓库根运行 `node scripts/sync-workbuddy.mjs --install-hook` 启用仓库级 post-commit Hook。已有自定义 Hook 时保留其逻辑并接入同一同步命令。
- 提交后运行 `node scripts/sync-workbuddy.mjs --check` 核对 Skill 和 HEAD。若 Hook 未执行或同步失败，运行 `node scripts/sync-workbuddy.mjs` 后重新核对，并在交付时记录实际状态。默认目的地是用户目录下的 `.workbuddy/skills/zimotion`。
- 在改变测试或渲染入口的版本，从已安装 Skill 指向的快照实际运行受影响命令，并记录 SHA、测试结果与产物。Skill 的说明源在 `integrations/workbuddy/SKILL.md`。

功能完成、类型检查通过、测试通过、文档/示例更新、错误处理完整、许可证/安全检查完成、无未批准架构依赖、报告真实测试结果并说明已知限制。

渲染任务必须附实际输出帧/视频或可复现测试工程；不能只凭代码审查代替视觉验证。

## 15. M0 顺序

Monorepo/CI → Project Schema → FrameClock → Timeline → Chromium Runtime → HTML Bridge → Animation Evaluator → TypeScript API → Frame Capture → FFmpeg → Determinism Tests → Benchmark → ADR Review → Demo Projects。

M0 未通过前，不大规模开发 3D、特效、完整 AI 或 GUI。
