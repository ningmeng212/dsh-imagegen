# 提示词版本收藏与置顶

- 改动：提示词版本新增收藏（置顶）能力。`src/protocol.ts` 的 `PromptVersion.favorite` 与 `PROMPT_HISTORY_API.favorite`；`src/prompt-history-store.ts` 新增 `setPromptFavorite`，列表排序把收藏项固定在最前，超过 `PROMPT_HISTORY_LIMIT` 裁剪时始终保留收藏项。
- 接口：`POST /api/dsh-imagegen/prompt-versions/favorite` 接收 `{ id, favorite }`，返回更新后的版本列表；无效参数返回 `prompt-version-invalid`；保留原有 list/add/remove/clear 行为。
- 界面：提示词编辑器的「版本历史」列表里，每条提示词新增星标按钮切换收藏；收藏项显示「已置顶」并排在列表顶部。中文/英文/俄文新增对应文案。
- 数据：只增加可选布尔字段 `favorite`，旧 `prompts.json` 无需迁移；取消收藏时删除该字段。
- 回滚：回滚版本仍能读取带 `favorite` 的 `prompts.json`（未知字段被忽略）；仅丢失收藏排序与保留行为。
