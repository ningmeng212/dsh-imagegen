# 远程邀请设备控制

- 改动：设备新增 `pausedAt`；宿主 `updateRemoteDevice` 支持暂停/恢复与单设备 `dailyQuota`/`totalQuota` 覆盖（0 清除覆盖，恢复继承邀请默认值）；暂停设备立即失效，恢复后可继续使用原 cookie。
- 路由：新增 owner 接口 `REMOTE_INVITE_API.device` 与 manage 接口 `REMOTE_INVITE_API.manageDevice`；权限仍为 owner 或 `manage` scope，manage 操作把操作者设备名写入审计。
- UI：`RemoteInvitePanel` 设备行新增暂停/恢复、限额编辑与状态徽章；邀请门户管理设备列表同步增加暂停/恢复/限额入口；CSV 导出新增 `paused` 状态；三语文案补齐。
- 审计：新增 `device-paused`、`device-resumed`、`device-updated`，只记录设备名/操作者，不写令牌。
- 回滚：移除设备控制路由/UI 与 `pausedAt` 字段即可；旧数据无 `pausedAt` 时默认视为未暂停，不影响已有邀请与设备。
