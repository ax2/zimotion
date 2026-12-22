# 用程序控制色彩、形体、动作和光

这些接口在场景 SDK v1 中。单张封面、横幅、信息图、产品转台和长片可以自由组合相同的组件。将构图与动作写进自己的 TS 函数或 HTML 模块，数据与题材留在工程内。使用这些模块无需外部模型、着色器包或额外服务。

## 在实际背景上给标题选位

先画背景、主体和光影。用 `measureTextBlock` 测量同一标题在几种可接受构图中的墨迹。把这些矩形与指定的候选色交给 `layout` 的 `chooseTextPlacement`。例如横幅的左右两端可以选，方图和竖图则在顶部和底部选。给产品、人物和其他重要细节留出明确的保留区。

<!-- zimotion-example: title -->
```ts
import { fitText, measureTextBlock } from "/@zimotion/v1/canvas.js";
import { chooseTextPlacement, type Rect } from "/@zimotion/v1/layout.js";

// 背景已经绘制完毕。用画布像素坐标，保持默认变换和不透明画笔。
function paintTitle(c: CanvasRenderingContext2D, text: string, keep: Rect[]) {
  const { width: w, height: h } = c.canvas;
  const s = Math.min(w, h);
  const layouts = w / h > 1.5
    ? [0.08, 0.54].map(x => ({ x: x * w, y: h * 0.36, width: w * 0.38, height: h * 0.28 }))
    : [0.08, 0.74].map(y => ({ x: w * 0.08, y: y * h, width: w * 0.84, height: h * 0.18 }));
  const style = {
    min: Math.ceil(s * 0.032), max: Math.ceil(s * 0.092), maxLines: 2,
    family: '"Microsoft YaHei", sans-serif', weight: 700, wrap: "balanced" as const,
  };
  const boxes = layouts.map(r => measureTextBlock(c, text, r, style).ink);
  const pick = chooseTextPlacement(c.getImageData(0, 0, w, h), {
    boxes, obstacles: keep, gap: s * 0.035, colors: ["#fff6dc", "#191622"],
  });
  if (!pick) return null;
  c.save();
  try {
    c.fillStyle = pick.color;
    fitText(c, text, layouts[pick.index]!, style);
    return pick;
  } finally {
    c.restore();
  }
}
```

标题必须能在所给字号范围内排进各候选框。墨迹为空的 `null` 会被跳过。选好后用 `index` 取最初的排版区域，`box` 则是用于检查的墨迹范围。旋转或缩放文字时，先把墨迹四角换算到输出坐标。每种画幅独立测量。`measurePathText` 的墨迹也可作为候选。

- **选色与留白**　每个位置最多试 8 个不透明十六进制色，返回第一个在所有被覆盖像素上都达到 `minContrast` 的颜色。默认下限 4.5。`contrast` 是实测最低值。碰到保留区内部、留白、画布外部或非完全不透明像素的位置会被排除。实色检查不覆盖半透明笔刷、阴影或后续合成。
- **构图**　合格位置中优先选择纹理变化较小的区域，平手取先列出的位置。`variation` 在 0 至 1 之间，描述两种距离下局部颜色变化的均方根。主体内部也可能非常平滑，请用 `obstacles` 明确保护。没有可用位置时返回 `null`。应更改构图、另选颜色或画好底板后再测。
- **运动**　可以传 1 到 8 个同尺寸的 sRGB 背景。对每种颜色检查全部参考图，按各位置最复杂的那幅图比较纹理。先用一组固定姿态算好位置和颜色，再贯穿整镜使用。只在当前帧选位可能导致标题跳动。不要依赖先播放到某一帧才决定后续布局。取样以外的运动仍需复看。
- **开销**　区域取画布内与墨迹矩形相交的全部像素，最多 32 个候选框、64 个障碍框。各可测框的像素数乘背景数量后合计不得超过 33,554,432，重复覆盖也计入。`getImageData` 需要读取画布，整屏读回可能很慢。可以只传包含所有候选的局部像素，同步平移各矩形坐标。

