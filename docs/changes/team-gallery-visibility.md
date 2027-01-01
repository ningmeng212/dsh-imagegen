# 团队共享图库可见性与受邀生成审计

- 改动：图库条目新增可选 `guestVisible` 字段（缺省为可见）。`src/gallery-store.ts` 新增 `updateGalleryVisibility(id, visible)`，持久化到图库索引，隐藏时只存 `guestVisible: false`，重新显示时删除该字段；不存在的 id 返回 `gallery-entry-missing`。
- 门户过滤：`src/routes.ts` 的 `portalGallery` 跳过 `guestVisible === false` 的条目，隐藏条目不会进入受邀访客的会话图库、ZIP 下载或受邀图片路由。
- 接口与界面：`GALLERY_API.visibility`（`POST /api/dsh-imagegen/gallery/visibility`，body `{ id, visible }`）仅本机/trusted-host 可调用，写入审计 `gallery.visibility`；图库卡片新增「对访客隐藏 / 对访客可见」按钮（三语文案）。
- 受邀生成审计：受邀门户生成成功写入 `invite.generate`，失败写入带 `failed=` 的记录，actor 为 `guest`，详情只包含设备名、模型、数量和错误摘要，不记录提示词或图片内容。
- 回滚：移除 `guestVisible` 字段、`updateGalleryVisibility`、路由/UI/文案与测试即可；已写入的 `guestVisible: false` 会在回滚后因字段不被识别而视为普通条目，不会丢图。
