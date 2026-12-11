# ZiMotion

ZiMotion 是 Zicode 的开源程序化视频引擎。TypeScript 和 HTML/CSS 场景共用同一套工程格式和帧时钟，按目标帧渲染，可导出 PNG 和 MP4。当前处于 **M0 技术验证**。

## 快速开始

需要 Node.js 24.12 或更新版本、pnpm 11.28.5，以及支持 `libx264` 的 FFmpeg。FFmpeg 可从 PATH 查找，也可通过 `ZIMOTION_FFMPEG` 指定。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm lint
pnpm typecheck
pnpm test
pnpm test:render
pnpm demo mixed
```

Linux 上可用 `pnpm exec playwright install --with-deps chromium` 一并安装 Chromium 系统依赖。已有本地 Chromium 时可用 `ZIMOTION_CHROMIUM` 指定可执行文件。固定环境比较帧时应使用 Playwright 锁定的 Chromium 发行版。

| 命令 | 输出 |
|---|---|
| `pnpm demo typescript` | Canvas TypeScript 场景 |
| `pnpm demo html` | HTML/CSS 和 Canvas 场景 |
| `pnpm demo mixed` | 同一工程按时间轴拼接两种场景 |
| `pnpm demo mixed --frames-only` | 只输出 PNG |
| `pnpm demo mixed --resume` | 恢复已校验的帧检查点，并导出 MP4 |
| `pnpm bench:m0 1920x1080 2 --encode` | 双 Worker 采集基准，另计 PNG 写入和编码校验耗时 |

产物在 `output/<示例名>/`。示例会编译 TypeScript 源文件，并为混合场景加载仓库内共享的示例资源。渲染全程无需 AI Key。

渲染中断后，重跑相同的 `--resume` 命令即可复用完整帧。每次运行的产物写入独立的 `resumed-*` 目录。检查点用于同一台机器、同一浏览器和字体配置。更换系统字体或图形驱动后，可设一个新的 `ZIMOTION_CACHE_EPOCH` 值来切换检查点。

## 开发

- `packages/core` 提供 Project v1、FrameClock、Timeline、关键帧求值和 TypeScript 场景接口。
- `packages/browser` 提供 HTML Frame Bridge、Chromium 帧采集和 FFmpeg 编码验证。
- `examples/m0` 包含三个可运行的技术验证工程。
- [M0 当前状态](docs/M0.md) 记录实际验收结果、依赖版本、工程约束和后续任务。
- [设计基线](docs/design/00-README.md) 包含 PRD、技术设计、视觉系统、路线图和任务清单。
- [AGENTS.md](AGENTS.md) 记录工程与协作规范。

接受贡献前请按 [M0 任务清单](docs/design/08-TASKS.md) 确认范围，并运行受影响的测试。代码与文档采用 [MIT 许可证](LICENSE)。
