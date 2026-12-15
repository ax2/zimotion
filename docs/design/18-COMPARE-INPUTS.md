# 一次比较多组参数，选好后直接出片

适用于已审阅的 TypeScript 和 HTML 工程。每个工程自己定义可调的内容，例如镜头焦距、标题、型号、灯光强度、动画节奏或数据值。选稿时锁定源码、画幅和时间，只改变这些值。选稿页无需在线服务或模型密钥。

## 从一个可以执行的需求开始

假设同一篇推文需要横版首图和方形小图。保留正文和版式，先考察颜色对层次的影响。已有工程时，先用 `check` 读出 `inputs` 和 `outputs`，把下面的键名、值类型和画幅换成工程的实际定义。需要改构图或形体时，先[修改绘制程序](14-PROGRAM-AUTHORING.md)，将所需变量公开到工程。

```sh
pnpm zimotion init idea.zim --template program
pnpm zimotion check idea.zim
```

将下面的内容保存到工程目录外的 `choices.json`。首组用工程默认值，其他组只写变化的项。组名可以是中文，需唯一。

```json
{
  "schemaVersion": 1,
  "choices": [
    { "label": "原色", "inputs": {} },
    { "label": "青绿", "inputs": { "accent": "#4cebc9" } },
    { "label": "珊瑚", "inputs": { "accent": "#ff6053" } }
  ]
}
```

```sh
pnpm zimotion explore idea.zim choices.json output/selection --variant wide --variant square
```

打开返回的 `page`。用第一组和任意一组比较，或从下拉框任选 A 与 B。拖动分界线，键盘左右键微调，双击重置。用“并排”看缩略层级，用“单张 B”和“原图 B”查字形、透明边缘与微小高光。切换画幅时保留两组选项。候选图编号与 `overview.png`、`explore.json` 中的 `number` 一致。每组都有一份已补齐默认值的 JSON，可以直接下载。

比较运动时，用相同程序的 `energy`、相机或动力学输入控制节奏，先截取不同的关键时刻。这里选的是项目全局帧，第一帧为 0。

```sh
pnpm zimotion explore idea.zim choices.json output/timing --variant portrait --frame 16 --frame 61 --frame 132
```

不传 `--frame` 时使用各个规格自己的样张帧。多次指定帧时去重、升序排列。每次 2–12 组，总计最多 24 张，超出时拆成多轮。没有传 `--variant` 时会选择工程内全部输出。

## 复现选中帧并交付

页面底部会生成当前 B 的两条命令。第一条复现指定帧，第二条按输出规格生成图片或视频。文件路径以命令所在目录为准。选稿不会写回工程或启动视频编码。下面的 PowerShell 例子使用第二套参数，生成两种图片和一段竖屏成片。

```powershell
$selection = node scripts/zimotion.mjs explore idea.zim choices.json output/take --variant wide --variant square --variant portrait | ConvertFrom-Json
$data = $selection.choices[1].data
$sha = $selection.baseSha256
node scripts/zimotion.mjs snapshot idea.zim selected.png --data $data --base-sha256 $sha --frame 132 --variant portrait
node scripts/zimotion.mjs produce idea.zim output/delivery --data $data --base-sha256 $sha --variant wide --variant square --variant portrait --render --wait
```

如果场景、工程或声明的素材已变化，核对源码并重新选稿。摘要对应工程源文件，不能锁住运行环境、渲染器版本或外部参数文件。归档时一起保存参数、工程、引擎版本和报告。选稿页面只读取同目录的数据和图片，转移时复制整份选稿目录。机读报告中含原机器的路径，外发前请检查路径、素材和参数是否可以共享。

## Agent、程序集成和判断边界

- MCP 的 `zimotion_explore` 接收 `project`、`output`、`choices`，可传 `variants`、`frames`、`baseSha256`。参数组可用工作区文件名或直接传上面的对象。总览不超过 4 MiB 时作为内联图像返回。将选中的 `choices[i].data` 和 `baseSha256` 交给 `zimotion_snapshot` 或 `zimotion_produce`。MCP 的整片任务在后台运行。
- Application v1 可用 `exploreProject(directory, choices, output, options)`，选定后调用 `snapshotProject` 或 `produceProject`。选稿复用正式帧求值和屏障。报告记录浏览器版本、PNG 摘要和各规格的尺寸、帧号及输入。
- `changedPixels`、`maxChannelDelta` 是相对于第一组同画幅同帧解码 RGBA 的差异。切换为两个非基准选项后，界面只比较文件摘要。抽样一致未必表示全片一致。改动比例也不能用作美感评分。用 [quality](14-PROGRAM-AUTHORING.md) 检查文字和逆序重现，另按[审稿卡](13-ART-DIRECTION.md)评价表现力，最终看片、听音并检查实际输出。

[参数文件约束](../../packages/application/src/choices-v1.schema.json) · [技术决定](../adr/039-compare-inputs.md) · [按本页 JSON 运行验收](../../examples/program/compare.mjs)
