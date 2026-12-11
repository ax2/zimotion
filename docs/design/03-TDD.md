# ZiMotion Technical Design Document

> Version 1.1 · 2026-12-11

## 1. 架构目标

自主拥有 Project Model、Scene Runtime、FrameClock、Timeline、Animation Evaluator、Render Scheduler、Asset Graph、Quality System。使用通用基础设施，不依赖其他完整视频产品。

## 2. 技术栈

| 领域 | 选择 | 状态 |
|---|---|---|
| 语言 | TypeScript | 已确定 |
| Runtime | Node.js LTS | 具体主版本待 M0 锁定 |
| Package | pnpm workspace | 设计基线 |
| Build | Turborepo + 经验证 bundler | 待验证 |
| Browser | Chromium | 设计基线 |
| Automation | Playwright | 设计基线 |
| Graphics | DOM/SVG/Canvas/WebGL2 | 设计基线 |
| 3D | Three.js | 设计基线 |
| Encoding | FFmpeg | 设计基线 |
| Tests | Vitest/Playwright Test | 设计基线 |
| Schema | JSON Schema + TS types | 设计基线 |

所有版本在 M0 依赖审查中锁定。性能数据在基准测试前不得写成事实。

## 3. 模块结构

```text
apps/cli
apps/mcp-server
packages/schema
packages/project
packages/compiler
packages/core
packages/runtime
packages/timeline
packages/animation
packages/graphics/{dom,svg,canvas,webgl}
packages/browser-runtime
packages/renderer
packages/frame-capture
packages/render-scheduler
packages/cache
packages/compositor
packages/three
packages/effects
packages/transitions
packages/components
packages/templates
packages/assets
packages/typography
packages/audio
packages/subtitles
packages/quality
packages/ai
packages/ai-providers
packages/storyboard
packages/creative-director
packages/plugin-sdk
packages/sdk
```

初期按职责保持模块边界，不为目录数量而拆包。

## 4. Project Model

`.zim` 为目录工程：

```text
project.zim/
  zimotion.json
  scenes/
  assets/manifest.json
  assets/{images,videos,audio,fonts,models}/
  styles/
  scripts/
  plugins/
  cache/
  output/
  reports/
```

核心实体：Project、Composition、Scene、Shot、Layer、Element、Timeline、Track、Animation、Effect、Asset、AudioTrack、Caption、Camera、RenderConfig、RenderJob。

Scene 是渲染组织单元，Shot 是叙事镜头，不能混为一谈。

### 4.1 时间规范

- 内部整数帧。
- FPS numerator/denominator。
- `durationFrames`。
- 区间 `[startFrame,endFrame)`。
- 秒仅用于输入和展示，进入核心后换算。
- 所有舍入和边界规则必须有测试。

## 5. 双创作接口

### 5.1 TypeScript

声明式 API 编译到 Project Model / Scene Runtime。提供类型、Schema、示例和错误定位。

```ts
defineProject({
  width: 1920,
  height: 1080,
  fps: { numerator: 30, denominator: 1 },
  scenes: [defineScene({
    id: "intro",
    durationFrames: 150,
    children: []
  })]
});
```

### 5.2 HTML/CSS

HTML Scene 在受控 Chromium 中执行，使用 Frame Bridge：

```ts
interface FrameContext {
  frame: number;
  fpsNumerator: number;
  fpsDenominator: number;
  timeSeconds: number;
  durationFrames: number;
  random(seed: string): number;
}

interface HTMLFrameBridge {
  setFrame(frame: number): Promise<void>;
  getContext(): FrameContext;
  waitUntilReady(): Promise<void>;
}
```

HTML 与 TS 共享项目级模型、时间、资源、调度和导出协议，但不强制把所有 DOM 节点转换成结构化 Element。

### 5.3 HTML 确定性约束

