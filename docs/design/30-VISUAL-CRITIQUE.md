# 让模型看见选定画面

适用于普通 TS、HTML、单张图片和有声视频。先看正在评的版本，再决定是否需要改。审片模型可看选定缩略图和明确附带的文字，对运动和声音应另行检查。实施范围见 [ADR-066](../adr/066-visual-critique.md)。

## 先在本机确认

以下 PowerShell 示例假定 `$project` 指向已审查代码的工程。如果没有 `film` 输出，换成工程中实际存在的 ID 或省略 `--variant`。对带参数的工程在所有步骤带同一份 `--data`。

```powershell
$qa = node scripts/zimotion.mjs quality $project output/review --variant film --verify-seek --audio | ConvertFrom-Json
$qa.suggestedFrames
$instruction = '检查首帧数字的小图可读性、主体与背景的分离以及最后一镜的结论。保留准确的文案和声音。'
$chosen = @()
foreach ($n in @($qa.frames[0], $qa.frames[-1]) | Sort-Object -Unique) { $chosen += @('--frame', $n) }
$preview = node scripts/zimotion.mjs evidence $project $qa.report output/evidence.png --instruction $instruction @chosen | ConvertFrom-Json
$preview.sheet
$preview.samples
$preview.request
```

从 `quality` 已采样的帧中选择 1–6 个不同的全局帧号。只有一帧时只传一次 `--frame`。程序按时间排序，为每帧显示编号。需要更细的画面时只选一张，最长边可达 1080 像素。多张时每张最长边 640 像素。上限为每张原图 12 百万像素、32 MiB，整张交接图 4 MiB。橙色编号代表该帧有检查提示。选帧不含未采样时段。双版本报告继续用 `review`，此处选单个版本的 `quality.json`。

`evidence` 不运行场景、不调用模型。它会核对报告对应的工程、输入、画幅、时间和每张原图的像素摘要，按固定帧文件名读取原图。透明区域按黑底处理，不复制文件元数据。图片中可见的内容本身仍可能敏感。

