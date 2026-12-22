# 让模型看见选定画面

适用于普通 TS、HTML、单张图片和有声视频。先看正在评的版本，再决定是否需要改。审片模型只能看到选定缩略图，对运动和声音应另行检查。实施范围见 [ADR-066](../adr/066-visual-critique.md)。

## 先在本机确认

以下 PowerShell 示例假定 `$project` 指向已审查代码的工程。如果没有 `film` 输出，换成工程中实际存在的 ID 或省略 `--variant`。对带参数的工程在所有步骤带同一份 `--data`。

```powershell
$qa = node scripts/zimotion.mjs quality $project output/review --variant film --verify-seek --audio | ConvertFrom-Json
$qa.frames
$instruction = '检查首帧数字的小图可读性、主体与背景的分离以及最后一镜的结论。保留准确的文案和声音。'
$chosen = @('--frame', $qa.frames[0], '--frame', $qa.frames[-1])
$preview = node scripts/zimotion.mjs evidence $project $qa.report output/evidence.png --instruction $instruction @chosen | ConvertFrom-Json
$preview.sheet
$preview.samples
$preview.request
```

从 `quality` 已采样的帧中选择 1–6 个不同的全局帧号。只有一帧时只传一次 `--frame`。程序按时间排序，为每帧显示编号。需要更细的画面时只选一张，最长边可达 1080 像素。多张时每张最长边 640 像素。上限为每张原图 12 百万像素、32 MiB，整张交接图 4 MiB。橙色编号代表该帧有检查提示。选帧不含未采样时段。双版本报告继续用 `review`，此处选单个版本的 `quality.json`。

`evidence` 不运行场景、不调用模型。它会核对报告对应的工程、输入、画幅、时间和每张原图的像素摘要，按固定帧文件名读取原图。透明区域按黑底处理，不复制文件元数据。图片中可见的内容本身仍可能敏感。

## 外部创作助手

使用 `zimotion_evidence` 时，在工作区内指定 project、report、output、instruction 和 frames。检查返回的 PNG 和对应的 samples。只对看到的画面写出可以复查的判断，例如“第 0 帧数字与暗底对比太低，保留字号，取消入场的透明度变化”。不要根据几张图片推断整片或声音。

按 [批注 v1](../../packages/application/src/review-notes-v1.schema.json) 使用返回的 `reportSha256` 和 samples 中的帧号、镜头 ID。向 `zimotion_context` 提交 notes 对象或文件路径，另附原 report 路径、创作要求、可改文件和必要参数。可选 story。经 `zimotion_revise` 写入新工程。MCP 不调用付费模型，客户端宿主可能转交内容。

## 显式使用在线模型

确认可把画面和要求发送到所选模型、允许使用账号额度后，选择支持图片输入和结构化输出的 OpenAI Responses 模型。沿用 `OPENAI_API_KEY`。模型接收与预览时相同的指令、图像、帧号、尺寸、帧率和所选帧的检查代码。不附加原文、源文件、原始报告、路径或音轨。

```powershell
node scripts/zimotion.mjs critique $project $qa.report output/notes.json --model $model --instruction $instruction @chosen --evidence-sha256 $preview.evidenceSha256
```

若希望模型提出建议后直接写一份新程序，在上述调用中同时添加 `--file scenes/main.ts --destination revised.zim`。口播稿可再带 `--story story.json`。这个选项会在存在修改意见时额外向模型发送明确授权的场景代码、SDK 声明、批注和可选的口播方向。只生成一次待审程序，不重复发送画面。需要修改清单或换配音时另行操作。

每次最多一次审片加一次改稿。请求使用现有超时和生成长度预算，实际费用由账号和模型决定。本机校验每张图恰有一条对应结论，先保存批注再写程序。没有修改意见、响应错误、检查失败或已取消时不继续发起新请求。图像上显示的文字和模型建议均按不可信数据处理。保留意见不会撤销技术告警。

## 选择交付版本

对照源文件，确认新程序可信后再执行。比较指定镜头、切点和相邻镜头。若观察到意外变化，保留原版并根据诊断另行改稿。工程不覆盖原文件。

```powershell
node scripts/zimotion.mjs diff $project revised.zim output/sources
node scripts/zimotion.mjs review $project revised.zim output/compare --shot $preview.samples[0].shot --variant film --audio
```

[SDK](../../packages/application/src/v1.ts) 分别提供 `prepareVisualEvidence`、`critiqueProject` 和 `createOpenAICritiqueProvider`。第三方实现可实现 `CritiqueProvider.inspect`，先看 responseSchema，只返回所选帧的 frame、decision 和 text。不接收文件路径、全局摘要或未选画面。 [测试](../../tests/critique.test.mjs) 区分真实图片、外部工具交接与模拟网络响应。
