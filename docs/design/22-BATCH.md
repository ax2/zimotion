# 一份程序，按表交付多种规格

适用于有命名输出的 v2 工程。标题、材质、企业数据、文稿语言或镜头参数来自程序自己的 `inputs`。操作者选择记录和画幅。未声明的参数不会生效，场景代码只获得当前记录合并默认值后的输入。可以完全离线执行。

[调一个参数](21-INPUT-CONTROLS.md) · [同帧比较方案](18-COMPARE-INPUTS.md) · [出一组规格](14-PROGRAM-AUTHORING.md) · [输入表约定](../adr/046-batch-records.md) · [作业与恢复](../adr/047-batch-jobs.md)

## 先确定输入和代价

已在仓库安装依赖并构建时，下面用 PowerShell 调用 CLI 取得 JSON。使用已有工程时跳过 init 命令。准备批量交付时建议复制数据表中的一行先出样，确认换行、裁切、动作和声音，再运行全表。

```powershell
$zi = (Resolve-Path scripts/zimotion.mjs).Path
node $zi init idea.zim --template page --controls
node $zi inputs idea.zim
```

按返回的 `defaults`、`controls` 和 `outputs` 编表。下表只使用起步工程公开的四个字段。将内容保存为 UTF-8 的 `issues.csv`。

```csv
@id,title,subtitle,accent,energy
issue-1,看海的人,十二月 · 海洋观察,#5dfed0,-0.55
issue-2,纸上的星系,"特刊, 手工装帧",#ffaa3f,1.4
issue-3,雾中来信,"",,
```

用 `@id` 给交付项取名，不写时自动编号为 `row-0001` 等。字母小写，首位为字母或数字，后续可带数字、连字符和下划线，最长 48 位，不能重名或用系统保留设备名。业务字段 `id` 与 `@id` 独立。标题行区分大小写。双引号包住逗号或换行，两个双引号表示一个双引号。空单元格使用默认值，`""` 明确指定空文本。保留空格，数字按 JSON 十进制文法书写，开关用 `true` 或 `false`。不执行公式，不下载链接。

也可保存为 `issues.json`。字段类型与工程一致，省略值回到默认。表格上限 4 MiB、1–1000 行数据，记录数乘规格数不超过 4096。

```json
{
  "schemaVersion": 1,
  "rows": [
    {"id": "issue-1", "inputs": {"title": "看海的人", "subtitle": "十二月 · 海洋观察", "accent": "#5dfed0", "energy": -0.55}},
    {"id": "issue-2", "inputs": {"title": "纸上的星系", "subtitle": "特刊, 手工装帧", "accent": "#ffaa3f", "energy": 1.4}},
    {"id": "issue-3", "inputs": {"title": "雾中来信", "subtitle": ""}}
  ]
}
```

```powershell
$selection = @('--variant', 'wide', '--variant', 'square')
$plan = node $zi batch-check idea.zim issues.csv @selection | ConvertFrom-Json
if ($LASTEXITCODE -or !$plan.valid) {
  $plan.issues
  throw 'Check the input records'
}
$plan | Select-Object rows,total,images,videos,frames,outputs
```

预检不启动场景，三条记录、两个图片规格共六张 PNG、六帧。省略 `--variant` 使用全部命名输出。视频默认只生成选定帧 PNG。需要 MP4 时把 `--render` 加入 `$selection`，重新预检。若改选横图与 180 帧竖片，三条数据合计六张 PNG、三部 MP4、543 帧。每部片的 PNG 直接取编码前的那一帧。以上计数不含重试。预留输出、临时帧、工程快照和重试所需磁盘空间。

