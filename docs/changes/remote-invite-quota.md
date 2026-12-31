# 远程邀请配额与模型限制

- 改动：邀请创建新增“每日生成上限（UTC）”和“允许的模型”；邀请兑换时复制到设备记录。每天 UTC 0 点重置额度。
- 执行：生成前通过 `reserveRemoteDeviceQuota` 串行原子预占；上游失败时 `refundRemoteDeviceQuota` 退回；超限返回 429 `quota-exceeded`；模型不在允许列表返回 403 `model-not-allowed`。
- 会话：门户 `/invite/session` 只返回允许的模型，并携带设备 `dailyQuota`、`remainingToday` 和 `models`；管理端列表同步显示配额/今日使用/模型限制。
- UI：`RemoteInvitePanel` 和管理门户表单增加配额与模型输入；三语 `remoteInvites.*` 文案已补充。
- 兼容：未设置 `dailyQuota` 或值为 0 表示不限；未设置 `models` 表示全部模型；旧邀请/设备记录可正常读取。
- 测试：`scripts/remote-invites.test.mjs` 覆盖继承、预占、退回、UTC 跨日；`scripts/remote-invites-route.test.mjs` 覆盖配额 429、上游失败退回和模型 403；新增 `scripts/invite-portal.test.mjs` 校验门户脚本语法与控件。
- 回滚：撤销本分支并删除新增选项/字段即可；不涉及数据迁移。
