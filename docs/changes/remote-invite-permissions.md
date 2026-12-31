# 远程邀请细粒度权限、审计与批量下载

- 权限：`RemoteInviteScope` 增加 `manage`。`manage` 可浏览画廊、生成图片（与 `generate` 同等限制）并在邀请门户管理邀请码/设备；`generate` 仍不能管理。
- 审计：`remote-invites.json` 增加有界审计列表（最近 300 条），记录创建/兑换/撤销邀请、撤销设备；不记录邀请码、令牌或哈希。拥有者设置面板与 `manage` 门户都能查看。
- 批量下载：邀请门户新增「下载全部（ZIP）」，服务端按白名单投影画廊图片并复用 `zip-store` 的 stored ZIP，支持读/生成权限，不暴露原始路径或提示词。
- 管理门户：`manage` 设备可在门户创建邀请（名称/权限/有效期/使用次数）、撤销邀请或设备、查看审计；所有接口匿名但必须通过设备 cookie + `manage` 授权，并沿用 Host/Origin 与 trusted-host 校验。
- 隐私：管理接口只返回现有 `inviteOverview` 投影；审计事件只保存名称/ID/动作/时间，不保存凭据。新增门户路由仍会经过 `inviteAccessAllowed` 的跨站检查。
- 回滚：移除 `manage` scope、审计字段与门户路由/按钮即可；旧 `remote-invites.json` 缺少 `audit` 时按空列表读取，不需要迁移。
