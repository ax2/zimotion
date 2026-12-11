---
name: zimotion
description: 使用本地已同步的 ZiMotion 测试版本，验证 TypeScript 或 HTML/CSS 工程、确定性帧渲染与视频导出。在用户要求使用 WorkBuddy 测试最新 ZiMotion 提交或复现示例时使用。
---
<!-- Managed by ZiMotion WorkBuddy sync -->
# 用 WorkBuddy 测试 ZiMotion

当前提交为 `{{revision}}`。以下目录是该提交的源码快照，包含工程文档、脚本、测试和示例。测试使用 Node.js 24.12+ 和仓库指定的 pnpm 版本。

```powershell
Set-Location -LiteralPath {{runtime_ps}}
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
```

需要验证视频时，安装本版本锁定的 Chromium，使用 PATH 上支持 libx264 的 FFmpeg，或设置 `ZIMOTION_FFMPEG` 为本机 FFmpeg 路径。

```powershell
pnpm exec playwright install chromium
pnpm test:render
pnpm demo mixed
```

打开 `output/mixed/mixed.mp4` 并检查帧数、尺寸、帧率与解码结果。其他可用入口、示例和限制以这个快照内的 `README.md` 与 `package.json` 为准。向用户报告测试提交、执行的命令、实际结果及成片位置。
