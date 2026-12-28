# 旧版 dsh-image-gen 数据迁移

## 目标
把旧版 `shanliuling/dsh-image-gen` 在宿主侧持久化的画廊镜像导入当前插件，保留图片、提示词、模型、渠道、创建时间与标签。只读旧目录，不修改或删除旧插件数据。

## 范围
- 旧数据源：`${DSH_HOME:-~/.dsh}/image-gen/gallery/*.json`，同时读取 `gallery-tombstones/*.json` 跳过已删除记录。
- 导入目标：当前插件的 history 与 gallery（复用 `appendHistory`/`appendGallery` 去重与写入逻辑）。
- 幂等：导入 id 使用 `legacy-<旧记录id>`；已存在的 history id 会被跳过。
- 浏览器 IndexedDB 中未镜像到服务端的旧记录、旧版渠道密钥和模板不在本次范围；设置面板会显示数据源路径和可导入数量，找不到时给出可操作提示。

## 改动文件
- 新增 `src/legacy-import.ts`：读取旧记录、校验附件引用、构造 `HistoryEntryInput`。
- `src/protocol.ts`：新增迁移 API 常量与预览/导入结果类型。
- `src/routes.ts`：新增 `LEGACY_IMPORT_API` 预览/执行路由，复用 `deps.attachments`、`history`、`gallery`。
- 新增 `src/client/LegacyImportPanel.tsx` 并挂到设置页。
- `src/client/api.ts`、`src/client/locales.ts`：客户端请求与中文/英文/俄文文案。
- 新增 `scripts/legacy-import.test.mjs` 并加入 `test:unit`。

## 数据迁移与回滚
- 正向：只读扫描旧目录 → 校验 → 通过宿主附件服务读取图片 → 写入当前 history 与 gallery；任何写入前不删除旧文件。
- 回滚：回退提交并删除已导入的 `legacy-*` 条目即可；旧目录保持不变。导入不自动执行，必须由用户点击确认。

## 验证
`pnpm typecheck`、`pnpm test:unit`（含迁移单测）、`pnpm build`、完整 `pnpm test`、本地重载插件后检查设置页预览（无旧数据时显示“未找到”提示）。
