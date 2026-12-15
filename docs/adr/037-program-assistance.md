# ADR-037 · 给内置和外部 Agent 同一套场景接口与待审源码

2026-12-15 · ZM-201、207、208、210、213–214、221–223 · 承接 [021](021-creative-planning.md)、[022](022-local-mcp.md)、[031](031-agent-source-revision.md)、[035](035-visual-primitives.md)、[036](036-parametric-surfaces.md)。

## 问题

原有内置 Provider 能为已登记的图形系统给出分镜与文案。外部 Agent 可以修改任意场景，但很难从工具列表获知本次安装实际可用的函数签名。用户需要的创作范围由项目和需求决定。两种入口都要能写新的 TS 或 HTML，并且能在执行前核对每份改动。

## 决定

扩展 Application v1、CLI 和显式注册的本地 MCP 工具。保持工程 v1/v2、Frame Bridge v1、场景 SDK v1、源码变更集 v1 与旧分镜能力不变。

1. `sdk` 只列出已发布的场景模块和用途。`--module` 可重复，请求具体接口时，从当前构建读取 TypeScript 声明和相关类型依赖。名称来自受控清单，不读取调用者指定路径。源码加载器和说明共用发布范围。客户端不需要查看仓库、模板或浏览器内部对象。
2. `context` 离线准备一次创作请求。传入工程、创作说明和一个或多个允许发送与修改的活跃源文件。可选 SDK 模块。返回本地版本摘要和将交给 Provider 的内容，包含简报、选中的 UTF-8 原文、接口、编程约束和答复格式。只在明确选择时包含清单与对应版本的工程 Schema。禁止资产、许可文本、SDK 实现、未选文件、工作目录、登录信息和宿主环境自动进入请求。用户负责判断选中文本本身是否可以共享。可传入旧工程摘要以阻止读到已变化的工程。
3. `draft` 使用同一准备服务。CLI 显式提供模型和新目录，SDK 可注入 Provider。网络 Provider 只在这个入口及原有 `plan` 请求时访问 OpenAI Responses。模型名由调用方选择。默认单次请求，禁重定向、禁工具、限制时间与输出，设置 `store: false`。凭证只在网络适配器读取。工作目录和摘要留在本机。取消、超时、拒绝和服务错误保留诊断，错误内容不转发密钥、响应原文或请求原文。不会自动付费重试。
4. Provider 仅填写源码变更集的 `files` 部分。它是既有 [revision v1](../../packages/application/src/revision-v1.schema.json) 的子集。附加字段、空值、重复键、不合规路径、越界文件、无变化和过期版本由本机拒绝。Provider 不能替换摘要、修改输出路径或扩大文件权限。使用者要增加模块时，先用普通 `revise` 创建活跃模块，再允许内置模型改该模块。外部 Agent 从 `context` 取回本地版本，通过 `revise` 提交同一格式。
5. 发布前复读基线并验证一致性。SDK 的 `reviseProgram` 可选第四个参数 `AbortSignal`，发布期间取消时撤销本次写入。使用 `reviseProgram` 的严格 TS 检查、清单检查和新目录发布机制。输出是待审的普通工程、改动列表和审阅信息。此过程不开浏览器、不执行代码、不渲染、不安装包。HTML 的活动脚本需要单独审阅，静态校验无法证明安全。审阅后由调用者显式执行原有 `produce`、`quality` 或 `render`。
6. MCP 仅增加离线 `zimotion_sdk` 和 `zimotion_context`。已有 `zimotion_revise` 用于本地接手。MCP 服务端没有网络模型调用、账号参数或新增文件系统权限。客户端本身可能转发工具返回值，需要按所选宿主的数据处理条件运行。

## 验收

- 空项目与已有工程共用流程。新题材不需要在引擎中注册。CLI、真实 stdio MCP 客户端和 SDK 验证接口声明、受控文件范围、稿件重读、拒绝覆盖、编译诊断和真实像素。
- 模拟 Responses 传输验证格式、取消、拒绝、错误脱敏、超限和并发期间源文件变化。在获得单独授权前不发送私人源码，不使用付费模型。测试证据必须区分模拟返回、人工编写、真实在线生成与独立视觉评价。
- 检查普通 TS 和 HTML 工程在独立目录可复查、继续编辑，并在人工审阅后用常规入口生成图片和视频。单次成功的程序不能代表任意模型的成功率或优于竞品。

## 参考

[Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) · [结构化输出](https://developers.openai.com/api/docs/guides/structured-outputs) · [数据控制](https://developers.openai.com/api/docs/guides/your-data)。关闭响应存储并不等同于服务端零保留。
