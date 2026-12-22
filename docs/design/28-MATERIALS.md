# 控制材质、高光与细节

## 环绕曲面的反射

弧面离开反射板时，高光可能突然消失。若要在绕拍中保留一条沿曲率变化的亮线，可给 `stage.render` 的 `WorldFrame` 配置 `environmentBands`。它作用在真实的镜面反射方向上，跟随视角与表面法线。局部亮窗仍可用 `reflectors`。以下参数可直接放进现有三维场景的绘制回调，`frame` 为当前帧上下文。

```ts
const t = frame.timeSeconds;
const image = stage.render({
  camera, objects,
  environmentBands: [
    { axis: [0.2, 1, 0.4], offset: -0.42, width: 0.19, color: "#877aff", intensity: 1.4 },
    { axis: [0.2, 1, 0.4], offset: 0.21 + 0.14 * Math.sin(t), width: 0.04, color: "#fff6ed", intensity: 6 },
    { axis: [-0.7, 0.3, 1], offset: 0.58, width: 0.08, color: "#3cdbec", intensity: 2.1 },
  ],
});
ctx.drawImage(image, 0, 0);
```

每帧最多 8 条。先固定几何和相机，关掉其他照明，单独调整一条的方向和位置。在亮带之间留出深色间隔，恢复主光、补光、投影后再调整强度。给重要的边缘留空间，避免强高光贴住标题或冲掉表面纹理。需要锁定反射环境时保持各参数不变。

| 字段 | 作用 |
|---|---|
| `axis` | 非零世界向量，自动归一化。以它为极轴时，光带沿环境球的纬线展开。 |
| `offset` | 环境球上的高度，范围 −1 至 1，默认 0。用当前帧驱动可移动反射。 |
| `width` | 半峰半宽，范围 0.001 至 2，单位同高度。越窄越突出小尺度的法线变化。粗糙材质会展宽并削弱反射。 |
| `color` | 不透明的十六进制 sRGB 颜色，默认白色。 |
| `intensity` | 线性峰值强度，范围 0 至 1024，默认 1。 |

光带参与底材、拉丝方向和清漆层的反射，不会在地面产生投影。按需用普通光源和 `shadow` 交代遮挡。见 [SDK 参数](../../packages/core/src/environment-bands-v1.schema.json)、[取舍](../adr/079-environment-bands.md) 和[真实像素测试](../../tests/material-render.test.mjs)。

## 表面处理

同一块金属可以有宽而柔的定向反光，也可以带一层清晰、近乎无色的清漆高光。调试时先固定相机、物体和灯，只改一项材质参数。用侧光观察形状，用反射板控制亮带的宽度，再转动物体检查高光是否跟着曲面走。

## 直接试一块曲面

运行 `pnpm zimotion init material.zim --template program`。审阅后把下面的程序写入新工程的 `scenes/main.ts`。试验时可以替换 `point` 里的数学函数，或把已有的网格、带面或扫掠轮廓传给 `geometry`。所有几何在自己的工程中定义。

```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { surface } from "/@zimotion/v1/geometry.js";
import { createStage } from "/@zimotion/v1/stage.js";

const stage = createStage({
  width: innerWidth,
  height: innerHeight,
  depthRange: "scene",
  supersample: 2,
});

const geometry = surface({
  uSegments: 112,
  vSegments: 52,
  point(u, v) {
    const x = 2 * u - 1;
    const y = v - 0.5;
    return [x, y, 0.15 * Math.cos(7 * x + 3 * y) - 0.7 * y * y];
  },
});

export default defineCanvas((c, { view, progress }) => {
  const { width, height, short } = view;
  c.fillStyle = "#061418";
  c.fillRect(0, 0, width, height);
  const fov = (360 / Math.PI) * Math.atan((1.2 * height) / (4 * short));
  c.drawImage(stage.render({
    camera: { eye: [0, 0, 4], fov },
    objects: [{
      geometry,
      rotation: [0.22, 0.2, -0.28],
      material: {
        color: "#00756d",
        endColor: "#dda064",
        metalness: 0.85,
        roughness: 0.31,
        anisotropy: 0.68,
        anisotropyRotation: Math.PI / 2,
        clearcoat: 0.7,
        clearcoatRoughness: 0.16,
      },
    }],
    lights: [{ direction: [2 * progress - 1, 0.5, 1], intensity: 3 }],
    reflectors: [{ direction: [0, 1, 1], size: [1, 0.1], intensity: 4 }],
    sky: "#829da8",
    ground: "#281219",
  }), 0, 0);
});
```

