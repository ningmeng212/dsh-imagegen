# 团队审计日志

- 改动：新增 `src/audit-log.ts`（数据目录下 `audit.json`，`{version:1, events:[...]}`，最新在前，最多 1000 条，详情截断 500 字；损坏或旧格式文件安全回退）；`src/protocol.ts` 新增 `AUDIT_API`（list/clear）、`AuditActor`（local/remote/gateway/guest/agent）与 `AuditEvent`。
- 记录点（`src/routes.ts`，所有写入都由 `audit()` 兜底不阻塞业务）：设置保存 `settings.mutate`（只记 ops 数量）、备份恢复 `backup.restore`（来源+文件名）、邀请创建/撤销、网关密钥创建/撤销、历史与画廊删除/清空（id 或数量）、图床发布/撤销（令牌与字节数）、网关图片生成成功/失败（密钥名、模型与错误码，actor=gateway）。不记录提示词、密钥、图片字节或图片标题。
- 读取与清理：`AUDIT_API.list`（支持 limit，返回最新在前）、`AUDIT_API.clear`（清空后追加一条 `audit.clear` 记录移除数量）；两者都只允许本机或已授权的远程访问。数据文件位于 `~/.dsh/dsh-imagegen/audit.json`。
- UI：设置 → 生图配置新增「操作审计日志」面板（`src/client/AuditLogPanel.tsx`）：按操作/来源筛选、刷新、导出 JSON（走 `downloadBlob`，手机上保存到 Download/DSH-Go）、清空（带确认）；三语新增 `audit.*` 文案；`storage-usage.module.css` 新增筛选样式；`src/client/api.ts` 新增 `auditList(limit?)`、`auditClear()`。
- 测试：`scripts/audit-log.test.mjs`（追加/排序/limit、详情截断与未知 actor 回退、1000 条上限淘汰最旧、清空计数、坏文件与旧数组格式兼容）；`scripts/audit-route.test.mjs`（构建产物路由：发布/撤销图床、清空历史与画廊后审计条目顺序与详情、标题不入日志、limit、清空记录 audit.clear、非本机拒绝）。
- 回滚：删除新增模块、路由、面板、文案与测试项即可；`audit.json` 可手动删除，不影响历史、图库等数据；各钩子被移除后行为恢复原有。
