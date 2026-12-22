# ZiMotion

ZiMotion 是 Zicode 的开源图像与视频编程软件。你或 AI 助手编写 TypeScript、HTML/CSS 和着色器，在同一份工程里定义输入数据、时间、构图与输出。换题材可以直接重写场景，换文案或尺寸只需调整已公开的参数。支持本地无 Key 渲染、源文件改稿、素材导入、批量 PNG、帧序列、WAV 混音和有声 MP4。

[编程指南](docs/design/14-PROGRAM-AUTHORING.md) · [AI 写代码与审阅](docs/design/17-ASSISTED-AUTHORING.md) · [可视调参](docs/design/21-INPUT-CONTROLS.md) · [批量生产](docs/design/22-BATCH.md) · [同帧选稿](docs/design/18-COMPARE-INPUTS.md) · [字幕与文字排版](docs/design/19-CAPTIONS.md) · [视频选片](docs/design/20-VIDEO.md) · [素材与声音](docs/design/15-MEDIA.md) · [视觉编程](docs/design/16-VISUAL-TOOLS.md) · [路径、排字与主体留位](docs/design/23-PATHS.md) · [图层和混合](docs/design/24-COMPOSITING.md) · [修改转场](docs/design/25-TRANSITIONS.md) · [逐帧复查](docs/design/26-REVIEW.md) · [当前交付与下一步](docs/DELIVERY-PLAN.md) · [主视觉与成片评审](docs/design/13-ART-DIRECTION.md) · [同类产品研究](docs/design/12-COMPETITIVE-RESEARCH.md)

## 从原文做口播视频