见[选位参数](../../packages/core/src/text-placement-v1.schema.json)和[选择依据与计算限制](../adr/088-text-placement.md)。`sdk --module layout --module canvas` 可以查看本机版本的接口。已有工程须主动使用该函数，`quality` 仍独立检查排字范围和文字间相交。

## 先建立形体，再做光

从[通用程序](14-PROGRAM-AUTHORING.md)起步。替换新工程中 `scenes/main.ts` 的内容，再运行 `produce`。这段程序把两个参数映射到空间中的点，因此改变 `point` 函数便能更换全部几何。改成单帧时，角度仍有明确定义。

<!-- zimotion-example: scene -->
```ts
import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { surface } from "/@zimotion/v1/geometry.js";
import { createStage, fitStageCamera, type SurfaceObject } from "/@zimotion/v1/stage.js";
import { spring } from "/@zimotion/v1/dynamics.js";
import { mixColor } from "/@zimotion/v1/color.js";
import { applyLight } from "/@zimotion/v1/light.js";

const stage = createStage({ width: innerWidth, height: innerHeight });
const sheet = surface({
  uSegments: 96, vSegments: 64,
  point(u, v) {
    const x = 2 * u - 1, y = 2 * v - 1;
    return [x, y, 0.26 * Math.sin(5 * x + 2 * y) + 0.35 * x * y];
  },
});

export default defineCanvas((ctx, frame) => {
  const { view, progress } = frame;
  const turn = spring(frame, { from: -0.7, to: 0.2, frequency: 0.85, dampingRatio: 0.62 });
  const { width, height } = view;
  const objects: SurfaceObject[] = [{
    geometry: sheet, rotation: [-0.38, turn.value, 0.3],
    material: {
      color: mixColor("#163880", "#276ea3", progress), endColor: "#ae92fe",
      roughness: 0.23, metalness: 0.68, iridescence: 0.36,
    },
  }];
  const camera = fitStageCamera(objects, {
    width, height, eye: [0, 0, 4], fov: 34,
    box: { x: width * 0.1, y: height * 0.1, width: width * 0.8, height: height * 0.8 },
  });
  ctx.fillStyle = "#080f22";
  ctx.fillRect(0, 0, view.width, view.height);
  ctx.drawImage(stage.render({
    camera, objects,
    reflectors: [{ direction: [1, 1, 1], size: [0.8, 0.09], rotation: progress, intensity: 7 }],
    shadow: { radius: 2.2 },
  }), 0, 0);
  applyLight(ctx, { bloom: 0.65, threshold: 0.6, grain: 0.01 });
});
```

在 HTML 中，用 `<script type="module">` 导入相同模块。在 `window.zimotion.onFrame` 内读取当前帧，把 `stage.render(world)` 返回的透明画布放入 DOM 或用 `drawImage` 合成。普通 HTML 回调拿到的是 FrameContext，宽高用实际视口读取。只有 `defineCanvas` 额外提供 `view` 和 `progress`。TS 入口默认导出 `defineCanvas` 或 `defineScene`。

## 把三维主体放进指定区域

用 `fitStageCamera(objects, options)` 按区域构图。若宽幅封面左侧写标题，方图上方写标题，正片下方留字幕，就分别传入不同的 `box`。例如，把上例中定义 `camera` 的那几行换成下面的代码，左侧就能腾出一块标题区。

```ts
const camera = fitStageCamera(objects, {
  width, height, eye: [0.4, 0.15, 3], fov: 34,
  box: { x: width * 0.43, y: height * 0.09, width: width * 0.49, height: height * 0.82 },
});
```

像素坐标原点在左上角。使用输出宽高，超采样不改变它们。省略 `box` 时按整个输出取景。`eye`、`target` 和 `up` 定义观察方向，垂直视角 `fov` 用度表示。返回的相机保持这个方向和焦距，沿三个方向移动，让所选网格顶点都能投影到矩形内。若传入 `near` 和 `far`，近远裁剪面之间必须能容纳选中的物体。还可把返回值交给 `perspectiveCamera` 投影锚点。

