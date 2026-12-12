# ADR-025 · 本地画面质量检查

2026-12-12 · ZM-212、408、409、411 · 本地实现

quality <project> <output> [--frame N ...] 和 zimotion_quality 使用 v1 服务。复用 ADR-024 的采样和正式预览，逐张解码 PNG，报告近黑、近白、纯色以及同镜头连续采样相同。输出可定位镜头、帧、图片和度量的 JSON，保留离线预览。提示供复核，允许有意的黑场、定格及纯色设计。无模型和网络调用。

## 检测规则

在正式预览回调中逐帧使用 pngjs 7.0.0 解码引擎生成的 PNG。该库和开发用 @types/pngjs 6.0.5 使用 MIT 许可。解码后保留统计量和 RGBA SHA-256，按帧释放引用。输出目录中的 quality.json 包含 schemaVersion、frames、chromium、warnings、工程尺寸与时基、shots、thresholds 和 samples。

- 全透明像素占比至少 99.5% 时标记 transparent。其他像素按 RGB 通道值判定，三个通道均不超过 8 或均不低于 247 的像素达到整帧 99.5% 时分别标记 near_black 或 near_white。剩余完全同色帧标记 solid_color。
- 同镜头相邻两个样本 RGBA 摘要一致时附加 repeated_sample。重复采样不代表中间每帧都相同，循环动画也可能触发。帧号从零开始，镜头区间左闭右开。
- 镜头开始、中点和最后一帧与追加采样合并排序，最多 48 个帧位。MCP 单次允许显式追加 24 帧。问题帧保留在离线预览中。未检测文字溢出、风格或声音。
