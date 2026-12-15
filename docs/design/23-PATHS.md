# 按一条路径控制运动、排字和立体形体

把相同的线用于静帧构图、运动轨迹、文字基线、裁剪和实体建模。支持 TypeScript 与 HTML。查询本机签名用 `pnpm zimotion sdk --module paths --module canvas --module layout --module geometry`。没有模型依赖，也不需要 SVG 运行时。

## 可直接运行的最小程序

在已构建的仓库执行 `pnpm zimotion init lines.zim --template program --controls`。将 `scenes/main.ts` 替换为以下内容。标题和颜色是程序的普通输入。`progress` 表示场景的局部帧进度。标题先量后画，主体避开实际字形，在自己的区域内运动。

```ts
import { defineCanvas, measurePathText, paintPathText } from "/@zimotion/v1/canvas.js";
import { polyline, samplePath, tracePath } from "/@zimotion/v1/paths.js";
import { placeAvoiding } from "/@zimotion/v1/layout.js";

export default defineCanvas((c, f) => {
  const { safe, cx, short: s, aspect, width, height } = f.view;
  const title = String(f.inputs?.title ?? "沿线阅读");
  const row = aspect > 1.4;
  const guide = row
    ? polyline([[safe.x, height * .53], [width * .47, height * .53]])
    : samplePath(u => [cx + (u - .5) * .78 * s, safe.y + s * (.12 + .24 * (u - .5) ** 2)]);
  const style = { family: "sans-serif", min: 12, max: Math.round(.095 * s), tracking: .012 * s };
  const layout = measurePathText(c, title, guide, style);
  if (!layout.fits) throw new Error("请缩短标题或给文字增加空间");
  const area = placeAvoiding(1, 1, safe, [layout.ink], { gap: s * .05, alignX: row ? 1 : .5 });
  const ring = samplePath(u => {
    const a = u * Math.PI * 2, r = .4 + .055 * Math.cos(5 * a);
    return [area.x + area.width * (.5 + r * Math.cos(a)), area.y + area.height * (.5 + r * Math.sin(a))];
  }, { closed: true, segments: 360 });
  c.fillStyle = "#13131f";
  c.fillRect(0, 0, width, height);
  c.lineCap = "round";
  c.strokeStyle = String(f.inputs?.accent ?? "#ff7455");
  c.lineWidth = .013 * area.width;
  c.stroke(tracePath(ring, f.progress - .7, f.progress));
  const hit = ring.at(f.progress, s * .03);
  c.fillStyle = "#fff4e0";
  c.beginPath();
  c.arc(hit.x, hit.y, area.width * .026, 0, Math.PI * 2);
  c.fill();
  paintPathText(c, title, guide, style);
});
```

```sh
pnpm zimotion produce lines.zim output/lines --variant wide --variant square --variant portrait
pnpm zimotion quality lines.zim output/check --variant portrait --frame 0 --frame 132 --verify-seek
```

在 HTML 中可直接从模块脚本导入。只在 `window.zimotion.onFrame` 里按帧求进度。使用指定字体应先等待 [loadFont](15-MEDIA.md)。移动、改色、换轨迹与导出均沿用[程序创作流程](14-PROGRAM-AUTHORING.md)。获得效果满意的单帧后再按需要加 `--render --wait`。

## 构建与查询

| 操作 | 输入和结果 |
|---|---|
| `polyline([[0,0],[8,0],[8,2]])` | 以输入单位计算距离。总长为 10，`at(.5)` 得到 (5, 0)。连续重复点合并。 |
| `samplePath(fn, {segments:360,closed:true})` | 对纯函数 `fn(t)` 等参数取样，然后计算弧长。开路包括两端。闭路用第一点封口，函数应为周期曲线。 |
| `svgPaths(d, {tolerance:.05})` | 读取 SVG 的 d 字符串，返回多条独立轮廓。支持 M L H V C S Q T A Z 的绝对和相对写法，连续参数与紧凑弧标志。没有 DOM、文件或网络读取。 |
| `path.at(t, tangentWindow?)` · `path.atLength(s, tangentWindow?)` | 按弧长比例或输入单位取位置、距离、单位切线、法向和角度。开路钳制，闭路循环。正法向为 (-ty, tx)。Canvas 的 y 向下。用点位画标记，用角度旋转，用法向放偏移粒子。 |
| `path.slice(.85,1.15)` · `tracePath(path,.85,1.15)` | 闭路越过接缝，反向区间按逆序取点，最多一圈。前者返回点列，后者在浏览器中构建 Path2D，直接配合 `stroke`、`clip` 或 `fill`。 |
| `morphPaths(a,b)` | 保留两个轮廓的拐点。返回 `phase`、`reverse` 和独立求值的 `at(progress)`。闭合形态按最小位置差搜索方向与起点，4–512 个匹配样本，默认 64。手动指定 `{phase:0,reverse:false}` 可锁定对应关系。 |

