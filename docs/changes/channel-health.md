# 渠道健康监控（发布 1.79.0）

- 模型：`src/channel-health.ts` 的 `ChannelHealthStore` 在内存中维护每个渠道最近 50 次生成的成功与否、耗时、最近错误和最近 20 次结果；`snapshot(channelIds)` 按当前渠道顺序返回汇总（成功率、平均耗时、最近耗时/时间/错误、recent 数组）。
- 运行时：`ImageGenerationRuntime` 新增 `health` 字段，仅统计真正访问上游的生成（缓存命中不计），用户取消不计失败；成功/失败都会记录耗时。
- 路由：`GET /api/dsh-imagegen/channel-health`（`CHANNEL_HEALTH_API`）返回当前渠道及所有历史渠道的汇总。
- 客户端：`ChannelHealthPanel` 嵌入设置卡「渠道」分组，可手动刷新，显示成功率、平均耗时、统计次数、最近结果点阵与最近错误；文案支持中 / 英 / 俄。
- 说明：统计仅保存在宿主内存，重启或插件重载后清空，不写盘、不上传。
- 测试：`scripts/channel-health.test.mjs` 覆盖汇总、窗口裁剪、错误截断、顺序与运行时/路由集成。
