# 本地 ComfyUI 渠道

- 改动：新增 `src/comfyui.ts`（URL 归一化、尺寸映射、基础 txt2img 工作流、history 解析）与 `scripts/engine-comfyui.test.mjs`；`src/protocol.ts` 增加 `comfyui` 协议与本地/URL 识别；`src/engine.ts` 实现 `/prompt` 提交、`/history/{id}` 轮询、`/view` 下载；`src/prompt-enhancer.ts` 通过 `/object_info/CheckpointLoaderSimple` 发现 checkpoints；`src/edit-reference-policy.ts` 明确仅文生图；设置页/文案/Agent 配置同步支持该协议。
- 兼容：现有 `sdwebui`/OpenAI/Gemini 行为不变；ComfyUI 无需 API Key，自动识别 localhost:8188 或 `/prompt`、`/view`、`/history` 地址；仅支持基础 txt2img 工作流，图生图/遮罩会按 edit 参考图上限拒绝。
- 回滚：删除新增模块与测试，并回退 `protocol.ts`/`engine.ts`/`prompt-enhancer.ts` 等协议分支即可；不涉及数据迁移。
