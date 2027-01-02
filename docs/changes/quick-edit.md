# 快速编辑（发布 1.79.0）

- 模型：`src/client/quick-edit.ts` 定义 9 种本地预设（原图、黑白、复古、暖色、冷色、鲜艳、明亮、柔焦、像素化）、旋转/水平翻转/垂直翻转状态与尺寸规划；`applyQuickEdit` 在 2D canvas 上执行旋转、翻转与滤镜，像素化通过缩略再放大实现，不调用上游模型、不消耗额度。
- 客户端：`QuickEditDialog` 支持加载中/处理中/错误提示、原图对比、重置、下载、保存相册与加入画廊。入口位于图片右键菜单、灯箱工具栏与图库卡片（`data-quick-edit`、`data-gallery-quick-edit`）。
- 说明：图片加载上限 2048px；输出统一 PNG；加入画廊复用 `addToGallery`。
- 测试：`scripts/quick-edit.test.mjs` 覆盖滤镜目录、三语 locale 键、旋转状态与输出尺寸规划。
