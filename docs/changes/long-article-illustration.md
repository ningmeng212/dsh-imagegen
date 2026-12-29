# 长文配图

- 改动：新增 `src/client/long-article.ts`（`planArticle`/`regenerateSectionPrompt`：按 Markdown 标题或段落拆分长文、最多 12 节、20000 字上限）、`LongArticleDialog.tsx`（输入/上传文章 → 勾选章节 → 逐节生成 → 单张或 ZIP 下载）及样式；`locales.ts` 增加三语 `longArticle.*`；`ImageGenPanel.tsx` 增加命令面板项、提示词下方按钮与弹窗；`package.json` 增加 `scripts/long-article.test.mjs`。
- 数据：不新增或迁移服务端数据；章节、提示词和本次生成结果仅保存在弹窗内存中，不自动写入历史/图库。生成沿用当前面板选中的模型、渠道、尺寸、质量、参数等请求配置。
- 回滚：删除新增模块/测试/文案与面板入口即可，不影响原有数据。

验证：`node --test scripts/long-article.test.mjs`、`pnpm typecheck` 通过。
