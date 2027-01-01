# 远程邀请门户支持图生图

- 改动：邀请门户的生成表单新增可选的「参考图」上传（选择图片后进入图生图模式，可移除后回到文生图）。`src/invite-portal.ts` 在浏览器端读取参考图，超过 3.5MB 或长边超过 2048px 时按长边 2048 压缩为 JPEG；输出超过 10MB 时提示。
- 接口：`POST /api/dsh-imagegen/invite/generate` 新增可选 `mode: 'edit'`、`image`（参考图 data URL）和 `refName`；请求体上限从 256KB 提高到 24MB。`GET /api/dsh-imagegen/invite/session` 新增 `editModels`，列出当前邀请允许且渠道支持图生图的模型，界面据此提示模型是否支持。
- 校验：仅 `generate`/`manage` 权限可调用；缺少参考图返回 `edit-image-missing`；渠道/模型不支持图生图（如 GLM-Image）返回 `edit-unsupported`；参考图格式或大小不合规返回 `edit-image-invalid`/`edit-image-too-large`。未选择参考图时仍按文生图处理，请求体中的图片字段会被忽略，且不传递 `channelId` 等宿主字段。
- 配额：图生图与文生图共用现有的每日/总次数配额与限流；校验失败在扣减配额前拦截。审计日志对图生图记录 `mode=edit`。
- 测试：`scripts/invite-portal.test.mjs`、`scripts/remote-invites-route.test.mjs` 覆盖门户控件与解析、`editModels`、图生图请求、缺少参考图、模型不支持、参考图格式无效等路径。
