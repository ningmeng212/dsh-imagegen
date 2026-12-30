# 自定义模板包导入 / 导出

- 改动：`src/client/share-template-market.ts` 增加自定义模板分类和「从分享包生成模板」逻辑；`src/client/TemplateMarketDialog.tsx` 增加导入本机 `.json` 分享包、通过 URL 导入分享包，以及把本机配方 / 品牌套件 / 角色卡导出为分享包；`src/client/template-market-dialog.module.css` 增加工具行、URL 输入行和提示样式；`src/client/locales.ts` 补三语文案。
- 复用：模板包导入直接调用现有分享包校验、冲突策略和资源保存逻辑，不新增宿主接口；导出使用现有配方接口与本地品牌套件 / 角色卡。
- 数据：仍只保存在浏览器本地；导入同 id 资源按既有策略跳过，不覆盖用户修改；导出后生成 `dsh-imagegen-template-<checksum8>.json`。
- 回滚：回退本分支文件即可，无服务端数据和存储格式变化。
- 验证：`pnpm typecheck`、`scripts/share-template-market.test.mjs`（含自定义模板包用例）、`scripts/share-bundle.test.mjs`、`scripts/engine-comfyui.test.mjs`。
