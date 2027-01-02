# 图库批量 AI 取字（发布 1.81.0）

- 客户端：图库多选工具栏在「AI 整理」旁新增「AI 取字」按钮。点击后逐张调用视觉模型（`INSPECT_API`，`mode: 'ocr'`）识别选中图库条目的文字，并通过 `GALLERY_API.ocr` 写回条目，过程中显示进度 `识别文字 n/N…`。
- 交互：取字期间与「AI 整理」、添加标签互斥；全部完成后提示识别数量，部分失败时提示成功与失败数，全部失败则显示错误信息。
- 文案：新增 `gallery.ocrSelected`、`gallery.ocrRunning`、`gallery.ocrDone`、`gallery.ocrPartial`、`gallery.ocrFailedWith`、`gallery.ocrHint` 三语文案。
- 测试：`scripts/gallery-batch-ocr.test.mjs` 覆盖三语文案与面板/API 接线检查。