只把需要完整展示的物体交给取景函数。把地面、背景等放在实际绘制列表。用 `measureTextBlock` 的 `ink` 测出标题范围，先划出留白，再给主体分配空间。给阴影、倒影、光晕留足外扩距离。取景只检查顶点，画面和文字的关系仍需按真实尺寸复看。

逐帧取景会跟随主体，尺寸可能随着旋转改变。若要求固定机位，将多个关键姿态的物体一起传给取景函数，保存返回的相机，再逐帧绘制当前姿态。计算开销随网格顶点数量增长。关键姿态不一定涵盖中间的极值，必要时补取中间姿态或使用更大的包围几何。具体约束见 [ADR-078](../adr/078-stage-framing.md) 和 [StageFraming v1](../../packages/core/src/stage-framing-v1.schema.json)。

## 色彩与后期

| 模块 | 关键接口 | 选择方法 |
|---|---|---|
| [color](../../packages/core/src/color.ts) | `colorRamp(stops, options)(t)`、`mixColor(a, b, t, options)` | 用默认 Oklab 控制渐变的中间色。沿色相环过渡用 `{ space: "oklch", hue: "shorter" }`，光能混合用 `linear-srgb`。 |
| color | `oklch(L, C, hue, alpha?)`、`contrastRatio(a,b)` | 以度数指定色相。明度和透明度为 0–1。输出 sRGB，超色域时压缩色度。对比度测两种不透明实色，渐变和照片需在字形附近检查实际背景。 |
| [light](../../packages/core/src/light.ts) | `applyLight(ctx, options)`、`gradePixels({ data, width, height }, options)` | 就地更新整张 2D 画布或 RGBA8 像素。高光、半透明边缘按线性光能混合。先处理光源层，再叠加需要清晰阅读的内容。 |

渐变输入为至少两个十六进制颜色，或递增的 `{at, color}` 节点。支持 3、4、6、8 位。节点位置为 0–1，超过首尾则保持端点。用 `shorter`、`longer`、`increasing`、`decreasing` 指定色相路径。不要把光照、材质和文字压成一条通用色带。

- `bloom` 取 0–8，默认关闭。`threshold` 为 0–1，控制进入柔光的高亮。`levels` 为 1–10 的整数，越大则光扩散得越远。局部柔光适合边缘，大范围柔光要为暗部留下层次。
- `exposure` 为 -10 至 10 档。`saturation` 取 0–4。`vignette` 与 `grain` 取 0–1。固定 `seed` 可使相同画幅的颗粒固定在屏幕坐标，需动态颗粒时按整数帧显式改变种子。
- 这里处理的是标准动态范围显示色。CPU 会读写每个像素，高分辨率预览可缩小整层、限制作用区域或把光源单独绘制到较小画布。已损失的高光细节无法由辉光恢复。

## 从亮点拉出定向光芒

先看画面在没有后期时哪里最亮。希望光芒跟着表面移动，可以把一道窄反射、一道亮边或一小簇粒子作为光源。希望画面安静，就只保留物体本身的明暗。大块亮色容易让整幅画泛白。先试一个方向，再判断是否需要第二个方向。

<!-- zimotion-example: highlights -->
```ts
import { applyLight } from "/@zimotion/v1/light.js";

// 主体已经画在画布上。先做光效，稍后再画字幕和引导线。
function finishLight(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  const short = Math.min(width, height);
  const band = { x: 0, y: height * 0.84, width, height: height * 0.16 };
  applyLight(ctx, {
    streaks: {
      threshold: 0.63,
      axes: [
        {
          angle: -0.21,
          halfLength: Math.max(1, short * 0.058),
          strength: 1.1,
          tint: [0.4, 0.75, 1],
        },
      ],
      protect: [{ ...band, feather: short * 0.075 }],
    },
  });
  return band;
}
```

`gradePixels` 和 `applyLight` 共用以下设置。只传 `bloom` 时保持原有行为。

