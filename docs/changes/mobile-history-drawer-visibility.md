# 手机端历史侧栏入口可见性修复

- 问题：v1.45.0 仅在 `sidebarHistoryHost === null` 时显示「历史侧栏」按钮；但手机宿主可能已经创建隐藏的 sidebar host，导致按钮被误隐藏。
- 改动：`ImageGenPanel.tsx` 增加窄屏媒体查询（与移动端 CSS 相同的 900px / 横屏低高度断点），`historyDrawerAvailable = sidebarHistoryHost === null || narrowSidebarViewport`；抽屉打开时不再把 `historyPanel` 重复 portal 到隐藏宿主，关闭后恢复原逻辑。
- 测试：`scripts/mobile-layout.test.mjs` 增加窄屏可用与 portal 不重复断言。
- 影响：只改客户端显示逻辑，不涉及数据或服务端接口；桌面宽屏有宿主侧栏时行为保持不变。
- 回滚：恢复按钮条件为 `sidebarHistoryHost === null`、恢复 portal 与抽屉条件即可。
