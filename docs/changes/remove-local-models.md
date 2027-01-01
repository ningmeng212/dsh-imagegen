# 移除本地模型功能

- 移除 ComfyUI 与本地 Stable Diffusion WebUI 引擎、模型检测/协议判断、设置页相关表单、ComfyUI 工作流库与其本地存储，仅保留在线 API 渠道。
- 移除相关模块与测试：`src/comfyui.ts`、`src/client/comfy-workflow-library.ts`、对应单元测试；引擎不再识别 `sdwebui` / `comfyui` 协议与本地地址。
- 分享包与模板包不再包含 ComfyUI 工作流；v3 分享包仍可校验并迁移为 v4，旧 `comfyWorkflows` 字段在迁移后丢弃。模板市场移除工作流分类与预览。
- 旧 profile 兼容：`src/index.ts` 保留旧频道字段的 schema 占位值以便旧配置仍能加载，但 `normalizeChannels` 会直接丢弃 `sdwebui` / `comfyui` 渠道，不再显示或执行。
- 文档与三语文案同步清理，README 改为仅在线渠道说明。
- 回滚：恢复被删除的本地引擎/工作流库文件与设置项即可；升级后旧本地渠道不会自动复活，需要用户重新配置。