| 设置 | 单位与作用 |
|---|---|
| `streaks.threshold` | 0–1，默认 0.55。按曝光前的线性亮度筛选，阈值以下不发光，其上 0.25 范围内平滑增强。阈值为 1 时没有光源。独立于常规柔光的 `threshold`。 |
| `axes` | 一个到四个方向，每个方向向两侧扩散。`angle` 从水平向右开始，顺时针弧度。两条接近垂直的方向可以产生四道光芒。 |
| `halfLength` | 光强衰减到一半的距离，1–8192 画布像素。按短边或主体大小计算，换尺寸时同步调整。算法按每个方向归一化，拉长光芒也会减弱峰值。 |
| `strength` 与 `tint` | 增益 0–8。每个方向可用三个 0–1 的线性 RGB 乘数调整原有光色。白色为默认，为 0 的通道不参与。 |
| `protect` | 可选，最多 8 个 `{ x, y, width, height, feather? }`。画布像素坐标，宽高为正。外侧渐变距离 `feather` 默认为 0，范围 0–8192。排版时可复用同一矩形。 |

保护区域既不贡献定向光，也不接收定向光。区域可重叠，取保护更强的一项。这里用画布像素的中心点和左闭右开、上闭下开边界判断。CSS 缩放和画布的当前变换矩阵均不会改变坐标。保护对普通柔光、曝光和颗粒无效，已写入画布的文字也不会自动识别。可把文字放在所有后期之后。要让明亮主体周围仍有暗部，比较最高亮的一帧与开关效果的两种成片，并缩小查看标题和字幕。

光线在半分辨率下扩散。细亮线和小亮点可能被软化，角度转动时要看连续画面。方向数增加会增加处理时间，每个保护区还需计算一部分遮罩。见[光效与边界](../adr/086-light-streaks.md)和[参数定义](../../packages/core/src/light-options-v1.schema.json)。

## 动作与空间

已有 SVG 或数据轨迹时，可以直接[沿线运动、排字和建模](23-PATHS.md)。支持弧长、方向、形变、带面、实际字形和主体避让。

从 `/@zimotion/v1/dynamics.js` 导入。时间对象直接使用回调中的帧。每次求值只依赖目标帧和输入，切镜、反向定位、多个 Worker 渲染不会交换状态。

| 问题 | 接口 | 约定 |
|---|---|---|
| 动画需要重量感 | `spring(frame, {from, to, startFrame, velocity, frequency, dampingRatio})` | 返回位置 `value` 和每秒速度 `velocity`。固有频率以 Hz 计。阻尼比小于 1 有回弹，等于 1 临界，大于 1 过阻尼。 |
| 动作中途变向 | `springTrack([{frame, value}, ...], options)(frame)` | 目标帧严格递增。目标变化时沿用位置和速度。首个目标前维持初始位置。 |
| 为每个对象固定相位 | `randomChannel(seed, index, "phase")` | 用不同名称分别控制大小、相位和色彩。新增一项随机属性不会改变已有通道。 |
| 两维和三维粒子 | `particleField({count, seed, spawn})` | `spawn(i, random)` 返回单个粒子的初值。用 `field.sample(frame)` 获取活跃粒子，或用 `field.at(i, frame)` 查询一项。 |
| 让图形跟随空间坐标 | `perspectiveCamera({width, height, eye, target, fov})(point)` | 返回 `x, y, depth, scale`，深度越界返回 `undefined`。横纵超出画面时仍保留投影，便于处理入画与出画。 |

粒子使用 `startFrame` 和 `lifeFrames` 指定半开区间，`position`、`velocity`、`acceleration` 用两维或三维向量，`drag` 为非负线性阻力系数。位置和速度按秒解析求解。以 `p.progress` 控制大小、尾迹或消隐。绘制、遮挡和混合由场景决定。上限十万粒子，不能据此推断实时速度。碰撞、约束、流体等有历史依赖的模拟需单独设计。

## 连续纹理和循环

