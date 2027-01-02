# 图库 OCR 文本保存与搜索（发布 1.80.0）

- 协议：`HistoryEntry` 与 `HistoryEntryInput` 增加可选 `ocrText`；`GALLERY_API.ocr`（`POST /api/dsh-imagegen/gallery/ocr`）；`GALLERY_OCR_TEXT_LIMIT = 4000`。
- 存储：`src/gallery-store.ts` 增加 `normalizedOcrText`（折叠空白、去首尾空白、截断到 4000 字，空值视为清除）与 `updateGalleryOcr`（不存在条目抛 `gallery-entry-missing`）；新追加图库条目也可携带 `ocrText`。
- 客户端：AI 质检对话框识别出文字后，若目标来自图库，会显示「存入图库搜索」按钮，调用 `api.gallerySetOcr` 保存 OCR 文本；图库搜索现在同时匹配提示词、模型、标签与 OCR 文字。
- 路由：`POST /api/dsh-imagegen/gallery/ocr` 接收 `{ id, text }`，空文本用于清除；缺 id 或 text 返回 `bad-request`。
- 测试：`scripts/gallery-ocr.test.mjs` 覆盖文本归一化/截断、持久化、清除、条目缺失与路由成功/失败响应。
