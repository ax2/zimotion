# ADR-018 · 按帧复用的动画组合

2026-12-11 · Accepted for M1 · ZM-106，关联 ZM-105、110、111。FrameClock 负责人维护时间语义，公共 SDK 负责人维护作者接口。

《字有回声》的 HTML 文字与 Canvas 印纹需要共用入场节奏、停顿和强调。采用独立的 v1 动画文档，作者可直接传入对象，或把 JSON 作为带内容摘要的工程素材。HTML 模块和 TypeScript 场景都从同一版本的 SDK 导入 `compileMotion`。JSON 模块由既有资源清单声明，载入时验证摘要；工程 Schema 沿用现行版本。

- 文档包含 `schemaVersion: 1` 与非空 `tracks`。轨道有唯一的 `id`、一个 `clip`，可选 `startFrame`、`count` 与 `staggerFrames`，默认依次为 0、1、0。各轨并行，第 i 个实例的起点为轨道起点加 i 倍错开帧数。返回对象提供总帧数和 `sample(id, frame, instance = 0)`，按需读取数值。
- 标量片段包括 `keyframes`、`hold`、`sequence`、`repeat`、`reverse`。关键帧沿用 Core 的 easing 和插值；最后一个关键帧也占一帧。停顿占指定帧数，串行拼接完整的半开区间，重复按有限次数取模，倒放读取 `时长 - 1 - 局部帧`。相邻片段可以在边界跳变。轨道开始前保持首值，终止后保持末值。
- 仅接受安全整数帧，拒绝负时间、空组合、未知轨道、实例越界与总时长溢出。编译后独立于输入对象和前一次采样。Spring、路径及形变属于独立求值器，后续根据作品需求验证。
- 验收覆盖组合边界、乱序访问、跨接口同帧像素、单独 HTML 工程、声明源文件的类型检查与失效后的诊断。使用同一份文档实际渲染横、竖屏基准工程，并验证从本机 WorkBuddy 快照调用。

浏览器和内存编译器都支持 `import score from "./score.json" with { type: "json" }`。文件须在素材清单中声明为 `application/json`。Chromium 的连接策略为快照中具体的 JSON 文件 URL 开放读取，路由从已校验的内存字节响应。编译器从相同字节推导 TypeScript 类型，`compileMotion` 再校验动画语义。[动画 Schema](../../packages/core/src/motion-v1.schema.json) · [示例参数](../../examples/m1/echo.zim/assets/motion.json)
