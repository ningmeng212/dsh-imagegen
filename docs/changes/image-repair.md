# 图片修复

- 改动：新增 `src/client/repair.ts`（`inpaint` / `watermark` / `old-photo` 三套预设与默认提示词）、`src/client/RepairDialog.tsx` 及样式；`ImageGenPanel.tsx` 图片右键菜单加入「修复画面」，面板用 `pendingMaskOpenRef` 在切换到图生图后自动打开 `MaskEditor`。
- 行为：局部重绘、去水印使用遮罩编辑并自动填入对应提示词；老照片修复直接整图进入编辑页并填入修复提示词。
- 数据/回滚：不新增服务端接口、不迁移数据；仍复用 `continueEditing` 的图生图流程。回滚只需删除新增文件、菜单项/面板状态引回以及三语 `repair.*` 文案。
- 测试：新增 `scripts/repair.test.mjs` 并加入 `test:unit`。
