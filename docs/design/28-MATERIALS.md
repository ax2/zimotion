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

## 交给 AI

运行 `pnpm zimotion sdk --module stage` 查看当前版本的模块声明、[标量材质约束](../../packages/core/src/material-v1.schema.json)与[创建参数约束](../../packages/core/src/stage-options-v1.schema.json)。在 `context` 中选择实际入口和 `stage` 模块，要求助手先固定构图，只修改某组参数。用同帧对照或[批注](27-REVIEW-DESK.md)约束下一次改稿。可在工程输入中声明数值和颜色，再通过[可视调参](21-INPUT-CONTROLS.md)比较。

[原生几何与光照](16-VISUAL-TOOLS.md) · [方向与涂层](../adr/062-layered-materials.md) · [空间采样](../adr/063-spatial-sampling.md) · [深度范围](../adr/064-depth-precision.md) · [像素级验收](../../tests/material-render.test.mjs)
