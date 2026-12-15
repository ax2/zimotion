# ADR-034 · 把用户素材加入独立工程

2026-12-15 · ZM-206、220、310、311、402 · 扩展应用 v1，复用 ADR-015、019、022、031 和 033。现有资源清单的字段及工程版本保持不变。

## 需求

录音、图片、字体和结构化数据都需要来源、许可和摘要。作者应能选择本地素材，拿到可直接引用的工程路径，在副本中编写场景。外部 Agent 可以在同一个工作区完成，避免模型手算摘要或复制二进制。声音的剪辑和视觉的布局留给程序决定。

## 接口和边界

- `importAsset(project,input,destination,options)`、`asset <project> <input> <destination> --id NAME --source TEXT --license TEXT [--license-file TEXTFILE] [--convert] [--base-sha256 HASH]`、`zimotion_asset` 共用同一服务。使用用户指定的本地文件。MCP 对所有路径执行相同的工作区和链接检查。无网络、下载和模型调用。
- 先获取工程的依赖与版本。若提供了版本号，拒绝过期变更。只允许便携 ID 和受支持的文件名后缀。将内容写入新工程的 `assets/<id>.<ext>` 和清单，拒绝已用 ID、路径或覆盖原工程。返回相对路径、素材与输入摘要、大小、格式和可用的采样信息。`source` 返回清单元数据，禁止借此读取任意二进制或私人文件。来源和许可由用户提供，导入不推定发布权。若附带 UTF-8 的 txt 或 md 许可正文（最多 256 KiB），将素材与原始正文放在同一独立子目录，路径分别为 `assets/<id>/<id>.<ext>` 和 `assets/<id>/LICENSE.txt`，沿用目录导出的随附许可规则。
- 支持 PNG、JPEG、静态 WebP、WOFF/WOFF2、TTF/OTF、JSON、48 kHz PCM16 单双声道 WAV。检验容器标识、JSON 语法或 PCM 约束，具体解码与字体加载在真实场景中检查。不接受动画图片作为新导入的单帧素材。JS、CSS 继续走受控的代码和资源声明流程。
- 可显式指定 `convert` 让本地 FFmpeg 将 WAV、MP3、FLAC 转为双声道 48 kHz PCM16 WAV。输入限固定解复用格式和本地临时文件，禁止联网，去掉附带图片、章节与元数据，输出再走 WAV 校验，计算转换后的摘要。无转换时无需 FFmpeg。素材单文件和转换结果上限为 256 MiB，超出时在外部切片后分别导入。使用临时文件并在异常和取消后清理。不在正式渲染阶段隐式转换。
- 音频返回 `samples` 和当前工程从帧 0 能完整放下的 `frames`。任意其他起点按实际采样边界计算。图片和字体供 TypeScript、HTML、CSS 或 WebGL 引用。已有项目的媒体类型兼容性不受新导入命令的支持列表影响。

## 逐帧使用

`/@zimotion/v1/media.js` 公开 `loadImage(path)`、`loadFont(path, family, descriptors?)` 和 `paintImage(ctx, image, box, options?)`。输入使用资源清单的相对路径。浏览器只访问本地工程映射，等待解码和字体加载后绘制。采用场景内的一次性 Promise 复用，不跨项目缓存。绘制时使用 ADR-030 的 contain/cover 几何，在目标框内裁切并恢复调用者的画布状态。时间和画幅仍由场景控制。

## 验收

通过本地 CLI/MCP 导入有权使用的静帧、字体、数据和录音，保存原工程，改稿引用新路径并生成真正的像素或声音。核对不同机器上的改名导出、摘要变化、越界路径、格式错误、覆盖冲突、缺少许可、版本冲突和转换失败。

[PNG 动画控制块](https://www.w3.org/TR/png-3/#acTL-chunk) · [WebP 容器](https://developers.google.com/speed/webp/docs/riff_container) · [FFmpeg 协议限制](https://ffmpeg.org/ffmpeg-protocols.html)
