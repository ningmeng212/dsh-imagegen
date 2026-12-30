# ComfyUI 图生图与内置工作流预设

- 改动：`src/comfyui.ts` 新增 `buildComfyUiImg2ImgWorkflow`、`{{image}}`/`{{denoise}}` 占位符与 `COMFYUI_WORKFLOW_PRESETS`（文生图、图生图、高清放大三个可编辑模板）；`src/engine.ts` 图生图先把单张参考图上传到 ComfyUI `/upload/image`，再提交基础 img2img 或自定义工作流；`src/edit-reference-policy.ts` 允许 ComfyUI 单参考图编辑；设置页 ComfyUI 工作流区域新增预设下拉与三语文案。
- 行为：图生图遮罩仍不支持（引擎会返回 `mask-unsupported`）；图生图默认 denoise 0.65，自定义模板可用 `{{denoise}}` 控制，高清放大预设为 0.35；文生图流程与已有自定义工作流不变。
- 数据：无迁移。自定义工作流仍保存在渠道 `comfyWorkflow`，预设只是把模板填入编辑框，需点击「应用工作流」才保存。
- 回滚：还原本分支提交即可；已保存的渠道配置和自定义工作流不受影响。
