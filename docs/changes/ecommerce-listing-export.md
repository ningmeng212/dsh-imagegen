# 电商上架清单导出

- 改动：新增 `src/client/ecommerce-manifest.ts`，为电商套图生成逐张图片的上架清单行（文件名、商品名、平台、语言、目标尺寸、槽位、模型、提示词、状态与合规警告），并导出 CSV（UTF-8 BOM）与增强版 JSON manifest（`manifestVersion: 2`）。
- 合规检查（纯本地）：商品名缺失、无图片、目标尺寸与平台推荐尺寸不一致、图片实际宽高比与目标比例不一致；结果区显示提示数量，导出文件内逐行带警告。
- UI：套图结果头部新增「导出上架清单」CSV 按钮；原「导出清单」JSON 升级为包含 `rows` / `compliance` / 图片尺寸元数据的 manifest。
- 命名：`dsh-listing-<商品或项目 slug>-<YYYY-MM-DD>.csv` / `dsh-product-set-<slug>-<日期>.json`。
- 回滚：删除 `src/client/ecommerce-manifest.ts`、对应测试、面板按钮/导入、CSS 与三语文案即可；无服务端存储变更。