让 AI 先做编导，再按每句录音的实际时长写程序。用户可以保留原话、指定关键数字，换用自己的声音，拿到可编辑场景、字幕和多画幅输出。见[口播工作流](docs/design/29-NARRATION.md)与[换配音后保留原动作](docs/design/29-NARRATION.md#换配音后保留原动作)。

```sh
pnpm zimotion story article.txt --instruction "将这段内容做成未来风格的口播视频"
```

这个命令在本地准备给 WorkBuddy 等外部 Agent 的请求和脚本格式。Agent 填写口播稿后用 `narrate` 校时，用 `context --story` 和 `revise` 编写场景。希望调用内置模型时，可显式用 `direct` 生成口播稿或继续到待审程序。镜头内容、色彩和绘制方式由作者设计。

需要分开选模型时，用 `direct --model` 指定编导，再用 `--speech windows --program-model` 指定本地配音与视觉程序模型。只有显式加上 `--repair-once` 才允许程序模型为 TypeScript 编译错误再尝试一次，可能产生额外费用。`--usage` 逐次列出返回用量。[完整命令与发送范围](docs/design/29-NARRATION.md#给编导与视觉作者分别选模型)

## 让 AI 看图改稿

已审查的普通工程可用 `quality` 生成实图报告，再用 `evidence` 查看选定帧。口播工程可选择 `--reference-story story.json`，一并核对所选镜头的原文引句和口播。外部 Agent 可把逐帧批注交给 `context`。显式使用在线 `critique` 时先核对缩略图和请求内容，按需生成一份待审程序。见[选帧与审片](docs/design/30-VISUAL-CRITIQUE.md)。

`quality` 提供[最多六张复看建议和本地换选](docs/design/26-REVIEW.md#从样帧里挑一组复看)。加 `--verify-captions` 可[定位换掉字幕后画面没有变化的采样帧](docs/design/19-CAPTIONS.md#换字后画面是否跟着变化)。审片和程序改稿可分开选模型。指定可改文件和新工程后，`critique --program-model` 选择改稿作者，只有明确加上 `--share-sheet` 才把同一张已核对的选帧图也发给它。生成的长程序按[完整响应](docs/design/32-PROVIDER-USAGE.md)接收。可查看[实际流程、验收依据和限制](docs/design/34-LIVE-AUTHORING.md)。

三维画面可用 [`fitStageCamera`](docs/design/16-VISUAL-TOOLS.md#把三维主体放进指定区域) 把真实网格放入为主体预留的区域。给视频字幕留出下方空间，为横封面和方封面分别选机位、设标题区。相同接口可由作者、内置模型或外部 Agent 使用。

当镜头围绕曲面移动时，可用 [`environmentBands`](docs/design/28-MATERIALS.md#环绕曲面的反射) 控制带状环境反射的位置、色彩和宽度。光带随曲面、粗糙度、拉丝方向与清漆层响应。

用 [`createSurfaceMask`](docs/design/28-MATERIALS.md#在一块曲面上画两种材质) 在同一块网格上画不同的材质和浅浮雕。用 [`createNoiseField`](docs/design/16-VISUAL-TOOLS.md#连续纹理和循环) 生成沿曲面衔接的纹理，或让动作随时间循环。可把强度、颜色和封面取景时刻作为独立参数交给编辑者。

用 [`applyLight` 的定向光芒](docs/design/16-VISUAL-TOOLS.md#从亮点拉出定向光芒)让反射随画面里的亮点移动。可用同一个矩形为封面排字、给字幕留白，并保护这片区域免受定向光影响。

用 [`chooseTextPlacement` 给文字选位](docs/design/16-VISUAL-TOOLS.md#在实际背景上给标题选位)。提供可用的构图和配色，程序按背景像素与主体保留区选择。多张参考画面可以共用一个位置与字色。

两版渲染完成后，可用 [`compare-frames`](docs/design/26-REVIEW.md#比较两版成片的指定区域) 在原图中逐帧核对字幕、标志等位置。用 `--proof` 保存局部变化最多的那一帧的前后对照图。此操作不需要重新渲染。

使用内置在线模型时，给命令加上 `--usage` 可查看[每次调用的用量和耗时](docs/design/32-PROVIDER-USAGE.md)。比较多个已交付的版本时，可以在本机[建立匿名审片页](docs/design/31-AUTHORING-BENCHMARK.md)。同一题可逐帧切换，分别记录原意、画面、动作和观看意愿。无需上传成片。

## 一次整理成片、封面和可编辑工程

对已审核的项目用 `produce --check-proofs` 出图，有视频时加上 `--render --wait`。审阅后将返回的 `production.json` 路径交给 `handoff`。默认交付目录只包含媒体、离线页面和清单。需要接手改稿时加 `--editable`，用 `--caption` 选字幕轨，用 `--story` 附上原文和脚本。带口播稿的页面可以逐句定位。[交付、隐私与移位重建](docs/design/33-HANDOFF.md)

接收方可用 `pnpm zimotion verify-handoff 交付目录` 在不运行工程的情况下核对所有文件。持有另存的交付清单摘要时加 `--report-sha256` 核对清单本身。

## 快速开始

需要 Node.js 24.12 或更新版本、pnpm 11.28.5 和 Chromium。导出视频时还需要支持 `libx264` 的 FFmpeg，有声导出还需 `aac` 编码器，可从 PATH 查找或通过 `ZIMOTION_FFMPEG` 指定。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm zimotion init idea.zim --template program
pnpm zimotion check idea.zim
pnpm zimotion produce idea.zim output/proofs --check-proofs
```

打开结果中的 `page` 查看四种输出。`--check-proofs` 会对每张交付 PNG 和每条视频的指定样帧分别[检查文字和画面](docs/design/14-PROGRAM-AUTHORING.md#核对每种尺寸的图片)。点击样帧旁的检查记录可以看原图、写批注。视频全片仍需另行审阅。

修改 `idea.zim/scenes/main.ts` 可换成任何绘制程序，`idea.zim/zimotion.json` 决定输入、时长和输出规格。HTML/CSS 作者可用 `--template page`。在工程里声明自己的画幅和入口即可扩展题材。

```sh
pnpm zimotion source idea.zim --file scenes/main.ts
pnpm zimotion snapshot idea.zim output/panel.png --variant wide
pnpm zimotion quality idea.zim output/check --variant portrait --frame 132 --verify-seek
pnpm zimotion produce idea.zim output/final --render --workers 2 --wait
```

想在 MP4 中保留更多金属刻线、暗部颗粒或微小字形，可以在上面的命令里加 `--crf 18`，并和默认版对照播放。文件通常更大。原始 PNG、封面和配音沿用相同设置。[选择成片画质](docs/design/14-PROGRAM-AUTHORING.md#选择成片画质)

默认 `produce` 只做静态图和视频样张，`--render` 会启动正式视频作业。CLI 加 `--wait` 后依次完成视频，预览页可直接播放已校验的成片。用多次 `--variant ID` 选一部分输出。将参数保存到 JSON，使用 `--data inputs.json` 生成另一版，原件保持不变。输入名、类型和自定义 ID 都从 `check` 返回的工程信息读取。[完整示例和参数](docs/design/14-PROGRAM-AUTHORING.md)

改一张封面后，可用视频作业的 `output.frameSequence.sha256` 比对整段正片的原帧。`longestHolds` 给出同一镜头内连续相同画面的起止帧，让作者[定位停留并复查动作](docs/design/26-REVIEW.md#从整段成片定位停留)。另行核对声音和帧率。

### 在本机边调参数边看画面

用 `pnpm zimotion inputs idea.zim` 查看可用参数、范围、画幅和源摘要。执行 `pnpm zimotion tune idea.zim`，将终端返回的临时地址在本机打开。改参数、切画幅、逐帧查看，满意后下载原始 PNG 和可复用的 JSON。前台进程按 Ctrl+C 关闭。新建工程可用 `--template program --controls` 或 `--template page --controls`，在清单中给任意题材添加文本、颜色、开关、选项、数字框和滑杆。[声明参数、限制和复现](docs/design/21-INPUT-CONTROLS.md)

### 先选稿再出片

用 `pnpm zimotion explore idea.zim choices.json output/selection --variant wide --variant portrait` 在同一份程序上比较 2–12 组参数。离线页面支持拖动分界、并排和原图查看，随时切换画幅和关键帧。选中方案后直接下载参数，使用页面中的命令复现当前帧或按原规格交付。比较时不启动整片编码。[准备 choices.json 和复现命令](docs/design/18-COMPARE-INPUTS.md)

### 从表格生成多份图片和视频

用 `pnpm zimotion batch-check idea.zim issues.csv --variant wide --variant square` 预检 CSV 或 JSON。确认总帧数、画幅和数据后用 `batch` 启动可恢复的本机任务。默认生成各规格 PNG，视频需要编码时在预检和提交时都加 `--render`。每条记录可取回完整参数，支持独立改稿和复现。[准备数据、锁定版本和取回文件](docs/design/22-BATCH.md)

### 视觉编程、素材与声轨

用[视觉编程接口](docs/design/16-VISUAL-TOOLS.md)自定义颜色、镜头、弹簧、粒子、缠绕路径、曲面、金属质感、反射板、投影和辉光。TS 和 HTML 共用同一套模块。几何函数、摄影机和光照可独立替换。运行 `node examples/program/surfaces.mjs output/check-geometry --render` 验证独立程序改稿、文档代码、不同画幅、静帧和成片一致性。

在普通曲面上[调整拉丝金属与清漆](docs/design/28-MATERIALS.md)。方向随表面旋转。近景出现交错斑点时试 `depthRange: "scene"`，细亮边缩小后断开时试 `supersample: 2`。通过 `sdk --module stage` 获取当前声明和参数范围。

通过 `asset` 把已获许可的图片、字体、JSON 或录音导入新工程，自动生成内容摘要。已声明的 v2 声轨支持跨镜头混音。逐帧读取 `audio.rms`、`audio.peak` 和 `audio.cues` 即可用实际声音驱动画面。用 `mix` 导出局部或完整的 WAV，`render` 和 `produce --render` 自动检查声画输出。无声旧项目继续只输出视频流。[完整步骤和无素材试音](docs/design/15-MEDIA.md)

### 从已有视频中挑选素材

用 `pnpm zimotion video-info my-shot.mp4 overview.png` 生成带源帧编号的总览图。用 `video-import` 指定起止帧、真实来源和许可，可以提取同期声。新工程内的索引可在海报中取一帧，或通过 `loadVideo` 和 `paintVideo` 按时间变速、倒放或循环。支持本地 MP4、MOV、WebM 的短镜头子集，每次至多 600 帧。需本机 FFmpeg，输入须可信且有使用权限。[选片、版本核对、两种场景代码和限制](docs/design/20-VIDEO.md)

### 字幕与动态文字

```sh
pnpm zimotion caption-import idea.zim spoken.vtt timed.zim --id narration --language zh-Hans
pnpm zimotion inspect timed.zim --frame 15
pnpm zimotion caption-export timed.zim dialog.srt --id narration
```

用 `caption-import` 导入本地 UTF-8 SRT 或 VTT。默认会在画面上叠加字幕。加 `--mode scene` 就可自己安排文字、逐词高亮或用字幕驱动形体。HTML 与 TypeScript 都能读取 `captions.cues`。字幕按全局帧跨镜头延续。用 `quality` 查看抽到的条目与词数，单独审核文字和时序。[输入文件和可执行代码](docs/design/19-CAPTIONS.md)

### 让助手直接写程序

不限制主题。用 `sdk` 查询当前版本的函数签名，用 `context` 离线准备工作范围和所需类型说明。WorkBuddy、其他 Agent 和开发者可从相同工程开始。[完整离线流程与内置模型](docs/design/17-ASSISTED-AUTHORING.md)

```sh
pnpm zimotion sdk --module canvas --module dynamics
pnpm zimotion context idea.zim --file scenes/main.ts --file zimotion.json --instruction "把输入数值变成有重量感的形体，竖屏重新构图"
```

需要内置模型时，CLI 的 `draft` 可将上述选定文件和创作说明发送到显式指定的 OpenAI 模型，可能产生费用。默认分开生成与执行。用 `diff` 生成离线源码报告，确认改稿可信后执行常规渲染。该流程适用于任何场景代码。原有 `plan` 保留结构化分镜入口。

本地编程助手可在独立副本中编辑。只具备 MCP 的客户端可以从 `source` 读取当前基准摘要和实际场景代码，通过 `revise` 提交改稿，静态检查后写入新目录。审阅新代码后再执行 `produce`、`quality` 和 `review`。CLI 对应操作为 `pnpm zimotion revise idea.zim changes.json revised.zim`。[改稿格式](packages/application/src/revision-v1.schema.json) · [运行边界](docs/adr/031-agent-source-revision.md)

需要先选画面风格时可用内置模板。以下调用输出两个方向的宽图、方图与选稿页，每个方向持有一份可独立修改的程序，支持继续制作横屏与竖屏视频。

```sh
pnpm zimotion create output/concepts --title "万物有声" --subtitle "夜间音乐会"
pnpm zimotion produce output/concepts/tide/project.zim output/selected --variant portrait --render --wait
```

### 混合场景兼容性检查

```sh
pnpm zimotion init my-film.zim
pnpm zimotion check my-film.zim --frame 23 --frame 24
pnpm zimotion preview my-film.zim output/review
pnpm zimotion render my-film.zim output/jobs --workers 2 --wait
```

默认工程含 48 帧，前 24 帧来自 TS，其余帧来自 HTML。打开预览结果中 `page` 指向的本地 HTML，点选切镜两侧的缩略图查看镜头和局部源帧。渲染成功的 JSON 中，`output.video` 指向已校验的 MP4。Linux 上可用 `pnpm exec playwright install --with-deps chromium` 安装浏览器系统依赖。已有本地 Chromium 时可用 `ZIMOTION_CHROMIUM` 指定可执行文件。

### 在自己的工作目录使用

从构建好的引擎目录取得 CLI 的绝对路径，之后所有工程和输出路径都相对于调用者的工作目录。以下 PowerShell 示例使用新建的工作目录。

```powershell
$zi = (Resolve-Path scripts/zimotion.mjs).Path
$workspace = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("zimotion-" + [guid]::NewGuid().ToString("N")))
Set-Location -LiteralPath $workspace.FullName
node $zi init film.zim --template mixed
node $zi inspect film.zim --frame 24
node $zi snapshot film.zim cut.png --frame 24
node $zi preview film.zim review --frame 23 --frame 24
node $zi export film.zim delivery.zim
node $zi render delivery.zim jobs --wait
```

`init` 也可选择 `typescript` 或 `html` 模板。编辑工程中的源文件后，重新运行 `check` 可检查模型、依赖和素材摘要，加 `--frame` 会实际采集指定帧。PNG 工程可用 `--target image`。预览默认展示每个镜头的首末帧，`--all` 生成所有帧并启用播放和逐帧浏览，耗时和磁盘用量随帧数增加。播放从选中帧开始，在末帧再次播放会回到开头。

`export` 保留作者源码、传递模块、声明素材和常规许可证文件，`--include notes.md` 可随工程交付指定文档。`render` 默认后台运行，用 `jobs status|wait|cancel|resume <作业目录>` 管理。生成公众号封面可用 `zimotion cover`，参数见下文。

命令成功向 stdout 输出 v1 JSON，错误向 stderr 输出带 `code`、`location`、`message` 和 `hint` 的诊断。退出码 0 为成功，1 为执行错误，2 为参数错误。Node 调用者可从构建目录的 `dist/packages/application/src/v1.js` 导入同一服务及对应的类型声明。[公共服务入口](packages/application/src/v1.ts) · [命令参数 Schema](packages/application/src/authoring-v1.schema.json) · [诊断 Schema](packages/application/src/diagnostic-v1.schema.json)

### 回归与基准

开发检查使用 `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:render`。固定环境比较帧时使用 Playwright 锁定的 Chromium 发行版。

| 命令 | 输出 |
|---|---|
| `pnpm demo typescript` | Canvas TypeScript 场景 |
| `pnpm demo html` | HTML/CSS 和 Canvas 场景 |
| `pnpm demo mixed` | 同一工程按时间轴拼接两种场景 |
| `pnpm demo mixed --frames-only` | 只输出 PNG |
| `pnpm demo mixed --resume` | 恢复已校验的帧检查点，并导出 MP4 |
| `pnpm bench:m0 1920x1080 2 --encode` | 双 Worker 采集基准，另计 PNG 写入和编码校验耗时 |

产物在 `output/<示例名>/`。示例会编译 TypeScript 源文件，并为混合场景加载仓库内共享的示例资源。渲染全程无需 AI Key。

渲染中断后，重跑相同的 `--resume` 命令即可复用完整帧。每次运行的产物写入独立的 `resumed-*` 目录。检查点用于同一台机器、同一浏览器和字体配置。更换系统字体或图形驱动后，可设一个新的 `ZIMOTION_CACHE_EPOCH` 值来切换检查点。

## 开发

### 在多台电脑上接续开发

每台电脑使用独立检出和功能分支。开工时先看 `git status -sb`，再用 `git fetch origin` 更新远端引用。从最新的 `origin/main` 创建分支，例如 `git switch -c feature/shot-review origin/main`。要在另一台电脑继续同一任务，先推送该分支，再在另一台电脑跟踪它。不同任务按包或文件分工，共享接口的变更先写 ADR。

新检出需要按快速开始安装和构建。提交前按 [AGENTS.md](AGENTS.md) 安装本机 WorkBuddy 同步钩子。切换到另一台电脑的提交后，可用 `node scripts/sync-workbuddy.mjs` 刷新快照，用 `node scripts/sync-workbuddy.mjs --check` 验证版本。合并前核对远端更新并运行受影响的测试。工程源码和素材可通过导出交接，正在执行的作业和帧缓存留在原机。

### 从分镜生成展览片头

使用 `build` 从创作简报、素材计划和分镜生成 v2 工程。以下示例全部在本地完成：

```sh
pnpm zimotion build examples/m2/afterlight-plan.json output/afterlight.zim
pnpm zimotion preview output/afterlight.zim output/afterlight-review --frame 47 --frame 132 --frame 250
pnpm zimotion snapshot output/afterlight.zim output/afterlight-cover.png --frame 250
pnpm zimotion render output/afterlight.zim output/afterlight-jobs --workers 2 --wait
```

有 OpenAI API 凭证时，可以用 `pnpm zimotion plan examples/m2/afterlight-request.json afterlight-plan.json --model MODEL_ID` 从创作请求取得同格式方案。`MODEL_ID` 使用账户中支持 Structured Outputs 的模型，凭证从 `OPENAI_API_KEY` 读取。外部 Agent 可以直接起草相同的 JSON。审看方案后，将它交给 `build`。可选择 aura、weave、orbit、bloom、tide 五种分镜起点，创作代码路径不受此列表限制。bloom 和 tide 支持 request.seed，非落款镜头允许同时留空标题与副题。[样片和局部改稿](examples/m2/README.md) · [分镜 Schema](packages/application/src/creative-v1.schema.json) · [契约](docs/adr/021-creative-planning.md)

### 只改第二镜的标题

`edit` 从创作方案生成新方案。镜头按当前分镜顺序从 shot-1 编号，可用 inspect 核对。标题和说明至少改一项，落版标题同时更新简报标题。用新目录构建并审看改稿，手工修改过的工程源码需要另行合并。

```sh
pnpm zimotion edit examples/m2/afterlight-plan.json output/revised.json --shot shot-2 --title "折叠的光"
pnpm zimotion build output/revised.json output/revised.zim
pnpm zimotion preview output/revised.zim output/revised-review --frame 47 --frame 132 --frame 250
```

返回的 changes 列出前后文案。本例影响第 90 至 179 帧，endFrame 为 180。[单镜改稿约定](docs/adr/023-shot-edit.md)

### 检查单个工程的画面

```sh
pnpm zimotion quality output/afterlight.zim output/quality --frame 132
```

每镜抽查首帧、中帧、末帧，可用多个 --frame 追加帧位，去重后最多 48 帧。打开 `sheet` 查看带全局帧号的总览图，橙色帧号提示同帧有警告。用 `--verify-seek` 对照新渲染器逆序取样。若出现 `seek_mismatch`，检查 `forward` 和 `reverse` 两张图片。打开 page 查看离线画面，report 指向 quality.json，列出各帧的 PNG 路径、像素指标和警告。warnings 中的 near_black、near_white、transparent、solid_color 分别提示近黑、近白、透明和纯色画面。repeated_sample 表示同镜头相邻两次抽样的像素完全一致，可用 previousFrame 定位上一次采样。结合分镜确认是否为有意的淡出或定格。抽样间隔内的运动仍需回看。[阈值与适用范围](docs/adr/025-quality.md)

HTML 和 TypeScript 场景中的 DOM 文字和 Canvas 2D 绘字还会检查裁剪（text_clipped）、四边 5% 安全区（text_unsafe）和小于画面短边 2.5% 的字号（text_small）。按 layer、frame 和 example 定位问题。text_scan_limit 表示该层测量不完整。example.source 区分 dom 和 canvas，textLayers 中的 canvasLines 记录该层测得的 Canvas 绘字次数。本帧直接调用 fillText 和 strokeText 时按画布缩放和绘图变换估算边界。离屏转绘、后续擦除和复杂蒙版需另行核实。[DOM 检查](docs/adr/026-text-quality.md) · [Canvas 检查](docs/adr/027-canvas-quality.md)

标题、图例或字幕的范围相交时，打开 `quality` 或 `produce --check-proofs` 返回的 `viewer`，点击“文字范围重叠”定位两处外框。`text_overlap` 提示需要复看，不会更改画面。修正后逐项核对实际输出，特别是共享程序的横图、方图和视频。[文字相交与批注](docs/design/26-REVIEW.md#找到可能互相遮挡的文字)

### 复查改稿影响的镜头

保留原版和改稿版工程，用同一 Chromium 采集每个镜头的首帧、中帧和末帧。可追加想仔细对照的帧，合计最多 48 个不同帧。

```sh
pnpm zimotion review output/afterlight.zim output/revised.zim output/reviews --shot shot-2 --frame 132
```

命令成功表示生成了报告。读取返回的 verdict 判断抽样结果。target_only 表示只有目标镜头出现差异，unexpected_changes 表示其他镜头也出现了差异，no_visible_change 表示样本一致。before 和 after 分别指向离线预览，report 指向含图片路径、帧号和 SHA-256 的 review.json。打开 `sheet` 同行查看原图、改图与差异。`sampling.gaps` 列出遗漏范围。在 `review` 或 `quality` 中，可用 `--start 23 --end 38` 代替 `--frame`，逐帧核对第 23 到 37 帧。[检查一段画面](docs/design/26-REVIEW.md) · [复查契约](docs/adr/024-shot-review.md)

用 `quality` 的 `--motion --audio` 复查闪烁、停留、混音峰值、削波和数字静音。`review --audio` 单独核对改稿的声音影响。声音检查默认遍历全片，指定时间窗时只检查该段。`verdict` 只指画面，声音看 `audio.verdict` 和 `audio.trackChange`。[定位声画问题](docs/design/26-REVIEW.md#检查运动和声音)

打开 `quality` 或 `review` 返回的 `viewer`，在本机逐帧对照、标点和导出批注。用 `context` 的 `--notes`、`--report` 读取同一版本的意见。单帧公众号封面也能定位到具体像素。[离线审片与 AI 交接](docs/design/27-REVIEW-DESK.md)

### 从本地 MCP 客户端创作

安装依赖并执行 `pnpm build` 后，可以在支持 stdio 的客户端中添加以下服务。将两个示例路径换成本机的脚本绝对路径和已创建的工作目录。工作目录只放准备交给 Agent 的可信工程、方案和作业。不要指向整个用户目录。

```json
{
  "mcpServers": {
    "zimotion": {
      "command": "node",
      "args": ["D:/work/zimotion/scripts/mcp.mjs", "D:/films/local"]
    }
  }
}
```

客户端会启动服务并通过标准输入输出通信。把 `examples/m2/afterlight-plan.json` 复制到工作目录后，可以按下表调用工具。相对路径从工作目录开始解析，也可直接使用服务返回的工作区内绝对路径。

| 工具 | 示例参数 | 结果 |
|---|---|---|
| `zimotion_sdk` | `{"modules":["canvas","stage"]}` | 从当前安装读取公开接口与类型依赖，传空对象列出模块 |
| `zimotion_context` | `{"project":"idea.zim","files":["scenes/main.ts"],"instruction":"为竖屏重新构图"}` | 只准备所选源码、SDK 说明和本地基线，不调用付费模型 |
| `zimotion_diff` | `{"project":"idea.zim","revision":"revised.zim","output":"changes.html"}` | 静态比较源码、资源摘要和随附许可，不执行场景 |
| `zimotion_source` | `{"project":"idea.zim","file":"scenes/main.ts"}` | 读取基准 SHA、工程、活动源文件和指定模块文本 |
| `zimotion_asset` | `{"project":"idea.zim","input":"photo.png","destination":"media.zim","id":"photo","source":"自摄","license":"本项目可用"}` | 录入实际来源和许可，返回新工程与项目内路径 |
| `zimotion_mix` | `{"project":"scored.zim","output":"clip.wav","start":0,"end":60}` | 按全局帧取声轨选段，4 MiB 内附 WAV |
| `zimotion_revise` | `{"project":"idea.zim","changes":"changes.json","destination":"revised.zim"}` | 也可传变更集对象，验证后写入新工程 |
| `zimotion_caption_import` | `{"project":"idea.zim","input":"spoken.vtt","destination":"timed.zim","id":"voice","mode":"scene"}` | 生成带字幕轨的新工程，选 overlay 可在最终画面叠加文字 |
| `zimotion_caption_export` | `{"project":"timed.zim","output":"timed.vtt","id":"voice"}` | 输出单轨 VTT 或 SRT。SRT 不保留逐词时间 |
| `zimotion_explore` | `{"project":"idea.zim","output":"selection","choices":"choices.json","variants":["wide","portrait"],"frames":[16,61]}` | 同一程序对照多组参数，交接选定的 data 和 baseSha256 |
| `zimotion_produce` | `{"project":"idea.zim","output":"proofs","variants":["wide","portrait"],"data":{"title":"新标题"},"checkProofs":true}` | 从同一程序批量出图并查看逐项检查记录，传 render 为 true 可启动视频作业 |
| `zimotion_handoff` | `{"project":"idea.zim","report":"proofs/production-xxxxxx/production.json","destination":"viewer","data":{"title":"新标题"}}` | 使用实际回执路径和相同输入，核对所有选中产物并生成可复制目录。视频需先完成正式编码 |
| `zimotion_verify_handoff` | `{"directory":"viewer"}` | 核对文件集合、大小和摘要，可传 `reportSha256` 比较另存的交付清单摘要 |
| `zimotion_create` | `{"directory":"concepts","title":"万物有声"}` | 可选模板提案与横方对照图 |
| `zimotion_init` | `{"directory":"idea.zim","template":"program"}` | 可重写的 TS 起点，HTML 使用 page |
| `zimotion_build` | `{"plan":"afterlight-plan.json","destination":"film.zim"}` | 从方案文件或内嵌方案对象生成可编辑工程 |
| `zimotion_edit` | `{"plan":"afterlight-plan.json","output":"revised.json","shot":"shot-2","title":"折叠的光"}` | 生成新方案，确认差异后再 build |
| `zimotion_check` | `{"project":"film.zim","frames":[89,90]}` | 检查工程并采样切镜两侧 |
| `zimotion_inspect` | `{"project":"film.zim","frame":90}` | 镜头、图层与源帧 |
| `zimotion_preview` | `{"project":"film.zim","output":"review","frames":[47,132,250]}` | 离线预览页及 PNG |
| `zimotion_quality` | `{"project":"film.zim","output":"quality","frames":[132]}` | 采样空白、纯色和重复画面，返回报告和预览 |
| `zimotion_review` | `{"project":"film.zim","revision":"revised.zim","output":"reviews","shot":"shot-2","frames":[132]}` | 比较原版和改稿工程的抽样帧 |
| `zimotion_snapshot` | `{"project":"film.zim","output":"cut.png","frame":132}` | PNG 路径，小于等于 4 MiB 时附图 |
| `zimotion_cover` | `{"title":"万物有声","format":"square","style":"ink","output":"cover.png"}` | 公众号封面，沿用 PNG 附图规则 |
| `zimotion_export` | `{"project":"film.zim","destination":"delivery.zim"}` | 独立可编辑副本 |
| `zimotion_render` | `{"project":"delivery.zim","output":"jobs","workers":2}` | 后台作业，保存返回的 `directory` |
| `zimotion_jobs` | `{"action":"status","directory":"上一步返回的目录"}` | 进度和终态，也可用 `cancel` 或 `resume` |

所有工具都能在无 AI Key 环境运行。渲染视频时，让客户端能找到 FFmpeg，或为该服务设置 `ZIMOTION_FFMPEG`。检查、预览单次最多显式指定 24 帧。全帧预览和等待终态可使用 CLI。重连后按原目录继续查询，只有 `phase` 为 `succeeded` 才读取交付路径。工具会向客户端返回本地路径、诊断及指定的画面，请核对客户端的数据处理设置。[工作区和调用边界](docs/adr/022-local-mcp.md)

### 静态图片与公众号封面

安装依赖和 Chromium 后先执行 `pnpm build`。以下命令直接导出成图，无需 FFmpeg 和 AI Key。请给每次导出指定新文件名。中文封面使用本机中文字体，Linux 可安装 Noto CJK。

```sh
pnpm cover output/editorial.png --title "城市的另一面" --subtitle "从三座街区，看见日常设计" --style editorial --effect grain
pnpm cover output/blueprint.png --title "时间的结构" --style blueprint --effect glow
pnpm cover output/ink.png --title "山水之间" --style ink --format square --effect halftone
```

| 选项 | 可选值与输出 |
|---|---|
| `--style` | `editorial` 折纸海报、`blueprint` 工程线框、`ink` 水墨山色、`bloom` 三维花冠、`tide` 金线海潮 |
| `--effect` | `none` 原色、`grain` 颗粒、`halftone` 印刷网点、`glow` 柔光 |
| `--format` | `wide` 横版 1880×800；`square` 方版 1080×1080，单独安排标题与插图 |
| `--seed` | 指定相同字符串，在固定字体和浏览器环境中复现随机纹理 |

### 渲染自己的工程

从 Mixed 导出可搬移的 TS 与 HTML 源码后，可以改名、编辑、复制到仓库外，并直接导出指定帧或成片：

```sh
pnpm export:demo mixed my-project.zim
pnpm image my-project.zim output/cut.png --frame 24
pnpm render:project my-project.zim output/my-render --resume
```

工程从 `zimotion.json` 打开。v1 支持顺切场景，v2 进一步支持镜头、图层与嵌套场景。清单引用 `.js` 或 `.mjs` 时，同目录的 `.ts` 或 `.mts` 源文件优先，加载器会检查类型并在内存编译。额外素材在 `assets/manifest.json` 中声明 ID、相对路径、MIME、SHA-256、来源与许可。每次视频渲染在输出目录下创建独立的 `render-*` 目录。[目录工程契约](docs/adr/015-project-directory-loader.md) · [素材清单 Schema](packages/core/src/assets-v1.schema.json)

### 后台渲染、取消和恢复

在已经构建的仓库内运行以下 PowerShell 命令。启动命令返回作业目录后即可关闭终端。第二条命令可在另一个终端用同一目录查询。

```powershell
$job = node scripts/job.mjs start examples/m1/echo.zim output/jobs --workers 2 | ConvertFrom-Json
node scripts/job.mjs status $job.directory
node scripts/job.mjs cancel $job.directory
# 状态变为 cancelled 后，恢复同一个作业
node scripts/job.mjs resume $job.directory
```

`pnpm job` 提供相同子命令。默认使用 1 个 Worker，也可指定 2 个；`--frames-only` 导出 PNG 序列。每次启动都会保存当时的工程快照。原文件修改后，恢复旧作业仍渲染旧版本，重新提交则渲染新版本。

状态 JSON 的 `completed / totalFrames` 是当前轮次的进度，`restored` 是已复用的帧数。取消请求发出后，当前帧可能仍会完成。等到 `cancelled`、`interrupted` 或 `failed` 即可恢复；编码器故障时可先修正 `ZIMOTION_FFMPEG`。成功后从 `output.frames` 或 `output.video` 读取产物。检查点依赖同机环境，本版作业使用本地磁盘。[作业状态与恢复契约](docs/adr/019-render-jobs.md) · [状态 JSON Schema](packages/application/src/job-v1.schema.json)

### 用镜头和图层编排动态文字

《字有回声》是可移到任意目录的 20 秒工程。五个镜头复用一组 TS Canvas 印纹与 HTML/SVG 文字。工程附带文案所需的中文可变字体，可离线生成成片。将工程副本中的宽高对调即可得到竖屏版。

```sh
pnpm inspect:frame examples/m1/echo.zim 210
pnpm image examples/m1/echo.zim output/echo-210.png --frame 210
pnpm render:project examples/m1/echo.zim output/echo --resume
```

第 210 帧属于 `weight` 镜头。该镜头的两个叶图层为 `weight/paper` 和 `weight/type/copy`。图层按清单顺序从底到顶绘制，局部帧由父帧减去图层起点，再加源入点得到。[v2 契约](docs/adr/017-layered-project.md) · [工程与五镜分镜](examples/m1/echo.zim/README.md)

### 从实测数据生成信息图

《两路采帧，能快多少？》用 12 次 Windows 基准测量生成一部 45 秒短片。编辑工程内的 JSON 可修改标题、数据、单位和来源。第 560 帧是完整柱图，可单独导出作配图。

```sh
pnpm zimotion snapshot examples/m1/frame-study.zim output/study-chart.png --frame 560
pnpm zimotion render examples/m1/frame-study.zim output/study-jobs --workers 2 --wait
```

工程含六个分镜、横竖两种排版和授权中文字体。[分镜与改数示例](examples/m1/frame-study.zim/README.md) · [逐次测量](docs/benchmarks/m0-windows.csv)

### 科技宣传片

《每一帧，都可定位》以 30 秒展示粒子字标、线框球体、芯片分层、指标卡、扫光和品牌页。可直接导出第 380 帧的芯片画面，也可重新编排完整影片。

```sh
pnpm zimotion snapshot examples/m1/signal.zim output/signal-chip.png --frame 380
pnpm zimotion render examples/m1/signal.zim output/signal-jobs --workers 2 --wait
```

[六镜分镜和改稿示例](examples/m1/signal.zim/README.md)

### 原创动态漫画

《末班灯》是 30 秒动态漫画工程，使用同一角色绘图、TypeScript 景别变化和独立 HTML 对白。第 370 帧可作静态漫画配图，第 529 帧可查看冲击画面。

```sh
pnpm zimotion snapshot examples/m1/last-light.zim output/last-light-dialogue.png --frame 370
pnpm zimotion render examples/m1/last-light.zim output/last-light-jobs --workers 2 --wait
```

[六镜分镜、素材授权和改对白](examples/m1/last-light.zim/README.md)

### 历史地图纪录片

《静海着陆点》由 NASA 照片、LRO 底图和科学报告地图组成六镜，可编辑坐标和中文字幕。选择第 105 帧导出片头画面，选择第 862 帧导出步行地图和任务时间线。

```sh
pnpm zimotion snapshot examples/m1/tranquility.zim output/tranquility-map.png --frame 862
pnpm zimotion render examples/m1/tranquility.zim output/tranquility-jobs --workers 2 --wait
```

[分镜与资料授权](examples/m1/tranquility.zim/README.md) · [专业视觉路线](docs/design/04-VISUAL-SYSTEM.md#11-成片目标与第一支视觉标杆)

### 专业视觉样片《折光》

24 秒原创品牌片。WebGL 2 在同一场景中计算倒角反射、玻璃折射、金属带缠绕和触地粒子。将清单宽高对调可重排为竖版，第 684 帧可按横版 1880×800 或方版 1080×1080 输出封面。

```sh
pnpm zimotion preview examples/m3/refraction.zim output/refraction-review --frame 67 --frame 200 --frame 375 --frame 492 --frame 684
pnpm zimotion render examples/m3/refraction.zim output/refraction-jobs --workers 2 --wait
```

[分镜、设计案例和出图方法](examples/m3/refraction.zim/README.md)

### 跨场景复用动画

HTML 模块与 TypeScript 场景均可从 `/@zimotion/v1/motion.js` 导入 `compileMotion`。例如，同一条轨道让五个字分别在第 0、4、8、12、16 帧开始显现。

```js
import { compileMotion } from "/@zimotion/v1/motion.js";
import score from "../assets/motion.json" with { type: "json" };

const motion = compileMotion(score);
// 读取第三个字在局部第 12 帧的显现程度。
const reveal = motion.sample("letter", 12, 2);
```

轨道可以同时运行，片段支持串行、停顿、有限重复和倒放。编辑 JSON 后要同步更新素材清单内的 SHA-256。工程附带的 `accent` 轨道同时控制字体重量与印纹线宽。[可编辑参数](examples/m1/echo.zim/assets/motion.json) · [时间边界及 Schema](docs/adr/018-animation-composition.md)

### 包与文档

- `packages/core` 提供 Project v1/v2、FrameClock、Timeline、动画组合和 TypeScript 场景接口。
- `packages/browser` 提供 HTML Frame Bridge、Chromium 帧采集和 FFmpeg 编码验证。
- `packages/application` 负责目录工程快照、TS 编译、静态图片、封面和成片输出。
- `scripts/mcp.mjs` 使用本地 stdio 连接外部 Agent 和应用服务。
- `examples/m0` 包含三个可运行的技术验证工程。
- [产品与架构规划](docs/PROJECT-PLAN.md) 说明目标用户、工程模型、渲染架构和五类作品的验收方式。
- [交付计划](docs/DELIVERY-PLAN.md) 列出 M1 工作包及直至 1.0 的退出条件。
- [M0 当前状态](docs/M0.md) 记录实测结果、环境和已知限制。
- [设计与工程索引](docs/design/00-README.md) 保存 PRD、技术设计、视觉规范和原任务编号。
- [AGENTS.md](AGENTS.md) 记录工程与协作规范。

接受贡献前请按 [交付计划](docs/DELIVERY-PLAN.md) 确认范围和原任务编号，并运行受影响的测试。项目采用 [MIT 许可证](LICENSE)。