可将路径固定在模块作用域，逐帧只求值。SVG 解析的容差单位与 d 一致，默认 0.1。路径坐标为世界单位、最终图像放大 400 倍时，原来 0.1 的误差会被放大到 40 像素。此时应减小容差，例如 0.0005。曲线用折线近似。可给位置查询传入方向采样总跨度 `tangentWindow`，在不改变位置的前提下跨过相邻线段取方向。零表示保留折角。跨度单位与路径一致。

`d` 最长 1,048,576 个 UTF-16 单元。解析时限制坐标、段数、指令和递归深度。普通路径最多 65,536 条边，坐标绝对值上限 10⁹。零长轮廓不产生动画。复杂自交、路径方向、开始点和透视需作者复核。开路与闭路不能直接形变。多轮廓需要自己指定配对。模糊、纹理和辉光可叠加在一次原生描边或透明画布上，见[光效接口](16-VISUAL-TOOLS.md)。

## 文字与留位

路径排字根据字组的实际 advance 分配弧长。文字可传单行字符串，或传 `["ZiMotion", "·", "工作室"]` 保留组内的字形连接。默认按字素分组。每组以自身宽度估计方向。布局限制为 512 组、8192 个 UTF-16 单元。`min` 和 `max` 是 1–8192 的整数字号。`tracking` 是组间像素，`offset` 是沿阅读方向法线的像素。`align` 可选 start、center、end。`orientation` 可选 tangent、upright。`from` 到 `to` 是基线区间，倒序会反转阅读方向。

`measurePathText` 不改变画面。若 `fits` 为假，`width` 是最小字号所需的宽度，`available` 是可用长度。此时 `paintPathText` 拒绝绘制。对于高曲率、垂直段、双向语言和强连写文字，检查 `glyphs` 中的每组实际角度与墨迹，必要时改用整组成形或拆分基线。仅靠字宽无法保证字形互不相碰。

`measureTextBlock`、`fitText`、`measurePathText` 和 `paintPathText` 均返回 `ink`，空白时为 null。`placeAvoiding` 在目标框内寻找可容纳原比例主体的最大区域。输入最多 64 个矩形，忽略 null。用 `gap` 给描边和阴影留出距离。多个同样大的位置用 `alignX`、`alignY` 选取，0–1 之间。完全无空间时先修改构图。坐标均为当前 Canvas 变换之前的值。若标题在镜头内移动，可预估其运动范围并在整镜保留这块区域，避免主体跟随文字跳动。

## 用同一条线做有厚度感的带面

```ts
import { svgPaths } from "/@zimotion/v1/paths.js";
import { ribbon } from "/@zimotion/v1/geometry.js";

const [axis] = svgPaths("M-1.4 0 C-.35 1.8 .45 -1.8 1.4 0", { tolerance: .0005 });
const sheet = ribbon({
  path: axis!, segments: 192, across: 10,
  width: u => .05 + .5 * Math.sin(Math.PI * u),
  elevation: u => .3 * Math.sin(u * 2 * Math.PI),
  roll: u => 2.6 * u,
  camber: u => .08 * Math.sin(Math.PI * u),
});
```

把 `sheet` 作为 [stage.render](16-VISUAL-TOOLS.md) 中某个物体的 `geometry`。路径采用世界坐标。`from` 和 `to` 限制带面覆盖的弧长区间。四个通道分别控制全宽、z 高度、绕三维切线的角度与横截面中央的拱高。它们可传常量或函数，函数接收本区间内进度。`segments` 和 `across` 控制长向与横向网格密度。完整闭合时首尾的高度、宽度和弧度需相合，转角相差整周。实体圆管用 `sweep`。带面只有一层网格，过宽或过急的弯道可能自交。多条带面的远近关系由深度缓冲决定。启用定向光、反射板和阴影后，高光随曲面法线改变。

## 核验

[几何、形变、网格、留位](../../tests/paths.test.mjs) · [对照浏览器原生曲线、字形与深度](../../tests/paths-render.test.mjs) · [弧长决策](../adr/048-measured-paths.md) · [排字和带面](../adr/049-path-typography-ribbons.md) · [主体留位](../adr/050-clearance-layout.md)
