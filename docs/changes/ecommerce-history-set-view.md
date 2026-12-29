# 修复电商套图历史整套查看

- 问题：电商套图每个项目按 6 条历史记录保存，历史卡片把 6 张套图误判为 6 个「版本」；点版本入口时只把单条记录传给历史查看逻辑，导致旧套图只显示一张，看起来像无法查看整套。
- 修复：新增 `src/client/ecommerce-history.ts`，`historyGroupHasVersions` 让 `project` 组不再显示版本列表；`fullEcommerceProjectGroup` 在打开任意一条电商记录时，从当前历史中找齐同 `projectId` 的全部记录，恢复整套 6 张图；历史卡片新增「查看整套」快捷按钮。
- 涉及文件：`ImageGenPanel.tsx`、`history` 三语文案、`src/client/ecommerce-history.ts`、`scripts/ecommerce-history.test.mjs`、`package.json`。
- 不改旧数据格式，不需要迁移；已有历史记录按 `projectId` 自动兼容。
- 回滚：还原上述代码与文案即可。
