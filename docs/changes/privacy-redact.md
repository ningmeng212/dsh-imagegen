# 隐私打码（发布 1.80.0）

- 模型：`src/client/redact-edit.ts` 定义遮挡样式（马赛克、模糊、纯色）与归一化区域；`normalizeRedactRect` 把任意方向拖拽得到的框选收拢到 0–1 坐标，过小或非有限值返回空；`redactPixelRect` 把区域映射为像素矩形；`applyRedaction` 在 2D canvas 上按样式应用遮挡，马赛克走缩略再放大，模糊使用 `ctx.filter`，纯色填充 `#111111`。
- 客户端：`RedactDialog` 在图片上按住拖动即可添加遮挡区域，可切换样式、撤销上一个、清空全部；本地处理不调用上游模型、不消耗额度；结果可下载、保存到相册或加入画廊。入口位于图片右键菜单、灯箱工具栏与图库卡片（`data-redact`、`data-gallery-redact`）。
- 限制：图片加载上限 2048px；输出统一 PNG；遮挡为像素级覆盖，不提供面部自动识别。
- 测试：`scripts/redact-edit.test.mjs` 覆盖样式目录、三语 locale 键、拖拽归一化、像素映射边界以及马赛克/模糊尺寸下限。
