# 让素材、文字与场景一起合成

一个图层可以是 TS 场景、HTML/CSS 场景或包含若干层的组。用 v2 清单控制整层的透明度、位置、尺度、角度、混合和揭示，保留子场景原有的内部动作。用同一套接口也可在程序内绘制。支持静帧与影片。

已有相邻镜头时，可以直接用 [`transition` 修改切点](25-TRANSITIONS.md)。需要自行安排图层区间、遮罩、移动或混合时，再按下文编排。普通图层也能用 `playback: "hold"` 固定源的局部帧，自身的入场动作继续前进。

## 最小改动

工程已有两个场景时，给它们创建一个组，放在一个镜头里。这个例子取用 `back` 的 72 帧和 `incoming` 从第 4 帧起的 48 帧。两场景需要有足够长的素材，分别至少 72 帧和 52 帧。先执行 `pnpm zimotion source idea.zim` 查看清单与源摘要。把下面对象加入 `scenes`。对应的 72 帧镜头在 `shots` 引用 `mix`，设 `sourceStartFrame` 为 0。保留其他镜头与资产。可用 `revise` 交到新目录，见[编程指南](14-PROGRAM-AUTHORING.md)。

```json
{
  "id": "mix",
  "kind": "group",
  "durationFrames": 72,
  "layers": [
    {"id":"background","scene":"back","startFrame":0,"endFrame":72,"sourceStartFrame":0},
    {
      "id":"enter","scene":"incoming","startFrame":24,"endFrame":72,"sourceStartFrame":4,
      "composite": {
        "reveal": {
          "kind":"wipe","angle":0.25,"feather":0.15,
          "progress":{
            "kind":"keyframes","easing":"ease-in-out",
            "points":[{"frame":0,"value":0},{"frame":12,"value":1}]
          }
        },
        "scaleX":{"kind":"keyframes","easing":"ease-out","points":[{"frame":0,"value":1.12},{"frame":18,"value":1}]},
        "scaleY":{"kind":"keyframes","easing":"ease-out","points":[{"frame":0,"value":1.12},{"frame":18,"value":1}]}
      }
    }
  ]
}
```

画面从底向上绘制。在这个组的第 30 帧，第二层源场景看到第 10 帧，合成动画采样第 6 帧，揭示进度为一半。第 36 帧完全显现，第 42 帧恢复原尺寸。组内重叠不会改变总时长、混音或全局字幕。做普通交叉淡化时，底层在过渡期间保持完整可见，上层的 `opacity` 从 0 到 1，避免中间透出画布底色。用移动叠加揭示时留意另一侧的边缘，平移可能露出原场景。可以用等比放大预留画面，或像这里一样直接从推近的画面退到全幅。

## 控制项

每个数值可用常量或 [MotionClip](../../packages/core/src/motion.ts)。可组合 keyframes、hold、sequence、repeat、reverse。关键帧的 frame 递增且为非负整数，缓动可选 linear、ease-in、ease-out、ease-in-out。动画从本层开始时算起，超出片段后保持末值，前置延迟保持首值。图层结束帧不包含在区间内。未抽到的值也必须在范围内。

| 属性 | 范围与行为 |
|---|---|
| `opacity` | 0–1。默认 1。设为 0 的整层不需要执行。 |
| `x`、`y` | 相对宽和高的平移比例。各自 -16 至 16。顺时针角度 0 是向右，正 y 向下。 |
| `originX`、`originY` | 锚点比例，0–1，默认各 0.5。 |
| `scaleX`、`scaleY`、`rotation` | 围绕锚点先缩放再旋转，最后平移。缩放 0.001–64，默认 1。角度为弧度，绝对值不超过 10⁶。 |
| `blend` | 默认 source-over。可选 multiply、screen、overlay、darken、lighten、color-dodge、color-burn、hard-light、soft-light、difference、exclusion、hue、saturation、color、luminosity、lighter。 |
| `reveal` | 必填 `kind` 和 `progress`。取值 0 完全隐藏、1 完整显示。wipe 为线性推进，iris 从某点向外展开，clock 沿顺时针打开。 |
| `reveal.angle`、`reveal.centerX`、`reveal.centerY` | wipe 默认向右，clock 默认从正上方起。iris 和 clock 支持相对中心，0–1，默认居中。 |
| `reveal.feather` | wipe 或 iris 的软边宽度，0–1。以完整推进距离为单位，边缘在首尾帧移出视口。clock 只支持硬边。 |

