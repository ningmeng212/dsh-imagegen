# Fal.ai / Stability AI 原生渠道

- 新增 `fal` 与 `stability` 两种渠道协议：`src/protocol.ts` 扩展 `ChannelProtocol`、自动识别 `fal.run` 与 `api.stability.ai`；`src/index.ts` 设置 schema 同步。
- 新增 `src/native-providers.ts`：Fal 同步 `/fal-ai/...` 文生图与 `/image-to-image` 图生图；Stability `/v2beta/stable-image/generate/{ultra|core|sd3}`，SD3.5 支持图生图。`src/engine.ts` 统一接入遮罩校验、超时、重试、并发生成和错误归一化；`src/image-gen-error.ts` 让两个模块共用错误类型。
- 模型目录 `src/model-catalog.ts` 标记 Fal / Stability 家族与编辑能力；`src/edit-reference-policy.ts` 限制单参考图；`src/presets.ts` 增加两个渠道预设。
- 设置 UI：协议下拉新增 Fal / Stability，原生渠道隐藏不支持的模型探测与 OpenAI 专用参数；提示词增强渠道选择排除原生渠道并给出说明。
- 数据：不迁移任何本地数据；渠道配置只新增可选协议值，旧配置继续按自动协议读取。
- 回滚：移除新协议、预设、native provider、相关测试和文案即可；不影响已保存的生成结果或历史记录。