要让相邻位置的值自然过渡，用 `dynamics` 模块的 `createNoiseField`。它返回一个能直接查询任意坐标的函数。每个坐标是格子数，采样值在 0–1。常见用途有画笔边缘的起伏、运动轨迹的轻微偏移、连续覆盖的矿物纹理。独立星点或密集颗粒可按序号取 `randomChannel`，不要依赖名称只相差一位的帧随机值来生成像素噪声。

下面这段代码沿横向每八格衔接一次，时间维度每四格循环一次。把 `ribbon` 的返回值乘以画布高度就可用于绘制曲线。`u` 范围是 0–1，`frame` 是当前整数帧。

```ts
import { createNoiseField } from "/@zimotion/v1/dynamics.js";

const field = createNoiseField({
  seed: "contour",
  period: [8, 0, 4],
  octaves: 3,
  gain: 0.42,
});
function ribbon(u: number, frame: number, durationFrames: number) {
  const phase = 4 * frame / durationFrames;
  return 0.35 + 0.3 * field(8 * u, 1.25, phase);
}
```

- `period` 的三个值独立指定 X、Y、Z 方向的周期。0 表示开放，1 在该轴第一层上恒定。默认全部为 0。负坐标可用。每个坐标的绝对值和周期都不超过 16,777,215。
- `octaves` 为 1–8 层，默认 1。每层频率翻倍，强度按 `gain` 衰减，取值 0–1，默认 0.5。层数越多计算越慢。缩小查看或画面移动时若有细碎闪动，先减少层数。
- 整段循环用 `frame / durationFrames`，不在最后一帧重复起点。局部片段用自己的帧号和时长。相同坐标与种子可乱序重放。不要对历史帧依次累加扰动。

