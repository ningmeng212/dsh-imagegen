# ComfyUI 自定义工作流模板

- 改动：`src/comfyui.ts` 新增 `COMFYUI_WORKFLOW_PLACEHOLDERS` 与 `renderComfyUiWorkflow()`，把渠道级 API 格式工作流 JSON 中的 `{{model}}`、`{{prompt}}`、`{{negative}}`、`{{width}}`、`{{height}}`、`{{seed}}`、`{{steps}}`、`{{cfg}}`、`{{sampler}}`、`{{scheduler}}` 占位符替换为本次请求值；数字占位符在完整字段中保持数字。
- 数据/配置：`ChannelConfig`、配置 schema、`ChannelDraft` 和设置表单增加可选 `comfyWorkflow` 字段；保存时保留，进入运行时透传到 ComfyUI 引擎，并参与缓存键计算。
- 引擎：`requestOneComfyUiImage` 在 `comfyWorkflow` 非空时使用自定义模板，留空时继续使用原有基础 txt2img 工作流；模板 JSON 无效时返回 `invalid-comfyui-workflow` 错误。
- 界面：设置 → 渠道编辑中，协议为本地 ComfyUI 时显示「自定义 ComfyUI 工作流（JSON）」折叠区，带 JSON 校验与占位符说明；三语文案已补充。
- 测试：`scripts/engine-comfyui.test.mjs` 新增占位符渲染、静态工作流、非法 JSON、端到端提交测试。
- 回滚：删除 `comfyWorkflow` 相关字段与设置区、移除 `renderComfyUiWorkflow` 分支即可；未改动数据存储格式，旧配置忽略该字段。