```sh
pnpm zimotion snapshot material.zim wide.png --variant wide
pnpm zimotion snapshot material.zim square.png --variant square
pnpm zimotion quality material.zim check --variant landscape --frame 0 --frame 90 --frame 179 --verify-seek
```

在 HTML 场景中使用同一模块。把绘制部分放在 Frame Bridge 的 `onFrame` 内，按实际尺寸设置画布。静态网格和 Stage 在进入场景时建立一次。主动结束时可调用 `stage.dispose()`，切镜和关闭时运行时也会清理。

## 从观察到参数

| 观察 | 先调整 | 如何判断 |
|---|---|---|
| 金属像一块塑料 | 检查基色、金属度和反射环境。让矩形反射板与曲率相交。 | 亮带有层次，形体外缘仍可辨认。金属还会反映自身颜色。 |
| 高光应沿某一轴延伸 | `anisotropy` 从 0 向 1 调。用 `anisotropyRotation` 旋转该轴。 | 正方向从 U 转向正交化的 V，单位为弧度。若拉丝纹路沿 U，展宽方向通常取 π/2。强度只改变反射分布。实际刻线需要几何或自绘。 |
| 想在有色表面上保留一层白色高光 | 先把 `roughness` 调到 0.4 左右，再试 `clearcoat` 为 0.6、`clearcoatRoughness` 为 0.15。 | 直射光、反射板和环境响应分开计算。清漆越粗糙，亮点越宽。强度和粗糙度均为 0–1。结果仍为不透明物体。 |
| 曲面上能数出三角形 | 优先使用 `surface`、`sweep`、`sphere` 或 `ribbon` 的平滑切线。检查细分、法线和 UV。 | 闭合边界方向连续。若自绘网格更换了位置、UV 或法线，更新 `tangents` 或省略该数组。未提供时按面估算，退化坐标关闭定向展宽。 |
| 相近的表面出现斑点、交替穿插 | 试 `depthRange: "scene"`，也可手动把 `camera.near` 往前推，保留镜头需要的区域。 | 相机默认范围不会扩大。场景选项按帧在既有范围内收紧深度，减少精度损失。仍有斑点时检查实际重合面，悬空边需要在模型上连接。 |
| 细反光或轮廓在小图中断开 | 先看正常尺寸，静帧或成片试 `supersample: 2`。若反光窄于采样距离，加宽亮带或提高粗糙度。 | 2、3、4 档分别计算 4、9、16 个空间位置。缩小按线性光计算，保留透明边缘。文字和后期应在输出尺寸绘制。 |

默认设置为 `anisotropy: 0`、`anisotropyRotation: 0`、`clearcoat: 0`、`clearcoatRoughness: 0.18`、`depthRange: "camera"`、`supersample: 1`，旧工程可保持原设置。矩形板按两个轴近似反射，无法代替复杂环境的真实光路。对后续接近镜头的面、过大的场景跨度和不同设备分别复核。

附加采样面上限按宽 × 高 × 倍率² 计算，共 16,777,216 个像素。1920×1080 用 2 倍需要 8,294,400 个位置，3840×2160 用 2 倍会超限。显卡和并发内存可能更早受限。先降低倍率或减少 Worker，避免把低清预览和正式交付混淆。

## 在一块曲面上画两种材质

用 `SurfaceObject.inlay` 让局部的颜色、粗糙度、金属反光和浅浮雕跟随网格。例如让亮面刻线随着观察角度先后显现，或在磨砂底材上保留一段清晰反射。先选清楚、安静的外轮廓。用一条主纹理交代受力、曲率或物体的制作方法，近看再补更细的层次。远景通常要减弱或去掉细纹。

下面是完整的 `scenes/main.ts`，可放到 `program` 工程。改 `accent` 测试色彩，调整 `amount` 观察底材和嵌饰。把 `relief` 改为负数可观察刻槽。图案和几何只创建一次。

