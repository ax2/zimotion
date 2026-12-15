# 在已有镜头之间加转场

把效果挂在**后一个镜头**上，保留整条时间线的长度、镜头入点、字幕和声音。支持 HTML、TypeScript 和嵌套组。没有多镜头的程序可以用[单个场景内的图层和动画](24-COMPOSITING.md)。

## 从一个切点起步

先构建软件。在已有项目中从第二行开始，`source` 给出镜头 ID 和 `baseSha256`。下面使用内置的两镜头计时测试工程，便于对照时钟。每次修改写入新的目录。

```sh
pnpm zimotion init cut.zim --template mixed
pnpm zimotion source cut.zim
pnpm zimotion transition cut.zim soft.zim --shot rings --kind wipe --frames 13 --angle=-0.31 --feather 0.16
pnpm zimotion inspect soft.zim --frame 30
pnpm zimotion review cut.zim soft.zim audit --shot rings --frame 30
pnpm zimotion transition soft.zim circle.zim --shot rings --kind iris --frames 19
pnpm zimotion transition circle.zim restored.zim --shot rings --kind cut
```

- `rings` 从第 24 帧开始，13 帧含首尾。第 24 帧仍见上一段，第 30 帧进度为 0.5，第 36 帧回到原镜头。源画面没有多余帧，默认策略使上一段停在其末帧 23。第 30 帧两个来源的局部帧分别为 23 和 6。
- `changedRange` 以左闭右开区间给出可能改变的帧。此处为 [24,36)。`reviewFrames` 包含前一帧、切点、中间和恢复原镜头的帧。替换时覆盖新旧窗口。在这些点检查边界、交叠、字、光线和运动速度。用 `quality --verify-seek` 排查重复与倒序差异。`review` 比较两版的抽样结果，整段像素一致性仍需逐帧验证。
- `transition` 编辑不执行场景。`inspect` 提供当前镜头的过渡时窗与实际策略，过渡区间中用 `镜头ID/$transition/from` 和 `镜头ID/$transition/to` 区分两层。零透明度、完全隐藏的层可能不会出现。确认来源后再运行渲染与成片比较。
- `--kind cut` 只删除该镜头的过渡声明，不能附加动画参数。已是硬切或声明完全相同时会报告无变化。v1 清单只在新副本里升到 v2，不会自动降级。

## 选效果和时长

| 意图 | `--kind` | 依据 |
|---|---|---|
| 把注意力留在同一主体上 | `fade` | 适合焦点位置相近的两张图。大标题换字前先留出可读停顿，避免两套字同时半透明。 |
| 从小处聚合到画面 | `zoom` | 由 80% 等比放大并淡入。观察中心和边缘露出的内容。 |
| 沿同一运动方向切换空间 | `slide` | 从指定方向进入，角度 0 从右侧进。角度在归一化画幅中计算。 |
| 顺着构图的切线推进 | `wipe` | 角度 0 从左向右揭示。可带软边。 |
| 让观看者聚焦于画面中心 | `iris` | 由中心向最远角展开。可带软边。 |
| 与轮盘、指针或放射构图呼应 | `clock` | 默认从正上方顺时针打开，使用硬边。 |

`--frames` 必须介于 2 和本镜头的长度之间，只有 2 帧时看不到中间动作。`--easing` 默认 `ease-in-out`，可用 `linear`、`ease-in`、`ease-out`。`--angle` 是顺时针弧度，仅适用于 slide、wipe 和 clock。负数写作 `--angle=-0.5`。`--feather` 为 0–1 的相对软边宽度，仅用于 wipe 和 iris。没有适合所有素材的时长。先用 0.3–0.6 秒看节奏，再按速度、字数和声音重音调整。给形状定制圆心、两侧运动和遮罩时可直接写 [Layer](24-COMPOSITING.md)。

## 决定上一镜头往后取多少帧

`--tail auto` 在余量足够时取上一段出点后的 N−1 帧，余量不足时始终停在该镜头最后一个源帧。`--tail continue` 要求有足够余量，缺少时给出实际和所需帧数。这里核对的是源场景时长，素材内部能否继续运动由场景程序决定。`--tail hold` 强制定帧。查看返回的 `transition.tail`、`availableFrames`、`requiredFrames`。全局声音、字幕仍继续推进，响应这些信号的图层可能继续变化。

普通组也可单独给某层定帧。设 `"playback":"hold"`，`sourceStartFrame` 指定要停在的帧，层的 `startFrame` 和 `endFrame` 指定它显示多久。该层自己的 `composite` 仍随父场景时间变化，适合从影片定帧转入标题、保留上一镜的构图或制作多格对照。源为组时，组内子树按同一固定帧选择。要恢复逐帧取样，移除 playback 并核对源长度。

## 接入程序与 Agent

v2 工程直接在 `shots` 的目标对象上声明 `"transition":{"kind":"wipe","frames":13,"angle":-0.31,"feather":0.16}`。若用 SDK 和 MCP，先读 `source`，确定目标与原稿摘要。传入 `baseSha256` 可避免旧请求误用新源码。外部程序无需重写整个清单。

```ts
import { readProgramSource, setShotTransition } from "./dist/packages/application/src/v1.js";

const { baseSha256 } = await readProgramSource("cut.zim");
const result = await setShotTransition("cut.zim", "revised.zim", {
  shot: "rings", kind: "wipe", frames: 13, angle: -0.31, feather: 0.16, baseSha256,
});
console.log(result.transition, result.reviewFrames);
```

MCP 入口为 `zimotion_transition`。把 `project`、`destination` 和上方选项作为同级字段提交，路径应在工作区内。用 `zimotion_source`、`zimotion_inspect` 检查修改，再用 `zimotion_review` 比较。需要成片时复用 `render` 或 `produce` 和现有输出规格。

[镜头协议](../adr/054-shot-transitions.md) · [编辑边界](../adr/055-transition-edit.md) · [边界与多入口对照](../../tests/transition.test.mjs) · [逐帧成片对照](../../tests/transition-render.test.mjs)
