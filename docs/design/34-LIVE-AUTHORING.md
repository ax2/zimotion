# 用一篇新原文验收有声短片

先选一篇从未在程序中出现过的文字。可以只给题材、受众和风格。提前写下观众看完应理解的关系、不能改变的事实，以及哪些画幅需要独立构图。题材图形、文案和分镜留在创作工程里。以下操作也适用于换题后的复测。

## 从原文到第一版

示例用 PowerShell。先安装依赖并运行 `pnpm build`。准备 UTF-8 的 `article.txt`、可用的 FFmpeg、受控 Chromium 和匹配语言的 Windows 语音。在授权范围内配置 `OPENAI_API_KEY`，将 `$writer` 和 `$artist` 设为可用的结构化输出模型名。每次使用新目录。逐步运行，任何步骤失败都先查看诊断。

```powershell
$zi = 'scripts/zimotion.mjs'
$job = 'output/new-story'
$task = '将这段内容做成未来风格的中文口播视频，普通话 zh-CN。让观众从画面中看出变化的原因。'
node $zi direct article.txt $job --instruction $task --model $writer --speech windows --program-model $artist --width 1280 --height 720 --fps 24 --usage
```

这一步至多产生两次在线请求。编导读原文，组织有逐句出处的口播和视觉意图。本机逐句配音后，程序作者按实测帧区间写场景。审查 `story.json` 中的数字、单位、因果、语气与引句。关键字可用 `--keep` 锁定。想先定稿时，单独[只生成口播稿](29-NARRATION.md#内置模型)。

- 中断时先看[已返回用量和续作方法](32-PROVIDER-USAGE.md#长程序断线与接续)。保留 `timed.zim`，用 `context` 核对后再决定是否用 `draft` 单独重写画面。超时也可能计费。
- 无内置模型凭证时，按[外部 Agent 路径](29-NARRATION.md#用外部-agent-编导)用 `story`、`narrate`、`context` 和 `revise`。用已授权录音时逐句导入 WAV。已有普通 TS 或 HTML 工程也能直接进入本机检查和渲染。

## 审查代码，再看像素

```powershell
$story = "$job/story.json"
$project = "$job/draft.zim"
$diff = node $zi diff "$job/timed.zim" $project "$job/changes.html" | ConvertFrom-Json
$diff.path
```

打开差异页并检查未展开的代码。确认可信后，用审过的摘要执行下列本机命令。若程序改过，要重新审查和取摘要。

```powershell
$pin = $diff.revisionSha256
$qa = node $zi quality $project "$job/check" --variant film --base-sha256 $pin --audio --verify-seek --verify-captions | ConvertFrom-Json
$proof = node $zi produce $project "$job/proofs" --check-proofs --base-sha256 $pin | ConvertFrom-Json
$qa.viewer
$qa.captionChecks
$proof.sheet
```

1. 静音看开头、变化发生时和结尾。缩小后能否辨认主形，视点和材质是否帮助观众理解变化。用 `--frame` 补看剪辑点、运动极值和停顿边界。相邻采样相同可能是有意停留。
2. 用耳朵检查语气、读音和转折。读一遍字幕，在高光、淡出和末句处检查对比度。[换字检查](19-CAPTIONS.md#换字后画面是否跟着变化)只测试像素是否响应，不能保证拼写、可读性或口型。
3. 分别查看视频样帧、横封面和方封面。按最终尺寸看标题与主体的关系。文字探测可能看不到绘图路径。三维构图可按[真实网格取景](16-VISUAL-TOOLS.md#把三维主体放进指定区域)，用[带状环境反射](28-MATERIALS.md#环绕曲面的反射)随曲面组织明暗。不要为所有风格强制使用同一套特效。

## 按画面改稿

需要时选 1–6 个不同的已采样帧。下例选首尾和中间帧。若问题在封面，用该封面的独立质量报告和帧号。先在本机看清缩略图及将交给审片者的文字。

```powershell
$frames = $qa.frames
$chosen = @($frames[0], $frames[[int][Math]::Floor($frames.Count/2)], $frames[-1]) | Sort-Object -Unique
$selection = @()
foreach ($f in $chosen) { $selection += @('--frame', $f) }
$ask = '核对原意和构图。找出最影响理解的画面问题，结合具体帧说明修改。保留旁白、时长和无关输出。'
$e = node $zi evidence $project $qa.report "$job/selected.png" --instruction $ask --reference-story $story @selection | ConvertFrom-Json
$e.sheet
$e.request
```

可以在这里交给外部助手。若另行授权内置模型审片和改稿，将 `$critic` 设成支持视觉输入的模型。下面的命令至多再发两次请求。`--reference-story` 给审片者相应引句，`--story` 给作者编导信息。`--share-sheet` 让改稿作者也看到这张图，可能再收一次图像费用，作者也须支持图片。省略它时只给作者文字材料。详见[分享范围](30-VISUAL-CRITIQUE.md)。

```powershell
$next = "$job/revised.zim"
node $zi critique $project $qa.report "$job/notes.json" --instruction $ask --reference-story $story @selection --evidence-sha256 $e.evidenceSha256 --model $critic --program-model $artist --file scenes/main.ts --destination $next --story $story --share-sheet --usage
```

只有实际写出新稿时才与原工程做 `diff`。检查源码，确认后将 `$project`、`$pin` 指向选定工程和对应的 `revisionSha256`，换新目录重复检查。比较时保留相同帧位、声音、尺寸和帧率。按 `frame.output?.id` 区分输出，改封面后还要检查其他封面和整段正片。对固定样帧的修改可能在换配音后失效。

## 出片与交接

```powershell
$run = node $zi produce $project "$job/masters" --base-sha256 $pin --check-proofs --render --workers 2 --wait | ConvertFrom-Json
$run.outputs
```

先检查作业、解码结果、音轨与封面。从视频作业的 [frameSequence](26-REVIEW.md#从整段成片定位停留) 看最久的停留区间，用整片摘要核对应该保留的画面。下面的完整交付包括原文、录音和源码，仅用于有权接收它们的人。只交媒体时省略 `--editable`、`--caption speech` 和 `--story $story`。

```powershell
$copy = node $zi handoff $project $run.report "$job/delivery" --report-sha256 $run.reportSha256 --editable --caption speech --story $story | ConvertFrom-Json
node $zi verify-handoff "$job/delivery" --report-sha256 $copy.reportSha256
$copy.page
```

移动整个目录后仍可[本机核对和重建](33-HANDOFF.md)。要比较美感，可用[匿名评审](31-AUTHORING-BENCHMARK.md)随机呈现相同稿件、声音和时长的不同版本，单独记录观众判断。

## 2026-12-22 本机实测

三篇新写的中文短文。编导用 GPT-6.2-Sol，第一题的首稿程序和第一次改稿用 GPT-6.3-Astra，其他程序及看图审片用 GPT-6.2-Sol。Windows 合成旁白，H.264、24 fps，双声道 AAC。测试者选择各轮指令、画面、模型和验收版本，核对最终场景文件与模型返回内容一致。没有手改成片程序。三维题明确指定了取景接口，改稿也指定了反射接口。

| 验收问题 | 交付与核对 | 发现与处理 |
|---|---|---|
| 普通未来风格要求能否画出原文的因果关系 | 横屏，8 句，645 帧，31 个采样点，首稿与两轮返修 | 片尾全黑。首轮修图后发现最后一句写死，4 个采样点换字幕不变，两张封面有安全区提示。再次改稿后这些提示消失。 |
| 换风格和画幅后能否只改方封面 | 竖屏纸艺，6 句，504 帧，24 个采样点，两个版本 | 自动检查没报错，审图发现图文相挤。方图重排，504 帧、MP4 和横封面逐字节相同。程序依赖具体帧号，换帧率时失效，见后续复测。 |
| 真实三维曲面能否在转动中保持构图和材质层次 | 横屏，5 句，485 帧，22 个采样点，两个版本 | 改变了 485 帧的画面，保留稿件、声音和字幕。加反射带前，旧程序在新引擎下 22 个采样帧与 3 张样图逐字节相同。 |

七次正式输出共 3,913 帧。三份选定交付共 1,634 帧，77 个采样点与生产原帧匹配，逆序复现通过，换字均有响应。混音削波数为零。三片分别仍有 1、5、2 个重复采样提示。逐项核对每份交付的 13 个文件，并保留独立清单。测试材料和模型回执不随仓库发布。

另按顺序检查七版所有原帧的像素，再乱序输入同批 PNG 核对摘要和停留区间。第一题首版的 641–644 帧接近全黑，改稿后没有再命中。三维稿首尾各自的停留从 112、110 帧缩短到 31、34 帧。纸艺稿的最长停留是 91 帧，在提出问题后留给观众比较两组图形。三个选定版本都未命中全片检查中的近黑、近白、纯色或同镜头单帧闪变阈值。有限的指标不能排除其他视觉问题。

兼容性另用此前的 21 份交付工程复核。开启字幕换字和倒序检查后，132 个视频采样帧与旧基准相同，132 个换字试探均有响应，63 张正式样图与原交付逐字节一致。这些工程没有重新调用在线模型，不计入本次三篇创作。

共尝试 16 次在线请求，14 次收到用量，两次连接中断或超时。按当时的[标准价格](https://developers.openai.com/api/docs/pricing/)和完整输入计价，已知部分约 1.41 美元，两次缺回执另预留约 1.60 美元。预留不代表实际扣费。未核实账单，未做独立观众评分。这批材料用于发现问题和验证改动，仍需在独立文本上检验迁移效果。

## 换时间线复测

另取六句竖屏稿，按相同录音重新校时至 30 fps。原程序的方图在代表帧由 252 变为 315 时出现图文重叠。第 405 帧还在提问，供比较的参照物已提前退场。此时换字幕检查仍然通过。复测时应检查视觉动作与语义的关系。

以下工程由外部 Agent 另存改编，只把离散动作接入[逐句帧映射](29-NARRATION.md#换配音后保留原动作)，并用输出 ID 选择方图布局，固定原封面的设计时刻。三个工程共用同一份改编后的场景文件，未重新调在线模型，未计入上文七版。

| 变化 | 编码前 PNG 逐帧对照 | 另行核对 |
|---|---|---|
| 保持原稿 24 fps | 504 帧全部与对应原帧相同 | MP4、两幅封面、SRT、VTT 和配音逐字节相同。 |
| 同稿 30 fps | 630 帧与逐句独立计算的设计帧相同，覆盖原来全部 504 帧 | 第 405 帧对应原第 324 帧。两幅封面、录音和混音不变。19 个采样点逆序复现并响应换字。 |
| 原有六段录音分别调速，保持 24 fps | 四句变短、两句变长。478 帧对应 465 个原始帧位，逐帧比对全相同 | 经逐句 WAV 入口生成了新的音轨、字幕和镜头边界。两幅封面不变，18 个采样点逆序复现并响应换字。 |

切换到新语速会改变部分动作的停顿长度。对连续摄影机运动优先按进度求值。这里验证的是程序主动使用接口后能否复现既定动作，尚未统计生成模型在新题上自主选用接口的比例。

## 材质和纹理复测

这一组由外部 Agent 在本地编写或改编，没有额外在线请求，单独核对两种用法。

**已有的三维程序能否只换表面处理。** 先用新引擎原样渲染模型终稿，22 个采样点和 3 张正式样图与旧版本逐字节一致。再在副本上保留十二块曲面、机位和口播，用[材质蒙版](28-MATERIALS.md#在一块曲面上画两种材质)让刻线沿曲面展开。第一版连续重复的纹样过于均匀，第二版减少纹样后边缘高光过亮，第三版压低反光并调整光晕。最后一版同时调了灯光和后期，不能把所有变化归因于蒙版。

重制的 485 帧与原片逐帧有差异。抽查的 22 帧倒序复现、响应字幕试替换，并与正式渲染对应帧一致。工程清单、分镜、录音、SRT 和 VTT 均未变。整片检查标出四段停留，帧范围为 `[0,31)`、`[192,211)`、`[233,259)`、`[451,485)`。交付前仍需看这些停顿是否给观众留出了合适的观察时间。

**相同工具能否迁移到独立工程。** 在新的球面和轨迹上检查细颗粒、连续色块和接缝。按相邻名称取帧随机值时，在一块 382 × 190 的内部采样区测得水平邻值相关系数约 0.876。改用 `randomChannel` 后约为 0.003，底色中规则的斜纹仍然明显。因此又把底色改成沿 U 方向衔接的[多层连续噪声](16-VISUAL-TOOLS.md#连续纹理和循环)。相关系数只用来定位特定纹理里的异常，不能评价美感。

同一程序输出 1880 × 800、1080 × 1080、810 × 1440 三种静图及 1280 × 720、24 fps 的四秒无声视频。12 个采样点逆序一致。单独调整封面的取景时刻，再把渲染从一个进程换成两个进程，96 张视频原帧和 MP4 仍逐字节一致。两支影片共 581 帧，逐帧复核未发现近全黑、近全白、纯色帧或被标记为突闪的画面。以上是同一环境下的对照，没有独立美学评分，也未测试在线模型能否主动用好这两项新工具。
