# 离线自动暂停队列

- 改动：新增纯逻辑模块 `src/client/online-status.ts`（`offlineQueueAction(online, paused, autoPaused)` 与 `isOnlineSnapshot`）。
- 行为：活跃的生图面板监听浏览器 `online` / `offline` 事件；断网时若队列未暂停，宿主调用 `taskPause` 自动暂停，并记住这是面板自动暂停的；恢复联网后仅当队列仍处于自动暂停状态时才 `taskResume` 自动继续。用户手动暂停/继续会清除自动暂停标记，不会被误恢复。
- 界面：断网时面板顶部显示提示条 `data-offline-banner`（三语 `offline.queueBanner`），联网后自动消失。样式在 `src/client/panel.module.css` 的 `.offlineBanner`。
- 数据：仅调用既有宿主队列接口，不新增路由或存储；轮询收到的 `paused=false` 会清除自动暂停标记。
- 回滚：删除 `online-status.ts`、ImageGenPanel 中 `browserOnline` / `autoPausedQueueRef` 状态与两段 effect、离线提示条、`.offlineBanner`、三语文案与 `scripts/offline-queue.test.mjs` 即可。