`clip` 与 `composite` 同属 Layer。变换把源画面投到父空间，之后在父坐标中由揭示与 clip 限制显示范围。整组透明度会先合并组内内容，再一次性作用到父画布。可用 `{"opacity":1}` 明确建立隔离组，避免子层混合影响背景。最多 8 层隔离，未声明效果的组保持原行为。透明组之外是白底，最后叠加全局字幕。过渡期间要让阴影、柔光跟随主体时可先画进源场景并预留边缘。

## 在程序里用相同的控制

`pnpm zimotion sdk --module composite` 返回接口以及 motion 和 animation 的声明。`transition` 生成普通的图层声明，可以直接写入 `layers[i].composite`。全程按整数帧求值。以下 TS 程序可从 `--template program` 起步，在一份场景中画出底层和带羽化的上层，复用清单上的控制。HTML 模块内可使用同样的函数，在 Frame Bridge 回调里传入当前帧。

```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { compileComposite, paintComposite, transition } from "/@zimotion/v1/composite.js";

const panel = document.createElement("canvas");
panel.width = innerWidth;
panel.height = innerHeight;
const brush = panel.getContext("2d")!;
const surface = brush.createLinearGradient(0, 0, innerWidth, innerHeight);
surface.addColorStop(0, "#c94429");
surface.addColorStop(.6, "#ffb352");
surface.addColorStop(1, "#fff3d3");
brush.fillStyle = surface;
brush.fillRect(0, 0, panel.width, panel.height);

const control = transition("iris", 37, { delayFrames: 6, feather: .16 });
const entrance = compileComposite({ ...control, blend: "screen" });
export default defineCanvas((c, f) => {
  const { width, height } = f.view;
  c.fillStyle = "#102345";
  c.fillRect(0, 0, width, height);
  paintComposite(c, panel, entrance.sample(f.frame, width, height));
});
```

`transition(kind, frames, options)` 中 frames 至少为 2。过渡占用第 0 到第 frames−1 帧，含首尾值。可用 `delayFrames` 延迟，`exit: true` 交换起止状态。默认 ease-in-out。fade 调透明度，zoom 叠加从 80% 到原尺寸的缩放，slide 沿给定方向从画面外进入。wipe、iris、clock 改变可见范围。slide 默认从右侧进入，角度按归一化坐标计算。`angle` 用于 slide、wipe、clock，`feather` 用于 wipe、iris。可继续编辑生成的声明。

## 交接与复查

1. 用 `inspect` 读取目标帧，按图层路径查看源帧与 `stack`。顺序为外到内。每一级含该层父坐标的 clip、像素尺寸、六元仿射矩阵、透明度、混合和揭示参数。零透明度和完全隐去的层不会出现在活动列表中。v2 工程清单引用同目录下的 [motion v1 Schema](../../packages/core/src/motion-v1.schema.json)，选择清单的 `context` 会同时返回两份定义。
2. `quality --verify-seek` 对当前版做逆向取样。`review` 用前后两个版本的相同帧判断改动。影片先保留镜头和字幕采样，合成检查最多补 16 帧，总上限 48。优先采样实际图层和关键帧之间的中点，然后补边界和背景帧。图片只取选定帧和明确指定的帧。
3. `composites` 给出图层区间总数与覆盖数、候选帧总数与抽查数、首个未覆盖位置和扫描截断标记。比较时分别在 before、after 下。极大工程的访问有界，单个长重复片段最多展开 32 次。缺失关键时刻可用 `--frame` 显式指定。时间覆盖无法证明每一层实际可见。
4. `text_revealing` 提示字形外包角点仍处在揭示区域之外或软边之中，可检查读完前的稳定停留时间。`text_clipped` 代表源或父坐标内越界。字号依据合成后最小方向倍率检查。文字测量是近似值。形状内部、图层相互遮挡、透明度、阴影和局部对比度还需查看原图。不要用警告数排名美术质量。

[声明与时基](../adr/051-layer-composition.md) · [隔离与混合](../adr/052-isolated-compositor.md) · [抽样覆盖](../adr/053-composite-coverage.md) · [控制测试](../../tests/composite.test.mjs) · [像素、声音与逆序测试](../../tests/composite-render.test.mjs)