如果选中了视频，且本次要输出 MP4，可在预检和提交的参数中同时加入 `--render --crf 18`。检查 `crf`、`videos`、`frames` 和输出规格。未指定画质时保留原有编码默认值。带参数的批次将它写进快照，恢复时自动核对。原工程与数据表的摘要仍只对应各自的内容。见[选择成片画质](14-PROGRAM-AUTHORING.md#选择成片画质)。

## 锁定审阅版本并启动

```powershell
$pins = @('--base-sha256', $plan.baseSha256, '--records-sha256', $plan.recordsSha256)
$job = node $zi batch idea.zim issues.csv delivery @selection @pins --workers 2 | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Could not submit the batch' }
$job.directory
node $zi jobs status $job.directory
$result = node $zi jobs wait $job.directory | ConvertFrom-Json
if ($LASTEXITCODE) { node $zi jobs status $job.directory }
$result.page
$result.report
```

输出目录要在工程之外。双方摘要分别确认程序及依赖、原表字节。即使只换行也需重新预检。画幅和是否编码需沿用已审核选项。命令创建唯一目录并返回，关闭客户端后本机后台可继续。CLI 加 `--wait` 在当前命令等待完成。进度按记录与规格的组合计数，正在编码的进度见 `current.frames`。逐项执行，每片可使用 1 或 2 个 Worker。

`page` 指向离线索引。点记录名取得全量输入，点缩略图看原图，编码通过才有 MP4。`report` 指向 JSON，路径以该报告所在目录为基准。保留整个 `attempt-N` 目录以便离线查看。发送前检查参数和内容是否适合分享。作业根目录中的源码快照可能包含内部资料。

```powershell
$report = Get-Content -LiteralPath $result.report -Raw -Encoding utf8 | ConvertFrom-Json
$item = $report.items[1]
$data = Join-Path (Split-Path -Parent $result.report) $item.data
node $zi snapshot idea.zim replay.png --data $data --variant $item.variant --frame $item.frame --base-sha256 $report.baseSha256
(Get-FileHash replay.png).Hash -eq $item.image.sha256
```

## 错误、取消和续算

| 情况 | 处理 |
|---|---|
| 表头、格式或语法错误 | 先修正文件。可定位到数据记录时，`issues` 列出前 50 个错误，`issueCount` 返回总数，首条数据为 1。预检返回 `valid=false` 时 CLI 退出码为 1，提交不创建作业。 |
| `SOURCE_STALE` 或 `RECORDS_STALE` | 源码、资源或数据已变。重新审阅和预检，使用新的两个摘要。 |
| 暂停当前批次 | 执行 `node $zi jobs cancel $job.directory`，用 `jobs status` 确认停止。不要在写入时移动目录。 |
| 某项运行失败 | 独立项继续。查看 `jobs status` 返回的报告中对应 `items[].error`。排除环境或磁盘问题后，执行 `node $zi jobs resume $job.directory`，再用 `jobs wait`。 |
| 进程中断、文件损坏 | 旧尝试保留，恢复核验快照、渲染环境和文件摘要。`restored` 记录安全复用的交付项，`restoredFrames` 记录取回的帧。成功封存视频后释放对应临时帧。若报告含 `cleanupWarning` 可检查剩余文件。 |
| 改数据或程序 | 恢复只读已冻结的快照。修改需要再次预检并创建新批次，已成功的批次不支持原地重跑。 |

## AI、SDK 与边界

Agent 先用 `zimotion_inputs`，再用 `zimotion_batch_check` 传工程、工作区内的相对路径或内联 v1 表、`variants` 和 `render`，检查 `valid` 和工作量。将同样参数及 `baseSha256`、`recordsSha256`、`output` 传给 `zimotion_batch`。用 `zimotion_jobs` 查询、取消或恢复。内联 JSON 按序列化字节计算，保持字段顺序一致。MCP 不阻塞等待长任务。Application Service 的 v1 入口导出 `checkBatch`、`startBatch`、`batchStatus`、`cancelBatch`、`resumeBatch`、`waitForBatch`。

此版本只执行可信的本机工程。没有在线表格同步、分布式调度和行内资产导入。技术上交付成功仍需复核长短文本、陌生字形、画面焦点、首尾帧、声音和事实。[表与约束测试](../../tests/batch.test.mjs) · [恢复与真实媒体测试](../../tests/batch-render.test.mjs)
