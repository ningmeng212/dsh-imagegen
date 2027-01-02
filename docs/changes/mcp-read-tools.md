# MCP 只读工具扩展（发布 1.82.0）

- `src/mcp-server.ts` 新增 `list_history` 与 `search_gallery` 两个 MCP 工具：
  - `list_history`：按时间倒序返回最近历史条目的紧凑元数据（id、createdAt、mode、model、prompt、可选 title/tags/folderId/截断到 240 字的 ocrText、图片数量），支持 `query` 与 `limit`（默认 10，范围 1–50）。
  - `search_gallery`：在 `prompt`、`title`、`model`、标签与 OCR 文本中做不区分大小写搜索，可再用 `tag` 精确筛选，支持 `limit`（默认 20，范围 1–50）。
- 两个工具都不返回图片字节；结果同时以文本 JSON 与 `structuredContent.entries` 返回。未提供对应数据源或读取失败时返回 `isError: true`。
- `McpContext` 新增可选 `listHistory` / `listGallery`；`src/routes.ts` 的 MCP 路由接入 `history.list()` 与 `gallery.list()`。
- 导出 `selectMcpEntries` 纯函数处理筛选、倒序、限制数量与摘要（OCR 截断）。
- 测试：`scripts/mcp-server.test.mjs` 扩展覆盖工具列表、倒序元数据、OCR 截断、文本/标签筛选、数量上限与不可用/失败路径。
