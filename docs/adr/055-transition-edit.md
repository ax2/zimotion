# ADR-055 · 给已有工程修改转场

2026-12-15 · ZM-346、347。Application 负责本地工作流，CLI 和 MCP 共用 [authoring v1](../../packages/application/src/authoring-v1.schema.json)。依赖 [镜头转场](054-shot-transitions.md)和既有源码快照。

`setShotTransition(project,destination,options)`、CLI `transition` 和 MCP `zimotion_transition` 使用同一个本地服务。必填 `shot`、`kind`。六类入口需要 `frames`，接受核心的 `tail`、`easing`、`angle`、`feather`。CLI 使用十进制弧度和 0–1 软边比例。删除用 `kind: "cut"`，此时不接受动画参数。重复设置会替换该处声明，其余切点不变。返回前后声明、影响区间、源尾帧策略与检查建议。拒绝无变化的请求。

可选 `baseSha256` 锁定所有输入字节。只读一次源码树，在内存中检查新清单，按现有导出路径将依赖与清单写入新目录。v1 通过现有的 `upgradeProject` 在副本内迁移。v2 保留用户未修改的字段及省略值。该操作不启动渲染器，不运行用户程序，不联网。旧版软件不能读取新增字段，保留原工程和现有硬切行为。

测试包括参数类型和组合、单次发布、摘要不一致、目的地冲突、MCP 根目录边界、旧版工程迁移、相邻切点编辑、静态对比及真实声画。
