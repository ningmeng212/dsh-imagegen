# 表格批量出图（CSV / TSV）

- 生图面板提示词操作区新增「表格批量」按钮（命令面板也可打开）。
- 支持读取 `.csv` / `.tsv` / `.txt` 或直接粘贴，表头可识别 `prompt / size / quality / n / model` 及中文别名（提示词、画幅、清晰度、张数、模型），无表头时按 `prompt,size,quality,n,model` 顺序解析。
- 单次最多 32 行、总输出不超过 32 张；每行可覆盖画幅、清晰度、数量与模型，输入内容支持引号转义和换行。
- 新增 `src/client/batch-import.ts` 解析器、`BatchImportDialog.tsx` 对话框与 `scripts/batch-import.test.mjs` 单元测试。
