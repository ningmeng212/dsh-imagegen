# AI 图片质检（发布 1.78.0）

- 模型：`src/image-inspector.ts` 定义检查模式、提示词与回答解析（JSON / 代码块 / 纯文本兜底）；`src/skill-runner.ts` 通过宿主视觉模型执行，结果归一化为 `quality / verdict / issues / ocrText / summary`。
- 路由：`POST /api/dsh-imagegen/image/inspect`（`INSPECT_API`）。接受 `dataUrl`（≤12MB）或 `galleryId`，`mode` 为 `quality | ocr | both`，可带 `prompt` 与 `language`；无视觉模型时返回 `inspect-unavailable`。
- 客户端：图片操作菜单与图库卡片提供「质检」入口；`ImageInspectDialog` 支持模式切换、重跑、复制 OCR 文本与报告 JSON。结果仅保存在当前会话内存。
- 测试：`scripts/image-inspector.test.mjs` 覆盖解析、提示词与路由成功/失败/图库路径。
