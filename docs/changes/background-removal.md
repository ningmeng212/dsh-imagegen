# 图片结果一键移除背景

- 改动：新增 `src/client/background-removal.ts`，复用已有 `src/client/image-ops.ts` 的 `autoRemoveBackground` 在浏览器本地抠图，生成透明 PNG；`ImageGenPanel.tsx` 图片右键菜单加入「移除背景（透明 PNG）」。
- 行为：处理在浏览器本地完成，不上传、不调用上游；结果显示在现有预览中，可复制或下载为 PNG。没有检测到可移除背景时提示并保留原图。处理期间菜单项禁用。
- 数据/回滚：不写入历史/图库，不新增服务端接口与迁移；回滚删除 helper、菜单项、文案与测试项即可。
- 测试：新增 `scripts/background-removal.test.mjs`（阈值与无效值守卫）；原有 `autoRemoveBackground` 的浏览器覆盖仍由 smoke 测试执行。
