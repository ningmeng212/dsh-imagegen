# 自动隐私打码（AI 识别区域）

## 改动

- **识别模块**：新增纯模块 `src/privacy-detect.ts`，模型返回人脸、证件、车牌、敏感文字等归一化 0–1 区域；解析严格 JSON、代码块 JSON、数组和 Gemini 风格 `box_2d` 等格式，自动裁剪边界、过滤过小/无效框、扩展微小框到最小尺寸、去除重叠框并限制最多 40 个区域。
- **宿主识别**：`SkillRunner` 新增 `detectPrivacy()`，调用「提示词增强 / 视觉模型」渠道完成单次视觉识别；新增路由 `POST /api/dsh-imagegen/image/privacy-detect`，支持 `dataUrl` 或 `galleryId`，限制 12MB 图片，并按语言返回提示词。
- **自动打码入口**：`RedactDialog` 新增「AI 自动打码」按钮，识别后自动生成可继续拖拽/删除的遮挡框，仍使用本地马赛克、模糊或纯色处理；失败或未发现区域时给出明确提示。
- **客户端接口**：`ImageGenApi.detectPrivacy()`；新增三语文案 `redact.auto*`。

## 文件

- 新增 `src/privacy-detect.ts`、`scripts/privacy-detect.test.mjs`
- 更新 `src/routes.ts`、`src/skill-runner.ts`、`src/protocol.ts`、`src/client/api.ts`、`src/client/RedactDialog.tsx`、`src/client/ImageGenPanel.tsx`、`src/client/locales.ts`

## 说明

- 自动识别依赖用户已配置的视觉模型渠道，需要该渠道具备图片理解能力；识别只返回建议框，原有本地打码逻辑不变。
