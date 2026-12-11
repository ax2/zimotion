# ADR-020 · 本地开发者入口与离线预览

2026-12-11 · Accepted for M1 · ZM-116、117、119，由公共 SDK 负责人维护。

开发者应能在任意工作目录创建 TS 或 HTML 工程，检查作者输入、查看切镜、导出 PNG、取得经过核验的 MP4，再交付可编辑的源工程。入口为构建后的本地 CLI `zimotion` 及 Node 应用服务 `v1`。本阶段从仓库或 WorkBuddy 快照运行。公开 npm 分发属于 M6。

- `init <目录> [--template mixed|html|typescript]` 在新目录或空目录创建可编辑工程。默认 Mixed 在第 24 帧从 TS 切到 HTML。`check <工程> [--target video|image] [--frame N ...]` 验证模型、编译和素材摘要，视频目标额外检查编码尺寸。指定帧时再经正式浏览器检查画面能否生成。报告列出实际检查的范围。
- `preview <工程> <输出目录> [--frame N ... | --all]` 在独立目录生成离线 HTML、帧 PNG 和定位数据。默认取每个镜头的首末帧，支持选择指定帧及全帧逐帧预览。页面只读取已采集的图像与镜头数据。无需预览服务器。`snapshot <工程> <图片.png> [--frame N]` 使用相同的正式渲染器。
- `render <工程> <输出目录> [--workers 1|2] [--frames-only] [--wait]` 与 `jobs status|cancel|resume|wait <作业目录>` 复用 ADR-019。默认提交后返回，加 `--wait` 则等待终态。视频路径和核验流信息来自成功的作业结果。
- `export <工程> <新目录> [--include 相对文件 ...]` 按加载器实际使用的原始字节写出清单、场景、传递模块及声明素材，保留 TS 源码与文件布局。常规许可证文件随对应目录交付，其他作者文档可显式加入。仅发布可重新加载的工程。创建与导出保留已有用户文件。
- CLI 默认输出一条 JSON。成功写 stdout，使用 `schemaVersion: 1`；错误写 stderr，含稳定诊断代码、操作、位置、原因与修复提示。退出码 0 表示操作成功，2 表示命令参数错误，1 表示工程、运行或输出错误。作业状态沿用已有 v1 Schema。保留旧命令的既有输出。

验收从引擎目录外执行。移动导出工程并移走原件，再核对源码编辑、依赖、许可证和视频。用浏览器操作离线预览，比较切镜两侧预览、单帧 PNG 与正式序列；覆盖损坏素材、缺失文件、编码尺寸、已有目的地、无 Key 和 JSON 退出码。全量艺术质量评审及 AI 修复分别进入 M3、M4。

`inspect` 提供指定帧的镜头和图层数据，`cover` 使用静态 PNG 路径。CLI 从命令参数 Schema 读取位置参数、可选项及取值范围，Node 作者直接导入 v1 应用服务。动态 HTML 依赖在实际采样到引用它的帧时检查。[请求 Schema](../../packages/application/src/authoring-v1.schema.json) · [服务与类型](../../packages/application/src/v1.ts)
