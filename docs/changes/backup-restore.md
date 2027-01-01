# 数据备份、迁移与恢复

## 改动

- 新增 `src/backup.ts`：流式生成 ZIP（stored 条目，不经过浏览器），文件名 `dsh-imagegen-backup-<UTC>.zip`（元数据版为 `dsh-imagegen-meta-...zip`）；包含清单 `.dsh-imagegen-backup.json`。默认写入手机下载目录 `Download/DSH-Go`，不可用时写到数据目录下的 `backups/`。
- 排除项：`api-keys.json`（渠道密钥）、`remote-invites.json`、`task-queue.json`、`backups/`、`template-images/`（可刷新缓存）、除 `templates/favorites.json` 外的模板缓存、`.tmp-` 临时文件。`meta` 范围进一步排除 `images/`、`refs/`、`thumbs/`、`gallery/images/`、`gallery/thumbs/`、`canvas/assets/`、`canvas/pages/`。
- 恢复：校验中央目录、清单、条目路径（拒绝绝对路径/`..`/反斜杠）与 CRC；先解压到同级暂存目录；恢复前把当前数据生成一份 `dsh-imagegen-pre-restore-*.zip` 快照；再原子重命名替换数据根。
- `src/zip-store.ts` 增加增量 CRC（`crc32Init/crc32Update/crc32Final`），流式写入大文件不再整包进内存。
- 路由：`BACKUP_API`（list/export/restore）加入 `src/routes.ts`，沿用 `guard` 本机/远程鉴权与错误码约定。
- 设置 → 存储用量面板新增「数据备份与恢复」：完整备份、仅备份索引、列出可恢复备份并恢复；三种语言文案。
- 新增 `scripts/backup.test.mjs`，并入 `pnpm test:unit`。

## 隐私与回滚

- 备份不含 API 密钥与远程邀请令牌；文件在本机磁盘生成，不上传网络。
- 恢复前快照保存在数据根同级的兄弟目录，用于手工回滚；回滚本版本不会删除已有备份文件。

## 测试

`pnpm typecheck`、`pnpm test:unit`（436 项）通过；`pnpm test` 与 `pnpm build` 在发版前验证。
