# ZiMotion Prompt & Creation Cookbook

下文的长片、CLI 和协议片段含未来设想。运行请用[当前命令](../../README.md)与[分镜 Schema](../../packages/application/src/creative-v1.schema.json)。创作先写主形、情绪和主动作，再明确可见标题、阅读区、时长和不能改的事实。至少两个方向各出一张实图，按[评审卡](13-ART-DIRECTION.md)筛选。

## 通用创作任务

> 请把我的需求做成可修改的 ZiMotion 程序。先保留我的文案和不可改的事实。选择适合内容的场景结构与视觉方法，公开常改参数，在一份工程里定义我需要的输出。若没有合适的模板，从 program 或 page 起步。完成后给我实际预览、源程序、输出清单和已验证的范围。如果是改稿，请保留原件，指出代码变化，复核相同帧和相邻镜头。

[从命令到程序](14-PROGRAM-AUTHORING.md)列出当前可用的源文件修改、批量生产和诊断入口。[AI 编程与审阅](17-ASSISTED-AUTHORING.md)演示通过本机 SDK 类型编写新程序，选择能够发送的源码并在执行前比较改动。

## 1. 提示词结构

建议 Prompt Planner 将用户需求整理成以下字段：

- Topic：主题。
- Audience：受众。
- Goal：传播目标。
- Duration：时长。
- Aspect Ratio：画幅。
- Resolution / FPS。
- Style：视觉风格。
- Narrative：叙事结构。
- Voiceover：旁白。
- Captions：字幕。
- Music：音乐气质。
- Assets：素材要求。
- Restrictions：限制。
- Deliverables：输出物。

## 2. 示例提示词：科技宣传片

```text
制作一段 30 秒的人工智能基础设施宣传片。
横屏 16:9，1080p，30 FPS。
采用深色科技未来风格，蓝紫色主调。
开场用粒子聚合形成标题，中段展示旋转的 3D 地球、
数据链路和芯片结构，随后用动态数据图表展示产品能力。
结尾出现品牌标题和简短 CTA。
节奏先克制、后加速、最后收束。
加入中文旁白、同步字幕和低频电子氛围音乐。
保持排版克制，避免过多无意义 HUD。
输出可编辑 ZiMotion 工程和 MP4。
```

## 3. 示例提示词：动态文字

```text
制作 20 秒动态文字短片，主题为“创造未来”。
采用现代极简风格，黑白为主，少量红色强调。
中文标题需要准确断行，标点不能悬空。
前半段逐词出现，中段强调关键词，最后文字变形成品牌符号。
不要每个字都使用相同弹跳效果。
```

## 4. 示例提示词：知识科普

```text
制作 45 秒关于神经网络推理流程的科普视频。
使用清晰的信息图风格。
通过流程节点、数据流、指标卡和简化图表解释：
输入、预处理、模型计算、输出。
每个镜头只解释一个核心概念。
所有图表必须使用提供的数据，不得虚构数值。
需要中文旁白、字幕和来源说明。
```

## 5. 示例提示词：动态漫画

```text
将给定的漫画分镜制作成 30 秒动态漫画。
保持角色外观、服装、发色和场景连续一致。
对话气泡不得遮挡人物面部或重要动作。
使用轻微视差、镜头推进、速度线和冲击帧。
不要随意改变原始剧情和台词。
输出每个镜头的预览和完整工程。
```

## 6. TypeScript API 概念示例

以下为 API 设计目标，最终签名以正式 SDK 类型为准：

```ts
import {
  defineProject,
  defineScene,
  Text,
  Shape,
  animate,
  sequence,
  parallel
} from "zimotion";

export default defineProject({
  width: 1920,
  height: 1080,
  fps: { numerator: 30, denominator: 1 },
  scenes: [
    defineScene({
      id: "intro",
      durationFrames: 150,
      background: "#070B16",
      children: [
        Text({
          content: "THE FUTURE",
          fontSize: 120,
          color: "#FFFFFF",
          animation: animate({
            property: "opacity",
            from: 0,
            to: 1,
            startFrame: 0,
            durationFrames: 40,
            easing: "ease-out"
          })
        }),
        Shape({
          type: "circle",
          width: 420,
          height: 420,
          fill: "#55B7FF"
        })
      ]
    })
  ]
});
```

## 7. HTML/CSS 概念示例

HTML Scene 通过 ZiMotion Frame Bridge 取得当前帧：

```html
<div class="scene">
  <h1 class="title">THE FUTURE</h1>
</div>

<style>
.scene {
  width: 1920px;
  height: 1080px;
  display: grid;
  place-items: center;
  background: #070b16;
}

.title {
  color: white;
  font-size: 120px;
  opacity: var(--zimotion-opacity, 0);
  transform: translateY(var(--zimotion-y, 40px));
}
</style>

<script>
  // API 为设计示意；正式 API 以 HTML Bridge 规范为准。
  const bridge = window.zimotion;

  bridge.onFrame(({ frame }) => {
    const p = Math.max(0, Math.min(1, frame / 45));
    document.documentElement.style.setProperty(
      "--zimotion-opacity",
      String(p)
    );
    document.documentElement.style.setProperty(
      "--zimotion-y",
      `${40 * (1 - p)}px`
    );
  });
</script>
```

正式实现必须确保 onFrame 回调由 ZiMotion 显式触发，不能由实时动画时钟触发。

## 8. CLI 工作流

### 初始化
```bash
zimotion init my-video
```

### 检查
```bash
zimotion check ./my-video.zim --json
```

### 预览
```bash
zimotion preview ./my-video.zim --quality draft
```

### 渲染
```bash
zimotion render ./my-video.zim --quality final
```

### 快照
```bash
zimotion snapshot ./my-video.zim --frames 0,30,60,120
```

### 质量检查
```bash
zimotion review ./my-video.zim --json
```

### 提示词创建
```bash
zimotion create \
  --prompt "制作30秒科技宣传片" \
  --style cinematic-tech \
  --ratio 16:9
```

### 编辑
```bash
zimotion edit ./my-video.zim \
  --prompt "只修改第三个镜头，将地球改为近景"
```

## 9. Creative Brief 示例

```json
{
  "topic": "AI infrastructure",
  "audience": "technology decision makers",
  "goal": "product awareness",
  "durationSeconds": 30,
  "aspectRatio": "16:9",
  "fps": 30,
  "style": "cinematic-tech",
  "language": "zh-CN",
  "voiceover": true,
  "captions": true,
  "musicMood": "cinematic-electronic",
  "deliverables": ["project", "mp4", "storyboard", "quality-report"]
}
```

## 10. Storyboard JSON 概念

```json
{
  "title": "AI Infrastructure",
  "shots": [
    {
      "id": "shot-01",
      "startFrame": 0,
      "endFrame": 120,
      "visual": "particles form the title",
      "camera": "slow push-in",
      "text": "THE NEXT ERA",
      "transitionOut": "particle-dissolve"
    },
    {
      "id": "shot-02",
      "startFrame": 120,
      "endFrame": 270,
      "visual": "earth with illuminated data routes",
      "camera": "orbit",
      "voiceover": "智能基础设施正在改变世界"
    }
  ]
}
```

## 11. Agent 工作流建议

1. 读取工程和用户约束。
2. 先给 Creative Brief 和 Storyboard。
3. 创建工程。
4. 使用现有组件优先。
5. 运行静态检查。
6. 生成关键帧墙。
7. 观察实际画面，而不只读代码。
8. 对具体 Scene/Shot 做修改。
9. 重新运行检查。
10. 正式渲染并核验文件。
11. 交付源工程、视频、分镜和报告。
