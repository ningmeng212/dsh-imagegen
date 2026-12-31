# MCP 服务（Streamable HTTP / JSON-RPC）

- 改动：新增 `src/mcp-server.ts`（无状态 JSON-RPC 2.0 分发）并把 `/api/dsh-imagegen/gateway/mcp` 接入 API 网关路由；共用 Bearer API Key 与 trusted-host 访问控制。
- 能力：支持 `initialize`、`ping`、`tools/list`、`tools/call`；工具包括 `generate_image`（prompt 必填，可选 model/size/quality/quality_tier/n/detail）和 `list_models`。`generate_image` 返回文本概要 + MCP `image` 内容（`mimeType`/`data`），错误以 `isError: true` 返回。
- 传输：`POST` JSON-RPC，JSON 响应；通知（`notifications/initialized` 等）返回 `202` 无正文；非 `POST` 返回 `405`。
- 测试：`scripts/mcp-server.test.mjs`（4 项）与 `scripts/api-gateway-route.test.mjs` 的 MCP 路由用例；已加入 `test:unit`。
- 回滚：移除 `src/mcp-server.ts`、路由与 `API_GATEWAY_API.mcp` 引用即可；不影响网关 Key 和图片接口。
