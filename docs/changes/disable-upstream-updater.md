# 禁用上游自动更新

## 目标
这个仓库是 `dsh-imagegen` 的本地二开版本，但内置更新器仍指向上游 `dickpy/dsh-imagegen` 的 GitHub Release。用户点击“在线更新”时，上游包会覆盖本地二开代码。本次直接关闭内置在线更新，避免误覆盖。

## 范围
- 不做自有 Release 源；后续如建立自有发版流水线，再替换更新源。
- 客户端保留更新检查代码，但宿主固定返回“无更新”，不再访问 GitHub API，也不会显示更新按钮。
- 如果仍有旧页面或脚本直接调用 `UPDATE_API.apply`，宿主会明确拒绝，绝不会调用宿主插件管理器安装上游包。

## 改动文件
- `src/updater.ts`：增加 `UPDATES_ENABLED = false` 与禁用提示；`checkForUpdate` 在禁用时返回当前版本、无更新；`installUpdate` 直接拒绝。
- `src/routes.ts`：更新 apply 路由在禁用时返回 `updates-disabled`，不执行安装。
- `src/index.ts`：导出禁用开关，便于宿主/脚本检查。
- 新增 `scripts/updater-disabled.test.mjs` 并加入 `test:unit`，验证不发起网络请求、不调用宿主安装器。
- 三语文案与 settings/change 文档说明。

## 数据迁移与回滚
- 无数据迁移；不改用户数据、渠道、历史或画廊。
- 回滚：恢复本次提交即可重新启用上游更新；或后续用自有更新源替换 `UPSTREAM_RELEASES_URL` 与 tarball 地址。

## 验证
`pnpm typecheck`、`pnpm test:unit`、`pnpm build`、完整 `pnpm test`；本地重载后确认面板不再出现上游版本更新入口。
