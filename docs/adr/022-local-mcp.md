# ADR-022 · 在指定工作区使用本地 MCP

2026-12-12 · M2 本地接入 · ZM-209、211，关联 ZM-210、214

外部 Agent 应能接手一份本地方案，检查生成的工程，在指定帧查看实际画面，提交渲染并在重连后管理作业。依赖 [作者入口](020-authoring-cli.md)、[快照作业](019-render-jobs.md) 和 [创作方案](021-creative-planning.md)。本次只添加接入层与对应验证。工程模型、帧时钟、作业状态和公共服务由原模块维护。

## 边界

- 使用官方 TypeScript SDK 处理 stdio 传输、版本协商和工具发现。进程由本地客户端启动，显式传入一个已有的可信工作区。工具参数中的文件和目录须位于此目录内。拒绝越界路径及路径中的符号链接或目录联接。内部工程引用仍由目录加载器校验。工作区及作业数据由本机用户独占写入，路径检查不能防止其他进程并发替换文件。
- 工具名为 `zimotion_` 加操作名，参数取自 [authoring v1](../../packages/application/src/authoring-v1.schema.json)。版本和操作名由服务端给定。调用 [Application v1](../../packages/application/src/v1.ts)，返回与 CLI 兼容的 JSON 及诊断。只开放显式列出的操作，新增 CLI 命令不会自动对 Agent 开放。
- 首批开放 init、build、check、inspect、preview、snapshot、export、render、jobs。build 读取已经落盘的方案，snapshot 可将 PNG 交给客户端审看。render 立即返回作业信息，jobs 按目录查询、取消或恢复。全帧视频通过后台作业生成。等待终态、全帧播放页和对外付费的 plan 留在 CLI。
- 不开网络端口，不新增模型调用或凭证配置，不提供任意文件读写和执行命令工具。客户端负责展示工具权限、取得用户同意。仅面向可信工程和本地协作，不作为多租户隔离环境。

## 实现和限制

以 `node scripts/mcp.mjs <工作目录>` 启动。使用 [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) 的服务端 2.5.0，测试端使用同版客户端。二者许可证为 Apache-2.0，新增传递依赖使用 Apache-2.0、MIT 或 ISC。SDK 只在接入脚本和测试加载。工具发现和校验从 v1 参数定义生成，CLI 和 MCP 复用 [操作分发](../../scripts/authoring.mjs)。

相对路径从工作目录解析。服务返回的工作区内绝对路径可直接再次使用。`export.include` 仍按工程内部相对路径解释。工作区检查在调用应用服务之前进行，内部引用和作业数据依赖原加载器与 ADR-019 的可信本机写入约定。请用单独的目录运行，不要放入私密资料或接收他人提供的作业目录。

工具名或参数错误由 SDK 处理。执行失败使用 `isError` 和 v1 诊断，其中 `WORKSPACE_PATH` 指向被拒绝的路径。执行结果同时提供文本 JSON 和 `structuredContent`。检查和预览一次最多显式指定 24 帧，未指定时沿用 CLI 默认行为。单帧 PNG 不超过 4 MiB 时向客户端附带原图，较大的图片只返回文件信息。作业失败仍可通过 status 读取诊断，客户端关闭不会自动取消作业。

## 验收

[接口测试](../../tests/mcp.test.mjs)通过标准输入输出连接独立进程。核对工具清单、非法参数、工作区外的输入和输出、目录联接、错误后继续调用及既有目的地保护。《光的余响》对照应用服务生成的全部源文件，检查第 89、90 帧的镜头归属和导出副本。

[渲染测试](../../tests/mcp-render.test.mjs)创建 Mixed 工程，取消作业，断开客户端并移走工程，重连后从原快照恢复并验证 48 帧 H.264。第 24 帧的 MCP 附图、磁盘 PNG、预览和正式序列逐字节比较。真实模型及第三方 Agent 的最终验收单独跟踪。

## 2026-12-15 接口合并

保留已发布的 `scripts/mcp.mjs <工作目录>`、工作区内绝对路径和 `zimotion_jobs` 的目录参数。新增 `zimotion_cover`，与 snapshot 共用 4 MiB 内嵌 PNG 上限。build 的 plan 也可传入符合 [Creative v1](../../packages/application/src/creative-v1.schema.json) 的对象。读取 JSON 文件和直接传入对象均经应用层校验。edit 继续以落盘方案为输入。客户端可直接调用 edit、review 和 quality，见 ADR-023 至 027。新增测试覆盖两种协议下的跨进程交接，服务端保留官方 SDK 版本协商。

### 2026-12-15 · 工作区根目录的两种路径

macOS 常把用户临时目录 `/var/…` 解析为 `/private/var/…`。[字幕版本的 macOS 测试](https://github.com/ax2/zimotion/actions/runs/49463888693/job/152267433448) 发现客户端传回原始绝对路径时会误报越界。服务器启动时记录明确指定的绝对根和解析后的真实根，接收二者下的绝对路径与原有相对路径。将相对部分逐段接到已固定的真实根下检查，未创建的目标同样处理。工具参数不能借此指定额外别名，也不能跟随根内的链接或目录联接。保留不同平台都能运行的别名和嵌套联接回归测试。输入结构及错误码不变。

[Windows 回归](https://github.com/ax2/zimotion/actions/runs/49464627731/job/152269921184) 另发现短文件名与长目录名的差异。根目录仅在启动时用 `realpathSync.native` 固定，与客户端的 `fs.promises.realpath` 使用相同的原生解析方法。客户端配置的短根可继续使用。使用 Windows 8.3 临时根及其中的目录联接复现并复验，普通工作区和 macOS 别名仍走同一逻辑。
