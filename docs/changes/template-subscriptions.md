# 模板包订阅与更新中心

- 改动：新增 `src/client/template-subscriptions.ts`（浏览器本地订阅列表、最近检查/导入校验和、离线缓存和错误状态的纯函数与 localStorage 读写）；`TemplateMarketDialog.tsx` 在链接区新增「订阅」按钮和「远程模板源」列表，支持检查更新、应用缓存、移除订阅；新增 `scripts/template-subscription.test.mjs` 并加入 `test:unit`。
- 行为：订阅最多 20 个 http(s) 链接；订阅时先保存来源并下载校验，状态分为未检查 / 已是最新 / 有更新 / 检查失败；检查成功时只更新缓存和状态，点击应用时才按现有冲突策略导入配方、品牌套件和角色卡；检查失败保留旧缓存，离线仍可用「应用缓存」导入。未新增宿主接口，订阅列表与缓存只在浏览器本地保存。
- 数据与风险：清空浏览器站点数据会丢失订阅和离线缓存；URL 长度、http(s)、禁止内嵌凭据、校验和和包大小沿用 `share-bundle.ts` 的现有保护。
- 回滚：删除 `template-subscriptions.ts`、对应测试、订阅相关 UI/文案和 `package.json` 的测试项即可；不改动已有模板、配方或本机图库。
