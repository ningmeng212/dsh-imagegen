# 演示模式（Demo Mode）

- 改动：新增 `src/client/demo-images.ts`（本地 SVG 演示图渲染、尺寸/提示词换行/XML 转义）、`src/client/DemoImagesDialog.tsx` 与样式模块；`ImageGenPanel` 增加命令面板项、提示词下方「演示」按钮和弹窗挂载；`locales.ts` 增加三语 `demo.*` 文案。
- 行为：演示图完全在浏览器本地生成，不调用上游 API、不消耗额度、不写入历史或图库；可调整提示词与数量（1–4）、按当前尺寸预览、下载或复制，图像带「本地演示」标识。
- 回滚：删除新增模块/面板入口/三语文案与 `scripts/demo-images.test.mjs`、`package.json` 测试项即可；不涉及数据迁移或宿主接口。
