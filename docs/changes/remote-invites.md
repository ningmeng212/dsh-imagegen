# 远程访问细粒度邀请

- 改动：在「设置 → 生图配置 → 远程访问与邀请」新增邀请管理面板；支持创建一次性/限次邀请码，选择只读或可生成权限、有效期与使用次数；可查看邀请与设备状态并分别撤销。
- 门户：新增匿名 `/api/dsh-imagegen/invite` 页面，受邀设备输入邀请码后建立 HttpOnly、SameSite=Strict 的设备 cookie；只读设备可看画廊并下载，生成设备可调用受限文生图接口（固定参数、无参考图、无缓存、每设备每分钟最多 6 次）。
- 权限边界：邀请门户只在 profile `remoteAccess: trusted-host`（本机 loopback 预览除外）下开放，并额外检查 Host/Origin 与 `sec-fetch-site`；原有设置、Agent、技能、历史管理等路由继续走宿主认证，不向匿名用户开放。磁盘只保存邀请码与设备 token 的 SHA-256 摘要，数据文件位于 `$DSH_HOME/dsh-imagegen/remote-invites.json`。
- 回滚：删除 `src/remote-invites.ts`、`src/invite-portal.ts`、客户端 `RemoteInvitePanel` 与对应路由/协议/locale 项即可；不改动已有历史、图库或 profile 的 `remoteAccess` 策略。门户停止使用后可直接撤销全部邀请与设备。
