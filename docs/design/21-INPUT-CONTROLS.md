# 在不改源码的情况下调节画面

创作者可以让 AI 先编写一份 TypeScript 或 HTML/CSS 程序，在工程里公开希望反复调节的值。编辑者能改文案、光线、运动、材质或数据，逐帧检查不同构图，再把选定参数交还给作者或流水线。工程作者决定参数对画面的含义。

## 从空目录开始

按 [README](../../README.md) 安装并构建。以下步骤不需要模型凭证。先检查源码是否可信。

```sh
pnpm zimotion init article.zim --template program --controls
pnpm zimotion inputs article.zim
pnpm zimotion tune article.zim --variant wide
```

HTML/CSS 用 `--template page --controls`。不传 `--controls` 保留原有工程结构，仍可按输入的原始类型编辑。已有工程直接从第二步开始。

1. 将最后一个命令打印的 `url` 在本机打开。终端保持运行。程序不会自动启动浏览器。地址是访问当前会话的临时凭据，勿公开、录入仓库或转发给其他机器。
2. 在右侧改参数。先看小尺寸下主体与文字是否清楚，再切换不同输出，检查构图是否仍然成立。点展开图标查看大图，按 Escape 收起。点击重置会恢复工程默认值，保持当前帧与画幅。
3. 切换输出时跳到该规格的代表帧。用前后帧按钮、时间尺或数字框定位，首帧为 0。所有画面由正式渲染器生成，等待状态和失败状态都不能下载。改好输入即可再渲染。场景报错时可重试或先修正源码再重新启动。
4. 选择“保存 PNG”取得当前原始帧，选择“导出参数”取得普通 JSON。下载文件名含源摘要前 12 位，图片名还包含规格与当前帧。保存完整 `baseSha256`、规格和帧号，确认能够复现。按 Ctrl+C 结束，默认连续 15 分钟没有请求后自动关闭。
5. 将参数文件保存为 `chosen.json`。下例重放名为 wide 的第 132 帧，并按同一输入交付两个静帧规格和一个有声或无声视频。用本次会话的完整摘要替换 `SHA256`。

```sh
pnpm zimotion inputs article.zim --data chosen.json --base-sha256 SHA256
pnpm zimotion snapshot article.zim chosen.png --variant wide --frame 132 --data chosen.json --base-sha256 SHA256
pnpm zimotion produce article.zim output/approved --variant wide --variant square --variant portrait --data chosen.json --base-sha256 SHA256 --render --workers 2 --wait
```

`produce` 使用各输出声明的代表帧，视频从第 0 帧开始。若要把当前调节的帧用作封面，使用带实际帧号的 `snapshot`。用 [explore](18-COMPARE-INPUTS.md) 同帧对照多套参数。参数 JSON 只含完整输入值，便于不同工具接手。源摘要保护工程文件，跨机器复现还要锁定运行时、字体和环境。

## 公开自己的参数

在 v2 的 `zimotion.json` 添加或替换下面两个字段。用 [source 与 revise](14-PROGRAM-AUTHORING.md) 保留旧工程。也要在场景中读取新输入。下面的字段只说明声明方法，不能直接用来替换仍依赖旧字段的场景。

```json
{
  "inputs": {
    "headline": "潮汐",
    "ink": "#F4CF89",
    "exposure": 0.3,
    "details": true,
    "steps": 12,
    "view": "front"
  },
  "controls": {
    "headline": { "type": "text", "label": "标题", "minLength": 1, "maxLength": 24 },
    "ink": { "type": "color", "label": "强调色" },
    "exposure": { "type": "range", "group": "光影", "label": "曝光", "min": -2, "max": 2, "step": 0.05, "hint": "单位为 EV，0 对应原亮度。" },
    "details": { "type": "toggle", "group": "光影", "label": "细节层" },
    "steps": { "type": "number", "label": "分段", "min": 3, "max": 120, "step": 1 },
    "view": { "type": "select", "label": "视角", "options": [
      { "label": "正面", "value": "front" },
      { "label": "侧面", "value": "side" }
    ] }
  }
}
```

每一个输入要有可验证的影响。比如计算光照时用 `2 ** Number(inputs?.exposure)` 乘线性亮度，文字用 `String(inputs?.headline)`，细节层由 `inputs?.details === true` 控制。输入改变后必须能直接定位任意帧。控制元数据不注入场景。

| 控件 | 约束 |
|---|---|
| 通用 | 仅引用已有输入名。可选 `group` 与 `label` 长度为 1–64，`hint` 为 1–256。使用纯文本。最多 64 个输入。 |
| text | 可选 `minLength`、`maxLength`，按 Unicode 码点计算，默认 0–4096。仍需检查真实字形是否有足够版面。 |
| color、toggle | 前者只接收 6 位十六进制的 #RRGGBB，后者只接收布尔值。 |
| number、range | 有限数。滑杆必须声明两端，数字框可分别给出上下限。步长为正数，基点是最小值，未指定最小值时用 0。滑杆终点也必须可达。 |
| select | 2–64 个带名称的选项，值为不重复的字符串或有限数字，与默认值类型相同。数字选项保持数字。 |

未定义控件的输入沿用字符串、数值或布尔值的约束，界面根据类型推断编辑方式。预设值、局部覆盖、渲染作业和选稿都会校验最终值。控件缺失的旧 v2 工程可继续使用。没有输入时仍能选帧和查看原画幅。

## 给 Agent 与应用开发者

- CLI `inputs` 和 MCP `zimotion_inputs` 返回版本、工程名、`baseSha256`、宽高、帧率、时长、默认输入 `defaults`、合并后的 `inputs`、`controls`、`outputs`。只编译和校验，未执行场景。MCP 的 `data` 可用工作区内的 JSON 路径或内联对象。`zimotion_init` 可设置 `controls: true`。
- Node v1 通过 `inspectInputs(directory, { inputs, baseSha256 })` 读取相同描述。可选项按需传入。`startTuningSession(directory, { variant, frame, inputs, baseSha256, signal, idleMs })` 提供 `url`、`baseSha256`、`closed` 和幂等 `close()`。调用者在 finally 中等待关闭。完整签名见 [v1](../../packages/application/src/v1.ts)。
- 前台 `tune` 只由 CLI 或本地 SDK 显式启动。服务仅在 IPv4 回环地址的随机端口运行。没有 MCP 启动服务、任意路径读取、写回工程、云端上传或模型调用。一次仅接受一个最多 2 MiB 的同源 JSON 帧请求。窗口快速编辑时自动合并，另一个窗口竞争时可重试。工程在启动时固定，修改源文件需重新打开。
- 仍须先审核代码与素材。出现 `SOURCE_STALE` 时重新审阅工程，出现 `PROGRAM_INPUT` 时重新读取声明。不要把未完成的预览、样帧、输入验证或一张图片等同于完整视频验收。

[控件决策](../adr/044-program-controls.md) · [会话隔离](../adr/045-local-tuning.md) · [工程 Schema](../../packages/core/src/project-v2.schema.json) · [单帧请求](../../packages/application/src/tuning-frame-v1.schema.json) · [输入测试](../../tests/controls.test.mjs) · [受控渲染测试](../../tests/tune-render.test.mjs)
