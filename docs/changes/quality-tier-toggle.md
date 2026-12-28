# 质量档位开关

- 改动：`src/client/generation-settings.ts` 新增 `qualityTierEnabled`（默认关闭）；`src/client/ImageGenPanel.tsx` 在模型支持原生档位时显示「已开启/已关闭」开关，关闭时隐藏档位选项且不发送 `qualityTier`，恢复旧请求行为。
- 范围：普通生成、图生图、提示词矩阵、电商套图、历史重跑和电商重生成都遵循开关；关闭时删除已保存请求里的 `qualityTier`。
- 持久化：开关记在浏览器 `dsh-imagegen:generation-settings`，旧记录没有该字段时默认关闭；无需数据迁移。
- 回滚：移除开关字段、面板状态与请求条件判断即可；已有历史记录不受影响。
