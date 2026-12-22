# 与 AI 一起编写、审阅并交付画面程序

一个可移交的结果包括原始需求、工程源码、公开参数、待审改动、目标画幅、真实图像或成片，以及已验证的范围。把主题和表现手法写进程序。引擎只提供创作、检查和生产能力。主题可以完全新创，图片也可以单独交付。

## 选入口

| 你已有的条件 | 建议路线 | 是否会由 ZiMotion 发出模型请求 |
|---|---|---|
| 本机装有 WorkBuddy 或其他编程助手 | 让助手通过 CLI 或本地 MCP 获取接口、编写代码并提交改稿 | 不会。宿主如何处理工具返回值取决于其设置 |
| 希望用自己的程序接入任意模型 | 实现一次 `ProgramProvider.generateFiles`，由 `draftProgram` 发布待审工程 | 由注入的 Provider 决定 |
| 希望显式调用内置 OpenAI 适配器 | 先离线看 `context`，选择可发送的文件后用 `draft` | 只有 `draft` 发送所选源码和创作请求，可能产生费用 |
| 已有分镜或既有工程 | 直接用 `build` 编译方案，或使用 `source` 和 `revise` 改已有工程 | 这些操作离线。单独的 `plan` 会向模型请求结构化分镜 |

## 在新工作目录开始

