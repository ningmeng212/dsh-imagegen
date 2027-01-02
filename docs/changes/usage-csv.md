# 用量统计导出 CSV（发布 1.81.0）

- `src/client/cost-estimate.ts` 新增 `usageCsv(rows, prices, period, currency)`：输出 `period,model,runs,images,unit_price,estimated_cost,currency` 表头与各模型行；模型名含逗号、引号或换行时按 CSV 规则转义；未设单价的模型留空单价与估算成本。
- `UsageCostDialog` 顶部工具栏新增「导出 CSV」按钮，通过共享 `downloadBlob` 下载带 UTF-8 BOM 的 `dsh-imagegen-usage-<期间>.csv`，空数据时禁用。
- 文案：新增 `usage.exportCsv` 三语。
- 测试：`scripts/cost-estimate.test.mjs` 覆盖 CSV 转义与未定价模型；`scripts/gallery-batch-ocr.test.mjs` 覆盖对话框接线。
