# 任务队列持久化与重启恢复

- 改动：新增 `src/task-queue-store.ts`，把队列中的 `queued` / `running` 任务（不含图片结果）以原子写入方式保存到 `imageDataRoot()/task-queue.json`；`GenerationTaskQueue` 增加 `restore()` 与持久化回调，状态变化、暂停/恢复与队列提升时自动保存。
- 恢复规则：宿主启动时读取快照，去重并按 `createdAt` 还原任务 ID 与 FIFO 顺序，全部重新置为 `queued` 后按并发限制自动补跑；暂停状态一并恢复，暂停中的队列不会在重启后自动启动。
- 限制与安全：只持久化活动任务，终态结果仍从历史记录读取；单文件上限 100 个任务 / 64 MiB，损坏文件或非法条目会被跳过而不影响启动；文件权限 0600，原子替换写入。
- 覆盖范围：浏览器断开不影响宿主队列；插件重载/宿主重启时恢复未完成任务；短时上游网络抖动仍由引擎的瞬时重试处理。
- 回滚：删除 `src/task-queue-store.ts`、对应测试与 `task-queue.ts` 的持久化/恢复分支、`generation-runtime.ts` 构造参数及 `index.ts` 启动调用即可；`task-queue.json` 为附加文件，不影响历史/图库数据。
