# 可保存自动化流水线

- 改动：新增 `src/client/pipeline.ts`（流水线配方类型、本地存储、校验与「生成→抠图去背景→加水印」编排）、`src/client/PipelineDialog.tsx` 与 `pipeline-dialog.module.css`；`ImageGenPanel.tsx` 在命令面板和提示词工具栏加入「流水线」入口，按当前模型/尺寸/清晰度/数量/质量档位与提示词保存配方；三语文案同步；新增 `scripts/pipeline.test.mjs`。
- 执行方式：每条配方保存为本地 `localStorage`（key `dsh-imagegen:pipelines`，最多 20 条），运行时用当前主线的 `/api/dsh-imagegen/generate` 生成一次，再在浏览器本地依次执行已选的本地抠图与文字水印，结果可逐张下载。取消/编辑不涉及服务端存储；流水线只支持文生图，不保存参考图/遮罩。
- 失败处理：去背景未检测到可去除背景时保留原图并提示数量；生成或处理错误在弹窗内显示。不修改 engine/routes。
- 回滚：删除上述新增模块/面板入口/文案/测试脚本项即可；不迁移或改动历史、图库、设置数据；已保存在浏览器本地的流水线配方可手动清 localStorage。