以下以 PowerShell 示意。先按[开发安装](../../README.md#快速开始)构建。把 `$zi` 设为引擎快照中的 CLI 绝对路径。下面不会访问模型。

```powershell
$zi = (Resolve-Path scripts/zimotion.mjs).Path
node $zi init idea.zim --template program
node $zi sdk
node $zi sdk --module canvas --module stage
node $zi source idea.zim
$task = "写一个以缠绕曲面为主体的程序，表现长条反光和空间运动。保留现有输出，竖版重新构图。"
$packet = node $zi context idea.zim --file scenes/main.ts --file zimotion.json --instruction $task | ConvertFrom-Json
$packet.request.input.files | Select-Object -Property path
```

- `sdk` 给出已构建版本的可用模块、用途和准确导入路径。指定模块后，返回 `declaration` 中的真实 TS 声明，包括类型依赖。使用 `stage` 时会携带几何、数学和相机相关类型。HTML 模块使用相同路径。
- 需要后期光效时用 `sdk --module light` 取得 `lightOptionsSchema` 和声明。`context` 选择同一模块时包含[定向光与文字保护](16-VISUAL-TOOLS.md#从亮点拉出定向光芒)的提示。未选入该模块时不附上这份参数表。
- 选择 `stage` 后，在相应模块读取 `materialSchema` 和 `stageOptionsSchema`。用这些范围生成普通 TS 或 HTML 参数。先固定镜头和灯光做[材质对照](28-MATERIALS.md)，再扩大动作与构图变化。
- `context` 返回本地 `baseSha256` 与 `request`。后者包含 `instructions`、`input` 和 `responseSchema`。未指定 `--module` 时附全部公开模块声明。指定时只附所选模块的声明及其依赖。只在明确选择 `zimotion.json` 时加入相应版本的工程 Schema。
- 仅选择打算让模型看到且允许它修改的活动文件。限 1–8 项，源码共 96 KiB，说明最多 4096 个字符。文件中可能已有隐私、商业资料或注释，请先检查。未选文件、资产字节、许可证、宿主目录、密钥及整个工程的摘要不自动进入请求。模型能看到所选源码内的字面常量和引用名称。
- HTML 项目用 `init --template page` 和 `--file scenes/main.html`。如果现有工程的入口不同，先查 `source`。作者可以用普通 `revise` 增加模块。为保持授权范围，内置草稿仅允许修改选中的已有文件。

## 用外部助手直接提交

向本地 MCP 客户端提供一项授权明确的任务。把要保留的原文、数据、画幅和素材权限写入需求。说明主物体、光线或运动的意图比罗列效果更有用。可要求至少两条构图思路，选好后进一步改程序。下面是可以交给宿主的操作说明。

> 在独立目录创建 ZiMotion 程序。先用 zimotion_sdk 查已安装接口，用 zimotion_source 读取工程版本并选择文件。用 zimotion_context 准备上下文。自己编写所需 TS 或 HTML，保留源工程。用 zimotion_revise 将修订稿提交到新目录，用 zimotion_diff 给出代码差异。先核对改动和素材来源，确认可信后再运行 zimotion_produce。复核关键帧、缩略尺寸与画幅重排。视频作业需等到成功并确认真实路径。注明没检查的部分。

改稿用 `context` 或 `source` 给出的本地摘要。沿用 [revision v1](../../packages/application/src/revision-v1.schema.json)，文件需完整内容。MCP 直接传对象，CLI 可使用 UTF-8 JSON。以下脚本将另一份已审阅的本地源程序替换为入口，可在新工作目录验证整个离线路线。将 `$edited` 改为自己的文件即可。默认读取仓库里的纯验收程序。

```powershell
$engine = Split-Path -Parent (Split-Path -Parent $zi)
$edited = Join-Path $engine "examples/program/surface.ts"
$change = [ordered]@{
  schemaVersion = 1
  baseSha256 = $packet.baseSha256
  files = @(@{ path = "scenes/main.ts"; text = [IO.File]::ReadAllText($edited) })
}
[IO.File]::WriteAllText((Join-Path (Get-Location) "changes.json"), ($change | ConvertTo-Json -Depth 6))
node $zi revise idea.zim changes.json edited.zim
node $zi diff idea.zim edited.zim code-review.html
```

## 显式选择内置模型

下列命令会访问网络。仅在你决定发送 `$packet.request` 中的内容并已配置 `OPENAI_API_KEY` 时执行。示意中的 `$model` 是你指定、可用且支持结构化输出的模型名。若预览时传过 `--module`，调用时使用相同参数。

```powershell
node $zi draft idea.zim draft.zim --file scenes/main.ts --file zimotion.json --instruction $task --base-sha256 $packet.baseSha256 --model $model
node $zi diff idea.zim draft.zim draft-review.html
```

适配器调用 [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)，要求[严格结构化输出](https://developers.openai.com/api/docs/guides/structured-outputs)，只接受模型填写 `files`。版本和目的地由本机绑定。设置 `store: false`、90 秒超时与 16,000 输出 token 上限。默认只请求一次。服务侧的数据处理仍取决于[账号和端点的数据控制](https://developers.openai.com/api/docs/guides/your-data)。

`draft` 成功只意味着得到了 `needs-review`。它保留原件，在新目录写入静态检查通过的普通工程。`review` 给出每个文件去掉相同首尾后的行区间与两个摘要。合并多个不连续改动时，中间未变的行可能也在区间内。准确的逐行变更请用 `diff`。

## 只纠正一次编译错误

给上述 `draft` 命令追加 `--repair-once --usage`，可授权同一程序作者在必要时再请求一次。SDK 使用 `draftProgram` 的 `DraftBrief.repairOnce`。仅当选中 TypeScript 文件时可用。请同时考虑额外费用与发出的内容。

1. 本地编译器必须能定位全部 1–12 条诊断。每条都须指向本轮已选且内容已改变的 `.ts` 或 `.mts` 文件。报错文件的候选全文合计最多 96 KiB。
2. 纠错请求携带原始指令、已选 SDK、报错文件的候选全文和 `input.repair.issues`。每条记录包含相对路径 `path`、错误号 `code`、行 `line` 和 UTF-16 列 `column`，行列均从 1 开始。编译器自由文本可能含其他文件中的字面量，只留在本地诊断里。不要直接把完整日志交给外部服务。
3. 只能修正上述报错文件。其他改动沿用首稿。按原始摘要和全量工程再检查一次。成功时 `repair.issues` 保留首稿错误坐标，`review` 与原始工程比较。仍需审查源码和实际画面。
4. 拒绝、网络异常、错误格式、超出范围、再次失败或取消都会停止。静态检查不会运行场景，运行时错误与画面问题须通过预览和渲染核验。外部 Agent 可读取 `zimotion_revise` 的本地 `issues` 自行修改。MCP 不发起模型纠错。

[设计决定与授权范围](../adr/072-program-repair.md) · [按请求查看用量](32-PROVIDER-USAGE.md)

## 先读源码，再核验画面

拿到同事的离线意见时，可在 `context` 和 `draft` 中同时传 `--notes notes.json --report audit/quality.json`，替换成实际文件。用过自定义输入时带上原 `--data`。比较报告对应改稿这一侧。核对 `request.input.review` 后再决定是否提交模型。批注无法扩大允许修改的文件集合。[审片与交接](27-REVIEW-DESK.md)

`diff` 仅静态打开两份工程，比较其活动依赖及随附许可。可与普通编辑器、CLI、SDK 或外部 Agent 生成的任意修订版本配合。点击文件名跳转，展开省略的相同行和 SHA-256。报告可在离线环境使用，不加载脚本或外部资源。它包含已显示的源文件，按工程源码的权限保管。

1. 先看新增、删除与修改的范围，包括用户要求保持不变的内容。重点检查资源、网络访问、动态脚本、时间来源和高开销循环。检查源文件身份以及名为 `U+XXXX` 的隐藏字符提示。报告展示源文本，不会执行里面的 HTML。
2. `digestOnly` 非零时，另行检查原始文件。资源、许可证、非可编辑内容、非 UTF-8 文本、单文件超过 128 KiB 时只显示摘要。一页比较的文本预算为 1 MiB 和 24,000 行，累计按两侧计。过大的行匹配改用整段增删，不隐藏改动。
3. 审阅通过后再运行场景。HTML 和动态脚本仍需可信来源。校验仅覆盖工程结构、引用关系、TS 编译等边界。代码差异用 `diff`，执行后的像素差异用 `review`。在重要镜头、画幅和用户常改数据上逐一核对。

```powershell
node $zi produce edited.zim proofs --variant wide --variant square
node $zi quality edited.zim inspection --variant portrait --frame 16 --frame 25 --verify-seek
```

## 接入自有模型

从 `dist/packages/application/src/v1.js` 导入 `getSceneSdk`、`prepareProgramDraft`、`draftProgram`、`compareProgramSources`。本地 Provider 只实现一个方法。

```ts
import type { ProgramProvider } from "./dist/packages/application/src/v1.js";

export function replay(nextCode: string): ProgramProvider {
  return {
    async generateFiles(request, signal) {
      signal?.throwIfAborted();
      const entry = request.input.files.find(f => f.path === "scenes/main.ts");
      if (!entry) throw new Error("Select scenes/main.ts first");
      return { files: [{ path: entry.path, text: nextCode }] };
    },
  };
}
```

上面的离线适配器可以回放已写好的源码。把下一版入口源码传入 `replay`，将返回值交给 `draftProgram`，无需网络也能验证应用层的写稿与审核流程。只返回真正修改过的完整文件。接入时将 `request.instructions` 作为开发者约束，将 `request.input` 作为数据，将 `request.responseSchema` 作为答复约束。不得仅凭模型返回就直接运行。若模型可访问其他工具，相关权限由宿主控制。普通 Agent 无需调用模型适配器。

## 处理常见失败

| 诊断 | 处理 |
|---|---|
| `SOURCE_STALE` | 重新读取工程，合并用户的新修改。禁止只替换摘要强行发布。 |
| `PROGRAM_SCOPE`、`SOURCE_INVALID` | 确认文件与用户授权范围。拒绝越界、空修改、重复路径和未使用文件。 |
| `TYPESCRIPT_INVALID` | 查看路径、行列与具体类型错误。用 `sdk --module` 核对当前签名，修改后重提。 |
| `PROVIDER_CONFIG`、`PROVIDER_INCOMPLETE` | 使用已配置的模型，缩小请求，或通过本地助手和 `revise` 继续。 |
| `OUTPUT_EXISTS` | 选择新的目录。旧的草稿可用于比较或回滚。 |

[编程协议](../adr/037-program-assistance.md) · [源码比较](../adr/038-source-comparison.md) · [协议测试](../../tests/assistance.test.mjs) · [实图验证](../../tests/assistance-render.test.mjs) · [视觉接口](16-VISUAL-TOOLS.md)。本仓库的协议回归使用模拟响应，刻意不调用付费模型，也不把接口验证当作创作质量排名。
