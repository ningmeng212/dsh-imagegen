# 多轮对话修图

- 新增 `src/client/multiturn-edit.ts`（纯逻辑）与 `MultiTurnEditDialog.tsx` / CSS：从图片右键菜单打开「多轮对话修图」，在当前图片上连续输入修改指令，每轮只把最新图片与本次指令发送给编辑接口；最多保留 12 轮，超限后需关闭重开。
- 请求由 `buildMultiTurnRequest` 构造：`mode: 'edit'`、`n: 1`、`noCache: true`，携带最新图片 data URL、当前模型/画幅/清晰度/细节与可选质量档位，延续 `parentId`/`parentImageIndex`（历史可用时）；自动路由开启时传 `autoRoute`。
- 状态仅保留在弹窗内：不写 localStorage、不上传旧轮次、不额外持久化任何内容；生成结果仍按现有宿主流程写入历史。弹窗展示每轮图片与指令，可下载最新图，支持 Ctrl/Cmd+Enter 发送。
- 图片数据读取：已有 `b64` 直接使用；历史/画廊仅提供 URL 时在弹窗内同源拉取并转成 data URL，失败会显示可读错误。
- 三语文案新增 `multiturn.*`；单测 `scripts/multiturn-edit.test.mjs` 覆盖请求构造、可选字段省略、指令校验与 12 轮上限。
- 回滚：移除菜单项/弹窗/模块/文案与测试脚本项即可；无服务端或存储改动。
