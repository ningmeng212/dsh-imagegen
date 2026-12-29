# 移除语音输入

- 按用户要求移除提示词输入框的语音听写入口。
- 删除 `src/client/voice-input.ts` 及其测试；移除 `ImageGenPanel.tsx` 的语音状态、识别回调与麦克风按钮；清理三语 `voice.*` 文案、`.voiceButton` 样式和 `package.json` 测试项。
- 不涉及数据迁移；已有提示词、历史记录和设置保持不变。回滚可恢复上述文件与按钮。
