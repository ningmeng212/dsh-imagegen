# 资源分享包导出与导入

- 改动：新增 `src/client/share-bundle.ts`（JSON 资源包 schema/构建/解析/配方导入规划/角色卡合并）与 `src/client/ShareBundlePanel.tsx`、`src/client/share-bundle-panel.module.css`；设置页「存储治理」区域新增「分享资源包」面板；三语文案与 `scripts/share-bundle.test.mjs` 同步加入。
- 数据：资源包含已保存的提示词配方（保留参考图 data URL）、浏览器本地的品牌套件和角色卡；schema 固定为 `dsh-imagegen-share-bundle` v1，单包最大 32,000,000 字符，配方/品牌套件/角色卡分别限制 100/20/20。
- 导入规则：已有 id 的配方更新；新配方交给宿主重新分配 id；同内容配方按签名查重跳过；无效条目逐项跳过并统计；品牌套件按 id 合并，角色卡按 id 合并、按更新时间排序。不涉及 host 存储迁移，不新增后端路由。
- 回滚：删除新增文件、设置页引用、三语文案和测试脚本项即可；已有配方/品牌套件/角色卡不会被修改，导入行为可回滚到旧版插件。