正式渲染不得依赖真实墙钟、未种子随机数、不受控 timeout/rAF/CSS Animation、未定位的视频播放状态或未加载资源。受控 API、静态检查、字体/资源屏障和 Deterministic/Interactive 两种运行模式必须实现。

## 6. Runtime

### 6.1 FrameClock

唯一权威时间来源。支持 seek、帧率有理数和任意帧访问。

### 6.2 Animation

纯求值优先：

```ts
interface Animation<T> {
  evaluate(frame: number): T;
}
```

支持 Keyframes、Easing、Interpolation、Sequence、Parallel、Stagger、Repeat、Reverse、Spring、Path、Morph。状态型模拟需有预计算或可恢复状态策略。

### 6.3 Determinism

- D1：逻辑状态确定。
- D2：固定环境逐帧一致。
- D3：跨环境视觉接近，定义容差。

结构化 2D 目标 D2；WebGL/3D 需要单独定义测试容差。

## 7. Renderer

Pipeline：

1. Project Loader
2. Validator
3. Compiler
4. Scene Resolver
5. Timeline Scheduler
6. Frame Scheduler
7. Browser Worker
8. Frame Capture
9. Cache
10. Compositor
11. Output Validator

每个 Worker 有独立浏览器上下文、场景状态、资源状态和错误通道。跨帧状态模拟必须显式支持状态恢复或预计算。

## 8. 缓存与增量渲染

缓存：Asset Cache、Compile Cache、Frame Cache。

缓存键应包含场景代码、Project Model、素材哈希、字体、插件版本、Runtime 版本、渲染参数和环境信息。依赖图负责失效传播。不得仅依赖 mtime。

## 9. Audio / Subtitle / Assets

音频使用离线可控管线，多轨、增益自动化、ducking、裁剪、偏移、同步。Web Audio 可用于预览。

字幕采用 startFrame/endFrame，支持 SRT/VTT，中文排版需测试字体、换行、标点和安全区。

Asset Manifest 记录 ID、类型、路径、MIME、哈希、来源、授权、时长/分辨率、处理状态和依赖。AI 生成素材必须固定落地后参与正式渲染。

## 10. Graphics / 3D

- DOM：布局和文字。
- SVG：矢量、路径、遮罩。
- Canvas：自定义图形、粒子。
- WebGL2：Shader。
- Three.js：3D 表现。

Three.js 不负责权威时间；ZiMotion 显式 setFrame/update/render/dispose。

## 11. AI 双入口

内置 AI 与外部 Agent 共享 Prompt、Brief、Storyboard、Asset Plan、Project Model、Registry、Validation、Render Job 和 Quality Report。

Provider 必须声明能力。模型凭证只能在受控 Provider 层读取，不得传入场景代码或插件。

## 12. CLI / MCP / Skills

CLI 支持非交互、JSON 输出、退出码、进度、取消和恢复。

命令：init/create/storyboard/build/check/preview/render/snapshot/review/edit/export/assets/provider/jobs/doctor/plugin。

MCP 长任务采用 job ID、状态查询、报告和产物获取。Skills 渐进式加载 API、Recipes、Style Guides、Examples 和 Troubleshooting。

## 13. 插件安全

插件声明版本、兼容范围、能力、权限、依赖和参数 Schema。外部插件默认不可信。文件、网络、进程和资源访问受限制。凭证不进入场景运行时。

## 14. 错误和日志

稳定错误码、模块、项目、Scene/Shot、帧范围、原因和修复建议。日志结构化。报告记录运行时、浏览器、操作系统、字体、GPU（可用时）、参数和缓存状态。

## 15. 测试

单元、集成、确定性、视觉回归、性能、跨平台、Agent E2E。重点测试随机帧访问、重复帧、串并行、冷/热缓存、资源延迟和中断恢复。

## 16. 关键 ADR

Project Model、FrameClock、HTML Runtime、TS API、Worker、缓存、音频时基、AI 双入口、插件安全和跨平台发布均需 ADR。
