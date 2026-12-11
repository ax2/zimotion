# 静海着陆点

45 秒纪录片样片，以 1969 年阿波罗 11 号的静海着陆点为主线。工程为 1920×1080、30 fps、1350 帧，含可编辑中文字幕。将工程副本的宽高改为 1080×1920，可生成重排后的竖版。

| 工程时间 | 镜头 | 画面 |
|---|---|---|
| 0–5 秒 | overview | 真实月面色图投影到圆盘，标出鹰号着陆点。 |
| 5–13 秒 | region | 以等距圆柱投影推进到静海西南缘，保留经纬网和现代着陆坐标。 |
| 13–21 秒 | photos | 月壤实验靴印、小西撞击坑两张历史照片依次出现，镜头平移放大，照片编号留在画面内。 |
| 21–30 秒 | traverse | 科学报告原图与可见步行段描线并列 UTC 任务时间线。 |
| 30–39 秒 | facts | 全景站距离、撞击坑直径、返回样品量。 |
| 39–45 秒 | sources | 返回地球的日期和来源字幕。 |

字幕通过 `assets/record.json` 中的 `cues` 按工程帧调度，范围为 `[startFrame, endFrame)`。本版输出为带内嵌字幕的无声 MP4，音轨及配音同步在 M3 中验收。

片头用近景和远景两组轨道线、金色边光、紫蓝环境光和固定种子微粒构建景深。光影与轨道为片头视觉设计，后续地图独立显示原始资料。轨道效果由帧号直接求值，`scenes/orbit.ts` 负责绘制。数据卡随进场短暂扫描高光，再停在易读状态。

## 预览、导图和成片

在已安装依赖和 Chromium 并完成 `pnpm build` 的 ZiMotion 目录执行。MP4 使用支持 libx264 的 FFmpeg。

```sh
pnpm zimotion export examples/m1/tranquility.zim output/tranquility-source.zim --include README.md
pnpm zimotion check output/tranquility-source.zim --frame 389 --frame 390
pnpm zimotion preview output/tranquility-source.zim output/tranquility-review --frame 105 --frame 331 --frame 450 --frame 559 --frame 862 --frame 1102 --frame 1270
pnpm zimotion snapshot output/tranquility-source.zim output/tranquility-map.png --frame 862
pnpm zimotion render output/tranquility-source.zim output/tranquility-jobs --workers 2 --wait
```

预览返回离线页面路径，视频成功后返回 `output.video` 和 `output.stream`。修改导出副本的 `assets/record.json` 后，更新 `assets/manifest.json` 中 `id` 为 `facts` 的 SHA-256，再渲染。测试时可临时更改 `site.lon`，比较第 380 帧的标记。归档原版使用 NASA 公布的坐标。新增字幕用字须检查字体子集覆盖。

## 资料与授权

- **坐标与时间。** 鹰号坐标采用 LRO 成像测得的月球 ME/PA DE421 系统，经纬度保留四位小数显示。事件按 UTC 分钟显示，时间数据中的秒位为格式占位。着陆时刻按任务记录的分钟位取值。阿姆斯特朗踏上月面的 UTC 日期为 7 月 21 日。[NASA 坐标表](https://nssdc.gsfc.nasa.gov/planetary/lunar/lunar_sites.html) · [NASA 任务摘要](https://nssdc.gsfc.nasa.gov/planetary/lunar/apollo11info.html) · [月球活动时间表](https://www.nasa.gov/wp-content/uploads/static/history/ap11ann/ap11events.html)
- **路径与尺度。** 月面步行图取自 SP-214 图 3-16（印刷页 52，PDF 第 60 页）。素材为 Poppler 渲染的原始报告页。橙线沿出版图中通向东侧的可见路段描绘，图框外的全景站用原图标注的约 60 米说明。横版裁切重点区域，10 米比例条按原图尺度换算。撞击坑直径约 33 米，任务带回约 21.7 千克样品。[NASA SP-214](https://ntrs.nasa.gov/api/citations/19700000726/downloads/19700000726.pdf#page=60) · [NASA 样品统计](https://science.nasa.gov/wp-content/uploads/2023/09/Apollo11AnniversaryLitho_updated.pdf)
- **底图。** NASA Scientific Visualization Studio 的 `lroc_color_2k.jpg` 源自 LROC WAC 和 LOLA。圆盘为以东经 12° 为中心、纬度 0° 的正射投影，采用示意照明，画面展示现代月面底图。[NASA SVS 影像说明](https://svs.gsfc.nasa.gov/4720/)
- **历史照片。** AS11-40-5878 为 NASA／埃德温·奥尔德林的月壤实验靴印。AS11-40-5954 为 NASA／尼尔·阿姆斯特朗在小西撞击坑边拍摄，项目内 JPEG 由 JSC 原始扫描等比缩小。素材清单记录原始照片和报告的摘要。[NASA 靴印照片](https://science.nasa.gov/resource/apollo-11-bootprint/) · [NASA JSC 照片档案](https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?frame=5954&mission=AS11&roll=40) · [公版记录](https://www.dvidshub.net/image/859951/apollo-11-mission-image-lunar-surface-and-horizon)
- **使用条款。** NASA 资料用于注明来源的教育与资讯样片。工程代码和自有文案按 MIT 发布，外部素材按各自授权使用。内置 Noto Sans SC 2.04 字体子集，原始字体摘要见素材清单。[NASA 媒体条款](https://www.nasa.gov/nasa-brand-center/images-and-media/) · [字体授权](assets/OFL.txt)