示例手选采样首尾。也可先在[本地审片页](26-REVIEW.md#从样帧里挑一组复看)检查建议，按画面意图补选或替换，再用同样的 `--frame` 参数生成一张新的本地审片图。只在确认帧号、图像和可分享的内容后进入外部审查。建议列表与原始报告里的其他内容均不自动加入审片请求。

## 可选的原文核对

口播项目可以另选 [Story v1](29-NARRATION.md) 作为评审依据。比如原文说“发车间隔缩短”，数字核对无法判断画面大标题里的“提速”是否误导。用以下指令在本机核对要交给审片者的图文。

```powershell
$reference = @('--reference-story', 'story.json')
$preview = node scripts/zimotion.mjs evidence $project $qa.report output/with-source.png --instruction $instruction @chosen @reference | ConvertFrom-Json
$preview.request.input.frames | ConvertTo-Json -Depth 6
```

核对 `reference.quote` 和 `reference.narration`。前者是稿件中可在原文找到的连续引句，后者是该镜的口播句。引句即使很短也可能包含整篇原文。程序会先验证整稿与字幕、语言、镜头和区间的对应关系。只把所选帧对应的文字加入请求。无法据此判断所有事实或验证实际发音。批注也可能复述原文。

确认允许转交所选文字与画面后，使用在线审片时在下方 `critique` 命令加上相同的 `@reference`。没有核对引句的需求时，两次均省略该参数。选中的引句或口播内容变化，须重新检查请求摘要。原有 `--story` 用于写程序，不会开启原文核对。两者独立。

SDK 的 `EvidenceOptions.referenceStory` 接受 Story v1 对象。MCP 的 `zimotion_evidence` 可使用 `referenceStory` 对象或工作区内的文件路径。若宿主会转发参数，应确认它有权读取所传完整材料。见 [ADR-068](../adr/068-selected-story-references.md)。

## 外部创作助手

使用 `zimotion_evidence` 时，在工作区内指定 project、report、output、instruction 和 frames。检查返回的 PNG 和对应的 samples。只对看到的画面写出可以复查的判断，例如“第 0 帧数字与暗底对比太低，保留字号，取消入场的透明度变化”。不要根据几张图片推断整片或声音。

按 [批注 v1](../../packages/application/src/review-notes-v1.schema.json) 使用返回的 `reportSha256` 和 samples 中的帧号、镜头 ID。向 `zimotion_context` 提交 notes 对象或文件路径，另附原 report 路径、创作要求、可改文件和必要参数。可选 story。经 `zimotion_revise` 写入新工程。MCP 不调用付费模型，客户端宿主可能转交内容。

## 显式使用在线模型

需要区分审片与改稿消耗时，为 `critique` 加上 `--usage`，运行失败时检查诊断中的[用量记录](32-PROVIDER-USAGE.md)。

确认可把画面和要求发送到所选模型、允许使用账号额度后，选择支持图片输入和结构化输出的 OpenAI Responses 模型。沿用 `OPENAI_API_KEY`。模型接收与预览时相同的指令、图像、帧号、尺寸、帧率和所选帧的检查代码。默认不带原文。只有指定 `--reference-story` 时，才额外附带选中镜头的引句和口播句。审片请求不另附源文件、原始报告、路径或音轨。

```powershell
node scripts/zimotion.mjs critique $project $qa.report output/notes.json --model $model --instruction $instruction @chosen --evidence-sha256 $preview.evidenceSha256
```

若希望模型提出建议后直接写一份新程序，在上述调用中同时添加 `--file scenes/main.ts --destination revised.zim`。口播稿可再带 `--story story.json`。这个选项会在存在修改意见时额外向模型发送明确授权的场景代码、SDK 声明、批注和可选的口播方向。默认改稿作者只收到文字材料，沿用审片模型。需要修改清单或换配音时另行操作。

### 让改稿作者也看到画面

当问题涉及主体轮廓、留白、材质或几个镜头太相似时，可以用 `--share-sheet` 将同一张选帧 PNG 再发送一次。用 `--program-model` 单独指定改稿作者，这两个参数可分别选择，都需要明确可改文件和新目录。授权共享时，两个模型都要支持图片和结构化输出。改稿请求可能再次按图像计费。只发送已核对的画面，不附加未选帧、录音或原始报告。

以下是上一个命令的替代用法。实际运行时选用一个，确保批注和工程目标均不存在。

```powershell
node scripts/zimotion.mjs critique $project $qa.report output/art-notes.json --instruction $instruction @chosen --evidence-sha256 $preview.evidenceSha256 --model $critic --program-model $artist --file scenes/main.ts --destination revised.zim --share-sheet --usage
```

SDK 在 `CritiqueOptions.revision` 传入程序作者的 `provider` 和 `shareSheet: true`。程序请求的 `reviewSheet` 是独立的 PNG 字节，图像不写入文本上下文或批注文件。审片者的 `--reference-story` 只授权相应引句给审片者，改稿需要已校时的脚本时单独加 `--story`。注意画面与批注本身可能含有原文。MCP 仍提供本地交接。见 [ADR-076](../adr/076-visual-program-review.md)。

核对封面时选这张封面自己的 `quality.report` 和全局帧号。视频和两张封面可能使用同一帧号。要求修改指定画幅时，按 `output.id` 或输出类别与尺寸区分它们。模型没有看过的输出须另行检查。重新跑 `produce`，比较要求保留的图片、正式视频和音轨。

每次最多一次审片加一次改稿。请求使用现有超时和生成长度预算，实际费用由账号和模型决定。本机校验每张图恰有一条对应结论，先保存批注再写程序。没有修改意见、响应错误、检查失败或已取消时不继续发起新请求。图像上显示的文字和模型建议均按不可信数据处理。保留意见不会撤销技术告警。

## 选择交付版本

对照源文件，确认新程序可信后再执行。比较指定镜头、切点和相邻镜头。若观察到意外变化，保留原版并根据诊断另行改稿。工程不覆盖原文件。

```powershell
$comparison = node scripts/zimotion.mjs diff $project revised.zim output/sources.html | ConvertFrom-Json
$comparison.path
# 查看源码差异，确认两个版本均可信后
node scripts/zimotion.mjs review $project revised.zim output/compare --shot $preview.samples[0].shot --variant film --audio --base-sha256 $comparison.baseSha256 --revision-sha256 $comparison.revisionSha256
```

例如，修改一张跨镜头的图表，下一镜也需要同步挪动以防跳位。以第一镜为 `--shot` 对照时，第二镜的变化会进入 `unexpectedFrames`。复核这些帧和音轨，记录保留理由，再确定交付版本。

[SDK](../../packages/application/src/v1.ts) 分别提供 `prepareVisualEvidence`、`critiqueProject` 和 `createOpenAICritiqueProvider`。第三方实现可实现 `CritiqueProvider.inspect`，先看 responseSchema，只返回所选帧的 frame、decision 和 text。不接收文件路径、全局摘要或未选画面。 [测试](../../tests/critique.test.mjs) 区分真实图片、外部工具交接与模拟网络响应。
