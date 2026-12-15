# 光的余响

10 秒原创展览片头。第一镜远看光纹成形，第二镜近看曲面折叠，第三镜移入完整的暗部，留下四秒读展名。画面由同一套按帧求值的程序化线束、原生文字和灯光层生成。

## 设计取舍

- Dataland 的展览视觉在高密度生成纹理上保持简洁的字形。这里用薄线曲面承载色彩和空间细节，字仍坐落在独立的暗面。[设计团队案例](https://www.pentagram.com/work/dataland)
- Somerset House 的蘑菇展将程序生成的有机形态放进规则网格。这里保留同一视觉母题，用远景、近景和落版三种排布安排节奏。竖版把形体提到上半部，把阅读区留在下方。[设计团队案例](https://www.pentagram.com/work/mushrooms-the-art-design-and-future-of-fungi)
- 首轮试渲染的线束偏灰，近景几乎只有一层。修订将冷紫环境光、暖色掠射和局部高光分开，把近景交叠处的亮线拉出来，并柔化标题背后的纹理。

## 复现和改稿

在已安装引擎依赖、Chromium、FFmpeg 并执行 `pnpm build` 的目录运行：

```sh
pnpm zimotion build examples/m2/afterlight-plan.json output/afterlight.zim
pnpm zimotion preview output/afterlight.zim output/afterlight-review --frame 47 --frame 132 --frame 250
pnpm zimotion render output/afterlight.zim output/afterlight-jobs --workers 2 --wait
```

复制 `afterlight-plan.json`，将 `request.format` 改为 `portrait` 或 `square` 并构建到新目录。方版可以用 `snapshot` 取第 250 帧。修改 `outline.storyboard[1].title` 后构建到新目录，分别导出第 47、132、250 帧。第二镜文字更新，同环境中的另外两张 PNG 应与原稿一致。修改 `outline.assetPlan` 中的 `motif` 和 `palette` 可以切换图形和色板。生成工程中的 `scenes/content.ts` 也可以直接改稿。

程序化画面使用长边至多 1280 像素的 Canvas 再和全分辨率文字合成。字体由系统提供，中文建议使用 Noto CJK。样片为无声版。同一台机器、同一 Chromium 和字体环境可逐帧复现。项目代码与原创图形遵循 MIT。[方案](afterlight-plan.json) · [创作请求](afterlight-request.json)

## 让外部 Agent 接手

在[本地 MCP](../../README.md#外部-agent-与本地-mcp) 的独立工作目录中，将这里的 `afterlight-plan.json` 作为对象而非文件路径传给 `zimotion_build` 的 `plan`。第一次写到 `draft.zim`，把第二镜标题改成“明暗的褶皱”，第二次写到 `edited.zim`。在两个工程上都预览 47、132、250 帧，比较 132 的文字及另外两张的字节。之后调用 `zimotion_render`，用返回的 ID 查询终态。`node --test tests/mcp.test.mjs tests/mcp-render.test.mjs` 使用真实子进程验证此流程，渲染用例缩短到 6 秒并降低分辨率。

在引擎目录执行 `node examples/m2/review-and-render.mjs output/mcp-review` 可保留完整 10 秒版的两个工程、两份预览、核对结果 `review.json` 和视频。示例从新建工作目录运行，无需模型。
