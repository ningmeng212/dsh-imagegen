# 移除 Webhook 功能

- 删除 `src/webhook.ts` 与 `scripts/webhook.test.mjs`；移除 `WEBHOOK_API` 测试路由及宿主生成完成/失败时的出站 Webhook 投递。
- 移除设置 schema 与界面中的 `webhookEnabled` / `webhookUrl` / `webhookSecret` 字段及中 / 英 / 俄文案；删除 `docs/changes/task-webhook.md`。
- 现有设置文档里遗留的三个 webhook 字段不再被读取，保存设置时会随 schema 清理；无需数据迁移，不影响生图、队列、流水线与 API 网关等其它功能。
