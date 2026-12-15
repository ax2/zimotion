# M3 表现力验收

这些程序验证渲染器和创作服务的能力。新选题可以从[空白程序](../../docs/design/14-PROGRAM-AUTHORING.md)开始，无需继承这里的代码。

以下回放验证在一个指定镜头加入新模块时，改稿可以保留原件，并能用同一参数检查相邻镜头。需要已构建的 SDK 和受控 Chromium，使用未占用的输出目录。

```sh
pnpm zimotion create output/accept --title 万物有声 --style tide
node examples/m3/revise-tide.mjs output/accept/tide/project.zim output/revision.zim
pnpm zimotion review output/accept/tide/project.zim output/revision.zim output/delta --shot shot-2 --variant landscape --frame 89 --frame 90 --frame 150 --frame 190 --frame 239 --frame 240
pnpm zimotion quality output/revision.zim output/seek --variant portrait --verify-seek --frame 150 --frame 190
```

检查 `review` 的实际差异与前后镜头，逐帧检查 `quality` 联系表。回放由本地脚本提交已经审查的源码，将 [golden-koi.ts](golden-koi.ts) 写入工程副本。它不会请求模型，不计入模型成功率或受众偏好。

[Refraction](refraction.zim/README.md) 单独验证长镜头、材质和光照。