```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { createNoiseField } from "/@zimotion/v1/dynamics.js";
import { sphere } from "/@zimotion/v1/geometry.js";
import { createStage, createSurfaceMask, fitStageCamera } from "/@zimotion/v1/stage.js";

const grain = createNoiseField({ seed: "vein", period: [6, 0, 0], octaves: 3 });
const mask = createSurfaceMask({
  width: 1024, height: 512,
  sample(u, v) {
    const path = v * 14 + grain(6 * u, 2 * v);
    const line = Math.abs(path - Math.round(path));
    return Math.max(0, 1 - 8 * line) * Math.sin(v * Math.PI);
  },
});
const stage = createStage({ width: innerWidth, height: innerHeight, supersample: 2 });
const geometry = sphere(1, 96);
const camera = fitStageCamera([{ geometry }], {
  width: innerWidth, height: innerHeight, eye: [0, 0, 4],
  box: { x: 0.1 * innerWidth, y: 0.1 * innerHeight,
         width: 0.8 * innerWidth, height: 0.8 * innerHeight },
});

export default defineCanvas((c, { view, inputs, timeSeconds }) => {
  c.fillStyle = "#061417";
  c.fillRect(0, 0, view.width, view.height);
  const frame = stage.render({
    camera,
    objects: [{
      geometry, rotation: [0.25, 0.4 * timeSeconds, 0.3],
      material: { color: "#0a5555", metalness: 0.55, roughness: 0.4 },
      inlay: {
        mask, amount: 0.93, relief: 0.006,
        material: { color: String(inputs?.accent ?? "#ffce78"),
                    metalness: 0.9, roughness: 0.18 },
      },
    }],
    environmentBands: [
      { axis: [1, -0.2, 0.5], offset: 0.7, width: 0.06, intensity: 2.2 },
    ],
  });
  c.drawImage(frame, 0, 0);
});
```

### 从程序到纹理

`createSurfaceMask({width, height, sample, wrap})` 在每个纹素中心调用一次 `sample(u, v, x, y)`。前两项是归一化坐标，后两项是从零开始的列、行号。返回 0–1 的有限数。黑色保留底材，白色选第二种材质。还可以直接传 `{width, height, values, wrap}`，其中 `values` 是按行存放的 `Uint8Array`，一个字节对应一个纹素。若用画布上的字形制作蒙版，先等待字体加载，取透明背景上字形的 alpha 通道。绘制来源仍需明确授权。

| 参数 | 作用 |
|---|---|
| `mask.wrap` | 默认 `"repeat"`，两个方向平铺。`"clamp"` 延展边缘。环绕时要让两侧图案本身也衔接，可用[连续噪声](16-VISUAL-TOOLS.md#连续纹理和循环)。 |
| `scale` 与 `offset` | 用网格 UV 逐轴乘缩放再加偏移。默认为 `[1,1]` 与 `[0,0]`。负缩放可以镜像。每项范围为 ±65,536。大偏移先按周期折返，避免浮点精度丢失。 |
| `material` | 独立的第二种标量材质。省略时使用原材质，适用于同色压纹。若只想改变一项，先展开原材质再覆盖该项。 |
| `amount` | 覆盖率和起伏的统一倍率，0–1，默认 1。设为 0 时应与底材画面一致。 |
| `relief` | 世界单位的浅表起伏，范围 ±1,024，默认 0。正值凸起，负值下凹。单位球可从 0.002 试起。只改光照法线，不改变轮廓、投影深度和实际几何。 |

每边 1–2,048 个纹素。每帧最多 16 份不同的蒙版对象，合计 4,194,304 个纹素。可跨多个实例复用，依照当前帧数据上传并生成多级缩小纹理。动画宜优先调整位置、强度或机位。需要更新字节时，从目标帧重新计算全部变化，避免累积状态。先检查一个静止特写，再看运动最快的几帧和解码后的影片。若出现锯齿或闪点，减少高频细节，降低起伏，或在预算内提高超采样。

[参数格式](../../packages/core/src/surface-inlay-v1.schema.json)中 `values` 用数组描述字节内容，程序里传类型化数组。`material` 引用同目录的[材质格式](../../packages/core/src/material-v1.schema.json)。调用 `sdk --module stage` 可同时获得 `surfaceInlaySchema`、`materialSchema` 和所需声明。见[设计决定](../adr/082-surface-inlay.md)。

## 交给 AI

运行 `pnpm zimotion sdk --module stage` 查看当前版本的模块声明、[标量材质约束](../../packages/core/src/material-v1.schema.json)与[创建参数约束](../../packages/core/src/stage-options-v1.schema.json)。在 `context` 中选择实际入口和 `stage` 模块，要求助手先固定构图，只修改某组参数。用同帧对照或[批注](27-REVIEW-DESK.md)约束下一次改稿。可在工程输入中声明数值和颜色，再通过[可视调参](21-INPUT-CONTROLS.md)比较。

[原生几何与光照](16-VISUAL-TOOLS.md) · [方向与涂层](../adr/062-layered-materials.md) · [空间采样](../adr/063-spatial-sampling.md) · [深度范围](../adr/064-depth-precision.md) · [像素级验收](../../tests/material-render.test.mjs)
