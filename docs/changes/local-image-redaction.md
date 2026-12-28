# 本地隐私打码

- 改动：新增 `src/client/image-redaction.ts`（纯像素 `redactPixels` + 浏览器 canvas 入口 `redactImageWithMask`），图片右键菜单新增「隐私打码」，复用 `MaskEditor` 涂抹要隐藏的区域，确认后在本地按块平均像素（马赛克）并打开预览，可继续复制/下载。
- UI：`MaskEditor` 增加可选的 `title`/`hint`/`applyLabel`，原有参考图遮罩编辑保持默认文案；`locales.ts` 新增三语 `redact.*`。
- 隐私/网络：像素与遮罩都在浏览器本地处理，不调用宿主接口、不上传图片或遮罩；生成结果仅作为临时预览，不写入历史或图库。
- 回滚：删除 `image-redaction.ts`/测试与右键菜单项、MaskEditor 可选 props、`redact.*` 文案及测试脚本项即可；不影响原有数据。
