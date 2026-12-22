# 查看内置模型用量

[设计决定](../adr/069-provider-usage.md) · [用量字段](../../packages/application/src/openai-usage.ts) · [命令行失败与两步调用测试](../../tests/critique.test.mjs)

## 何时启用

选择内置模型调用时，可在原有的 `plan`、`direct`、`draft` 或 `critique` 命令后加 `--usage`。不会增加调用次数或另存文件。只有在已获准分享材料、使用账号额度时运行以下示例。先选择可用模型并设置 `OPENAI_API_KEY`。

```powershell
node scripts/zimotion.mjs direct article.txt output/session --instruction "把原文编成中文口播稿" --model $model --usage
```

这条命令写稿后停止。要选择 Windows 本机配音并继续创作程序，可在新目录运行时追加 `--speech windows`。审片的选帧、原文依据与改稿授权按[选帧审片](30-VISUAL-CRITIQUE.md)执行。

命令成功时在标准输出的 JSON 中查看 `usage`，运行失败时查看标准错误的诊断 JSON。参数解析失败时可能没有该字段。未使用选项时输出格式保持不变。运行时配置不完整或材料检查在调用前失败时，数组为空。审片完成而改稿失败，仍可在同一份诊断中看到两次请求。强制终止进程可能没有回执。

## 字段

| 字段 | 含义 |
| --- | --- |
| step | plan 为原分镜，story 为口播编导，program 为视觉程序，repair 为一次编译纠错，critique 为看图审片 |
| status | parsed 表示已解析出结构化内容，之后还要经过工程规则检查。其他值包括 incomplete、refused、invalid、cancelled、timeout、http_error、transport_error |
| elapsedMs | 从本机尝试请求到解析或失败的耗时，不含配音、后续程序校验和渲染 |
| inputTokens、outputTokens、totalTokens | 模型服务在本次响应中报告的输入、输出、总量 |
| cachedInputTokens、reasoningTokens | 缓存输入和推理的分项。计算总量时不要将它们再次加入 |

计数缺失、不是非负安全整数或分项超出已知的对应总项时记录 null。调用超时或中断时，本机无法由此断定服务是否计费。不要从返回文字长度估算费用。参见 [OpenAI 计数说明](https://developers.openai.com/api/docs/guides/token-counting) 和 [Responses 用量字段](https://github.com/openai/openai-node/blob/master/src/resources/responses/responses.ts)。

用量数组不记录正文、模型名、凭证、响应文本和账号字段。命令本身的其他字段仍可能有本地路径或创作材料。评测时另记模型、执行范围、重试次数及账单金额。有证据时将美元金额填入[同题试验](31-AUTHORING-BENCHMARK.md)的 costUsd。没有可核实金额时省略。外部创作助手、配音、渲染和人的工作时间分别记录。

## 长程序、断线与接续

内置 OpenAI 适配器用[事件流](../adr/075-live-program-stream.md)接收视觉程序和编译修正，每次最多等待 6 分钟，其他阶段每次 90 秒。只采纳最终响应。流中断不会把已有片段当作程序，也不会自动重发。若本机已配置可信的 HTTPS 代理而 Node 直连超时，可按需在本次命令中使用 `node --use-env-proxy scripts/zimotion.mjs …`。请核实代理及数据处理权限。

若 `direct` 已生成 `story.json` 和 `timed.zim`，可在本机用 `context` 查看将发送的材料。核实账号用量、预算和模型后，单独选择是否重做视觉程序。这里用的是默认 TypeScript 工程。HTML 工程改用 `scenes/main.html`。

```powershell
$job = "output/film"
$task = (Get-Content "$job/story.json" -Raw -Encoding UTF8 | ConvertFrom-Json).request.instruction
node scripts/zimotion.mjs context "$job/timed.zim" --story "$job/story.json" --instruction $task --file scenes/main.ts
# 下列命令会产生一次新的在线请求。保留原稿和配音，使用全新的目标目录。
node scripts/zimotion.mjs draft "$job/timed.zim" "$job/second.zim" --story "$job/story.json" --instruction $task --file scenes/main.ts --model $artist --usage
```

若只有脚本就先用 `narrate` 完成本地校时。对已通过静态检查的待审程序先比较源码，确认可信后再运行。

## 调用次数

只写口播稿的 `direct` 和 `plan` 各至多一次。`direct --speech windows` 默认至多两次，`draft` 默认至多一次。仅在[明确允许一次纠错](17-ASSISTED-AUTHORING.md#只纠正一次编译错误)并满足条件时，两者可分别增加到三次、两次。`repair` 使用创作程序的模型。`critique` 仅审片至多一次，显式要求改稿时共至多两次。用量记录里的 `parsed` 不代表代码已编译或画面已审查。

## SDK

所有内置 OpenAI Provider 工厂都支持可选的第二个参数。它是同步观察回调。每个实际尝试完成时调用一次。建议只收集记录并在操作结束后另行保存，避免在观察回调中发起网络操作或抛出异常。

```ts
import {
  createOpenAIStoryProvider,
  createOpenAIProgramProvider,
  type OpenAIUsage,
} from "./dist/packages/application/src/v1.js";

const calls: OpenAIUsage[] = [];
const collect = (entry: OpenAIUsage) => { calls.push(entry); };
const writer = createOpenAIStoryProvider(writerModel, collect);
const artist = createOpenAIProgramProvider(artistModel, collect);
```

直接将这两个 Provider 用于 `directStory` 的编导和程序创作。审片与原分镜分别使用 `createOpenAICritiqueProvider` 与 `createOpenAIPlanningProvider`。MCP 不会调用内置在线模型，不提供宿主自身的用量。