[参数约束](../../packages/core/src/noise-field-v1.schema.json) · [算法和边界](../adr/083-noise-field.md) · [把纹理放到曲面上](28-MATERIALS.md#在一块曲面上画两种材质)

## 让高光顺着折痕移动

密集的褶皱、螺旋凹槽或编织物会放大网格近似误差。先让同一条棱沿固定 `u` 或 `v` 延伸，再转动截面。下面的每个重复单元都正好跨 12 格。褶皱半径只跟 `u` 有关，空间位置随 `v` 扭转。镶边纹理可用同一份 `ridge(u)`，避免亮线和凸棱走散。

<!-- zimotion-example: folds -->
```ts
import { surface } from "/@zimotion/v1/geometry.js";

const count = 24;
const turn = Math.PI * 2;
const ridge = (u: number) => Math.cos(turn * count * u);
const fluted = surface({
  wrapU: true, uSegments: count * 12, vSegments: 64,
  point(u, v) {
    const a = turn * u + 0.64 * Math.sin(Math.PI * v);
    const radius = 0.74 + 0.04 * ridge(u);
    return [radius * Math.cos(a), radius * Math.sin(a), 2 * v - 1];
  },
});
```

若正面反光随折线出现锯齿，先单独关闭纹理和阴影，再用相同视角分别提高几何分段数和像素超采样。观察亮边是否与三角形边界一起移动。已在几何上削平的尖角无法靠增加每像素的采样数恢复。若保持同一形状需要对已有的角度函数求逆，先确认函数在每圈上严格单调，并检查首尾接缝。非单调形状要分段处理。

## 几何、材质和相机

从 `/@zimotion/v1/geometry.js` 生成几何，从 `/@zimotion/v1/stage.js` 创建渲染器。每个活动场景通常只需一个 Stage。函数在创建时分配 WebGL2 上下文，随后每帧明确给出相机和物体。静态几何在回调外生成，同帧的多个实例共用同一个几何对象即可。拓扑随时间变化的曲面可按帧重建。

- `surface` 在单位正方形采样。参数 `wrapU`、`wrapV` 把相应维度首尾焊接，UV 仍从 0 变化至 1。可用 `normal(u,v)` 给出解析法线。若需硬边，分别创建两片曲面。每片最多 1,048,576 个顶点。
- `sweep` 沿 `path(u)` 运输椭圆截面。`radius`、`aspect` 可为数值或位置函数。`twist` 是累计扭转弧度，也可用函数指定每处的角度。`up` 决定起点朝向。`closed: true` 需要首尾一致、截面匹配且扭转相差整数圈。开口曲线不封盖。
- `sphere(radius, segments)` 采用解析法线。也可以直接提供 `Geometry`，顶点为交错的 Float32 位置、法线、UV 共 8 个分量，三角索引为 Uint32。非有限数据、全零法线、越界索引会报错。
- 世界为右手坐标，Y 朝上。相机从 `eye` 看向 `target`，默认瞄准原点，`fov` 是垂直视角度数。按短边保留构图时将半视角正切乘以 `height/short`。物体先沿局部轴缩放，依次绕 X、Y、Z 旋转，再平移。比例必须为正。
- 材质的 `color` 和 `endColor` 为不透明颜色，沿 U 方向变化。在闭合处要检查首尾色差。`metalness`、`roughness`、`iridescence` 范围 0–1。`emission` 取 0–128，可提亮自身，无法照亮邻物。掠射彩色效果为可控近似。
- [定向反射、清漆和采样](28-MATERIALS.md)提供可执行片段。保持 UV 连续以便控制方向。创建 Stage 时可选 `depthRange: "scene"` 和 `supersample: 2`。改写几何时同时更新对应的四分量 `tangents`，或省略以在绘制时按面估算。
- `lights` 为最多四盏方向光，方向从表面指向光源，可调整 `color`、`intensity` 和 `spread`。省略会使用默认布光，空数组关闭直接光。`sky` 和 `ground` 决定环境光，画布的空白处仍透明。若需纯黑无光，同时将环境光改为黑色。
- `reflectors` 为最多四块不可见的矩形反射板。用 `direction` 指定中心方向，`size` 给出单位距离处的半宽和半高。`rotation` 为弧度。可以做长条、短点和侧面的边缘高光，粗糙表面反射更宽更弱。反射板只控制镜面高光。
- `shadow` 默认关闭。启用后第一盏灯产生投影。让 `center` 和 `radius` 包住投影物与接收面。过大将降低阴影精度。`softness` 从 0 至 2，以阴影贴图纹素计。`shadowSize` 在创建时传入，取 32–4096，默认 1024。每个物体可分别关闭 `castShadow` 或 `receiveShadow`。

Stage 使用深度缓冲、微表面光照和阴影贴图。覆盖不透明曲面，提供透明画布合成。当前未提供折射、全局照明、模型文件导入、离线路径追踪或跨显卡一致性保证。程序可继续自行编写 WebGL2。

## 清理与核验

调用 `stage.dispose()` 提前释放资源，多次调用安全。正常切镜、结束与捕获失败时，Frame Bridge 自动清理。其他资源使用 `/@zimotion/v1/scene.js` 的 `onDispose(callback)`，注册顺序与清理顺序相反，返回注销函数。清理失败会报告错误，浏览器上下文仍会关闭。清理总等待时间上限为每个场景 3 秒。

在仓库或已构建的 WorkBuddy 快照中执行以下验收。每次使用新目录。省略 `--render` 可只测试静帧和逆序定位。

```powershell
node --test tests/visual.test.mjs
node --test --test-concurrency=1 tests/visual-render.test.mjs
node examples/program/surfaces.mjs output/check-geometry --render
```

[HTML 独立测试](../../tests/visual-render.test.mjs) 直接测量遮挡、移动投影、反射板旋转、粗糙度、光扩散、两台 Worker 与清理异常。[TS 验收程序](../../examples/program/surface.ts) 验证闭合缠绕曲线、三种比例和音频响应。脚本输出 `production`、`comparison`、`video`、`quality` 等路径。实际对照关闭反射板，不改源码。抽样匹配只覆盖报告列出的帧。完整观感仍按[评审卡](13-ART-DIRECTION.md)比较。

[色彩、运动与镜头处理的依据](../adr/035-visual-primitives.md) · [几何、光照与资源生命周期](../adr/036-parametric-surfaces.md)
