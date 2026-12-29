# 静态作品集导出

- 改动：新增 `src/client/portfolio.ts`（纯函数生成自包含 HTML、manifest 与安全文件名）、`scripts/portfolio.test.mjs`、`src/client/PortfolioDialog.tsx` 与 `portfolio-dialog.module.css`；`ImageGenPanel.tsx` 在图库批量选择栏加入「导出作品集」并挂载弹窗；`src/client/locales.ts` 新增三语 `portfolio.*` 文案；`package.json` 的 `test:unit` 加入作品集测试。
- 行为：在图库勾选条目 → 批量栏点「导出作品集」→ 可设置标题/副标题/主题（画廊/杂志/暗色）、是否显示提示词与模型 → 打包为 `index.html`、`images/`、`portfolio.json`、`README.txt` 的 ZIP。页面不依赖插件或网络，内联主题样式和灯箱脚本，图片按序号与条目 id 命名；超出 200 张时拒绝导出并提示。
- 安全/隐私：页面与元数据全部在本机浏览器生成；提示词在关闭显示时不会出现在 HTML、alt 或 manifest；所有动态文本经过 HTML 转义，图片地址使用受控文件名，不把远程 URL 写入页面；包内不新增服务端接口或数据迁移。
- 回滚：删除 `portfolio.ts`、`PortfolioDialog.tsx`、`portfolio-dialog.module.css`、测试与文档，撤销 `ImageGenPanel.tsx` 的导入/状态/按钮/弹窗、`locales.ts` 的 `portfolio.*` 与 `package.json` 的测试脚本项即可；无持久化数据。
