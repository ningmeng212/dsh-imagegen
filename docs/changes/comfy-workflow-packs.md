# ComfyUI 工作流模板包

- 改动：新增本地 ComfyUI 工作流库（`src/client/comfy-workflow-library.ts`），支持在渠道编辑器中保存/载入/删除自定义工作流模板；分享包升级到 v3，新增 `comfyWorkflows` 字段，旧 v1/v2 包继续可导入并标记迁移来源；模板市场新增「ComfyUI 工作流合集」和 workflow-only 模板包导入；分享面板可在导出/导入预览中统计工作流数量。
- 数据：仅浏览器 localStorage 新增 `dsh-imagegen.comfy-workflows.v1`，不影响已有生图历史、图库和服务端设置。分享包 v3 不兼容旧版本插件导入时会提示校验/格式错误；旧 v1/v2 包在 v3 中自动迁移。
- 回滚：删除工作流库模块和新 UI 字段，将分享包版本回退到 v2 并移除 `comfyWorkflows` 相关类型/文案/测试即可；已保存的本地工作流 key 可保留或手动清理，不影响原有数据。
