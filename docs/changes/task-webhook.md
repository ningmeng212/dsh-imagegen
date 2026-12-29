# 生成完成 Webhook 通知

- 改动：新增 `src/webhook.ts`（载荷构造、HMAC-SHA256 签名、10 秒超时 POST 投递），`src/protocol.ts` 新增 `WEBHOOK_API.test`；`src/task-queue.ts` 把 `taskId` 传给运行回调；`src/generation-runtime.ts` 在任务成功/失败时投递事件（取消不通知）；`src/index.ts` 新增设置字段与 host 端解析；`src/routes.ts` 新增 `POST /api/dsh-imagegen/webhook/test`；设置卡新增开关、URL、签名密钥与「发送测试请求」按钮，三语文案同步。
- 载荷：`event`（`generation.completed` / `generation.failed` / `webhook.test`）、`id`、`createdAt`、`status`、`taskId`、`model`、`prompt`（最多 1000 字）、`mode`、`size`、`quality`、`count`、`durationMs`、`error`（最多 500 字）；不包含图片字节。配置密钥时带 `x-imagegen-signature: sha256=<hex>`。
- 回滚：关闭设置中的开关或删除上述模块/字段即可；不改动历史与图库数据，也不需要迁移。
