# ADR-022 · 本地 MCP 创作与渲染

2026-12-15 · M2 · ZM-209 至 ZM-211、ZM-213 和 ZM-214。公共 SDK 负责人维护。

外部 Agent 使用本地 stdio 启动 ZiMotion，可提交同一份 v1 创作方案、打开和检查已存在的工程、显示一张实际 PNG、预览多个指定帧、导出源码并执行后台视频渲染。再交接给 CLI 或其他 Agent 时沿用 v2 工程和原有 Job 状态。使用官方 TypeScript SDK，验收覆盖 `2026-07-28` 与 `2025-11-25` 两种客户端协议。

| 工具 | 行为 |
|---|---|
| `zimotion_init`、`zimotion_build` | 创建 TS、HTML 或 Mixed 工程，或接收 ADR-021 的内嵌创作方案并生成可编辑工程。编辑某一镜后用新目录重建。 |
| `zimotion_check`、`zimotion_inspect` | 返回工程诊断、指定帧所属镜头和可见图层。 |
| `zimotion_preview`、`zimotion_snapshot`、`zimotion_cover` | 导出指定帧的离线预览、单帧 PNG 或公众号封面。单张 PNG 在 4 MiB 内随结果返回，所有 PNG 都保留在工作区。 |
| `zimotion_export` | 交付可移植的源工程和显式选择的项目内说明文件。 |
| `zimotion_render`、`zimotion_job` | 提交即返回 v1 Job 状态及 ID。按 ID 查询、取消、恢复。后台进程独立于 MCP 连接，终态成功时给出已校验的产物路径。 |

传输和参数适配层复用 Application v1 的操作与 JSON Schema。CLI 读取文件后把方案交给应用服务，MCP 直接传递同格式的内嵌 JSON。MCP 单次预览显式选帧，最多 16 帧。正式视频沿用现有 Job API。结果保留应用层的结构化成功结果及错误诊断，路径指向本机工作区。

启动命令必须指定一个已存在的本地工作区。调用参数使用该目录下以 `/` 分隔的相对路径。路径检查拒绝绝对路径、越界路径、设备名称和符号链接，作业固定存入 `render-jobs/job-<UUID>`。工作区由启动者授权并独占写入，只打开已审查的可信本地工程。路径检查不提供任意脚本隔离，工作区内不放凭证或无关资料。Chromium 沿用已有的素材加载和权限边界。MCP 通过 stdio 提供服务，外部 Agent 在自己的宿主里处理模型调用，现有 `plan` 命令继续负责内置 Provider。

验收使用官方独立 MCP 客户端发现并调用工具。由外部客户端提交方案，修改单镜并对比实际帧，再提交视频作业，断开并重连后检查产物。将正式帧与单帧和预览相比较，检查失败诊断、路径约束、取消与恢复，以及无 AI Key 的流程。

依赖为 [MCP TypeScript SDK](https://ts.sdk.modelcontextprotocol.io/v2/get-started/packages) 的 server 与仅用于测试和示例的 client，均锁定到 2.5.0，Apache-2.0。[stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) 仅通过进程管道传输。前台服务与独立作业进程都只需本地文件、受控浏览器和编码器。宿主是否把结果交给远程模型由宿主决定。
