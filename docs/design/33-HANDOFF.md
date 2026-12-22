# 把已审阅的成片和封面交给别人

给观众看片时，通常只需影片、图片和离线页面。交给另一位作者继续改稿时，可以同时带上源程序、素材和这次生成时使用的参数。原文、字幕与可编辑工程分别选择。所有操作在本地完成。

## 先核对，再交付

以下命令从已构建的仓库运行。示例使用带 `film`、`wide`、`square` 和 `speech` 轨的可信口播工程。其他工程从 `check` 获取自己的输出和轨道 ID。生产与交付分别使用输出目录，交付目标必须是新目录。

```powershell
$zi = "scripts/zimotion.mjs"
$project = "film.zim"
$proofs = node $zi produce $project output/proofs --check-proofs | ConvertFrom-Json
$proofs.page
$proofs.outputs | ForEach-Object { $_.id; $_.quality.warningCodes }
```

先看[每种尺寸的原图](14-PROGRAM-AUTHORING.md#核对每种尺寸的图片)。有视频时还要复查运动、声音和切点。准备好后再正式编码。已取得含检查记录的正式生产回执时，可以直接使用它，跳过再次生产。

```powershell
$run = node $zi produce $project output/masters --base-sha256 $proofs.baseSha256 --check-proofs --render --workers 2 --wait | ConvertFrom-Json
$run.page
$run.reportSha256
```

检查成片，保存 `$run.report` 和 `$run.reportSha256`。交付使用生产总表 `production.json`，单项 `quality.json` 用于看图改稿。回执保留在本机，里面有绝对路径和作业信息。

### 给观众

```powershell
$copy = node $zi handoff $project $run.report output/viewer --report-sha256 $run.reportSha256 | ConvertFrom-Json
$copy.page
```

打开 `output/viewer/index.html`。页面、成片、指定帧 PNG、独立静态图和 `handoff.json` 都在此目录内。任一视频只有样张、排队、失败或取消时，交付不会成功。单帧检查的文字提示仍须作者判断。

### 给接手的作者

```powershell
$edit = node $zi handoff $project $run.report output/editor --report-sha256 $run.reportSha256 --editable --caption speech --story story.json | ConvertFrom-Json
$edit.page
```

- `--editable` 加入 `project.zim` 和 `inputs.json`。包括当前源码依赖、声明的素材、许可文件和本次合并后的参数。工程原有的默认值保持不变。素材可能包含未出镜的内容。请核对是否允许交接。
- 每个 `--caption ID` 生成一组 SRT 和 WebVTT，保留轨 ID 与文件的对应关系。SRT 精确到字幕句，存在逐词时序时请使用 WebVTT。与 [caption-export](19-CAPTIONS.md) 共用文本和大小检查。超限或不能按 SubRip 规则表达的字幕可省略该选项，另行导出 VTT。
- `--story story.json` 明确加入**完整原文、用户要求、引句、口播与镜头说明**。该选项必须对应工程的语种、镜头 ID、字幕句和时间。离线页可展开原文、播放时跟读和点击口播句定位。首次打开会标记样帧时间。浏览器播放定位用于复看，逐帧审核仍看原帧。请在交付前另行核对原文出处、事实、授权和发音。

### 只有静态图

```powershell
$art = node $zi produce $project output/cover-run --variant wide --variant square --check-proofs | ConvertFrom-Json
node $zi handoff $project $art.report output/covers --report-sha256 $art.reportSha256
```

纯图片不需要启动 FFmpeg。用实际需要的 `--variant` 选择输出，只有一个自定义比例也能独立交付。生产时若传入 `--data title.json`，在交付命令也带上同一份数据。数据的有效值和类型必须一致。

## 接收时先核对文件

将交付目录整体复制或解压。把交付时返回的 `$edit.reportSha256` 单独保存，交给接收方。使用它复核清单及所有文件。

```powershell
node $zi verify-handoff output/editor --report-sha256 $edit.reportSha256
```

仅检查目录内部一致性时可以省略摘要，结果为 `pinned: false`。成功结果中的 `files` 和 `bytes` 不含清单本身。缺失、额外文件或目录、链接、摘要不同都会导致检查失败。操作系统或编辑器生成的隐藏文件也会报告。保留收到的原目录，在副本中编辑。这个检查不加载页面、不编译工程、不解码媒体，也不能判断代码是否可信。

## 移动和复现

复制整个新目录。可编辑版应在检查代码及素材后，从安装相同 ZiMotion 的工作区运行以下命令。将 `$d` 设为收到的目录。不要执行来历不明的场景。

```powershell
$d = (Resolve-Path "output/editor").Path
$files = Get-Content "$d/handoff.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$selection = foreach ($item in $files.outputs) { "--variant"; $item.id }
node $zi produce "$d/project.zim" output/rebuilt --data "$d/inputs.json" --base-sha256 $files.editable.baseSha256 --check-proofs @selection
```

这会重建相同画幅的图片和视频样帧。正式出片加 `--render --wait`。若已编辑源码，应重新审查并使用新摘要。要复现相同像素，保持工具版本、字体、浏览器和机器环境一致。画面、声音都来自项目自身，运行已交付工程不需要重新请求模型或合成语音。

如已指定[成片画质](14-PROGRAM-AUTHORING.md#选择成片画质)，交付页的视频旁会显示 CRF，`handoff.json` 中对应的 `outputs[].crf` 记录当时的整数选择。重建视频时把该值交给 `--crf`。若清单未提供该项，按原命令省略它。交接会比对生产记录、作业和快照，接收端的文件验证可检查画质字段的格式及其所属媒体类型。文件完整性不能证明不同编码环境的输出相同。

## 给程序和 Agent

| 接口 | 用法 |
|---|---|
| 接收核对 | SDK `verifyHandoff(directory, {reportSha256})`，MCP `zimotion_verify_handoff` 传 `directory` 和可选的 `reportSha256`。不一致时报告 `HANDOFF_INTEGRITY` 和问题位置。 |
| SDK | `handoffProject(directory, productionReport, destination, { reportSha256, inputs, editable, captions, story })`，参数以 [HandoffOptions](../../packages/application/src/handoff.ts) 为准。 |
| MCP | `zimotion_produce` 传 `checkProofs: true`。有影片时同时传 `render: true`，用 `zimotion_jobs` 检查每项 `job.directory`。成功后调用 `zimotion_handoff`，传 `project`、`report`、`destination`，按需带上 `reportSha256`、`data`、`editable`、`captions` 和 `story`。 |
| 回执 | 生产返回的 `reportSha256` 对应 `production.json` 原始字节。交付返回的 `reportSha256` 对应新的 [handoff.json](../../packages/application/src/handoff-v1.schema.json)。交付清单内路径相对于交付目录，逐文件列出字节数和 SHA-256，清单自身除外。 |
| 验证 | 检查过的 PNG、视频作业的快照、对应编码前原帧及复制后的成片必须相符。后台生产回执仅记录提交时状态，交付会重读最终作业结果。缺少核验记录的旧工程产物仍可查看，交付命令需要新版的 `produce --check-proofs` 回执。 |

`SOURCE_STALE` 表示工程变动。`HANDOFF_INVALID` 表示输入、交付规格、媒体或作业与回执不符。`STORY_MISMATCH` 表示脚本与口播时间线不一致。出现 `OUTPUT_EXISTS` 时选择其他新目录。修正问题前保留原件。摘要能帮助发现文件变化，不能证明不受信来源的真实性。交付操作不会运行作者场景、发起模型调用或上传文件。

[ADR-071](../adr/071-portable-handoff.md) · [图片与后台影片测试](../../tests/program-render.test.mjs) · [逐句定位和工程移动测试](../../tests/story-render.test.mjs)
