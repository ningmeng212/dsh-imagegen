# 多轮修图分支与轮次 ZIP

- 改动：多轮对话修图支持从任意旧轮次继续编辑并保留兄弟分支；弹窗新增分支选择器，可切换不同分支末梢；每个旧轮次提供“从这轮继续”按钮。
- 数据：`MultiTurnRound` 增加可选 `parentId`；新增 `multiTurnPath`、`appendMultiTurnBranch`、`multiTurnLeaves` 纯函数；保留 12 轮深度上限，不把轮次写入宿主或 localStorage。
- 导出：新增“下载轮次 ZIP”，把当前分支的轮次按 `turn-01.png` 等命名打包为 ZIP，使用现有 `createZipStore`/`downloadBlob`。
- 文案/样式：新增三语 `multiturn.branch*`、`multiturn.downloadZip`、`multiturn.zipFailed`；弹窗增加分支行、旧轮次操作按钮和当前轮次高亮。
- 测试：`scripts/multiturn-edit.test.mjs` 新增分支路径、兄弟分支保留、叶子切换、缺失父节点、深度上限测试；现有请求/指令/轮次测试保持。
- 回滚：删除新增 helper/UI/文案与测试即可；不影响既有历史或生成请求。
