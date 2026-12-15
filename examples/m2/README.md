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

在[本地 MCP](../../README.md#从本地-mcp-客户端创作) 的独立工作目录中，将这里的 `afterlight-plan.json` 作为对象而非文件路径传给 `zimotion_build` 的 `plan`。第一次写到 `draft.zim`，把第二镜标题改成“明暗的褶皱”，第二次写到 `edited.zim`。在两个工程上都预览 47、132、250 帧，比较 132 的文字及另外两张的字节。之后调用 `zimotion_render`，用返回的作业目录查询终态。`node --test tests/mcp.test.mjs tests/mcp-render.test.mjs` 使用真实子进程验证此流程，包括完整 10 秒双向交接测试。

在引擎目录执行 `node examples/m2/review-and-render.mjs output/mcp-review` 可保留完整 10 秒版的两个工程、两份预览、核对结果 `review.json` 和视频。示例从新建工作目录运行，无需模型。

## 双入口交接回归

在仓库根目录完成 Chromium、FFmpeg 配置后运行：

```sh
pnpm build
node --test --test-name-pattern="provider and MCP" tests/mcp-render.test.mjs
```

测试用固定 Provider 返回样片分镜，由独立 stdio MCP 客户端接手修改第二镜。反向路径由 SDK 接手外部 JSON，做相同修改。两边交换改稿再构建，逐文件比较工程，检查三镜首、中、末帧和第 132 帧的变化范围。最后由 MCP 提交双 Worker 作业，核对视频流帧数，并比较编码前的 10 张 PNG 与审阅图。测试使用临时目录，退出后清理。无需 API Key，真实模型输出质量和外部 Agent 的自主操作另行验收。
