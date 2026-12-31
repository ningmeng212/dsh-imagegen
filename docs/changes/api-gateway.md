# 对外 API 网关（OpenAI 兼容）

- 改动：新增 `src/api-gateway.ts`（API Key 生成/哈希存储/撤销/校验、OpenAI 请求 → `GenerateRequest` 映射、OpenAI 响应转换）与 `src/client/ApiGatewayPanel.tsx` + CSS，在「设置 → 生图配置」展示网关地址和密钥管理。
- 接口：`POST /api/dsh-imagegen/gateway/keys`、`.../keys/create`、`.../keys/revoke` 仅 owner 可用；外部 OpenAI 兼容接口 `GET /api/dsh-imagegen/gateway/v1/models` 与 `POST /api/dsh-imagegen/gateway/v1/images/generations`，用 `Authorization: Bearer dshimg_...`。
- 安全：密钥只存 SHA-256 摘要，明文仅创建时返回一次；`n` 限制 1–4；远程地址需 profile 设 `remoteAccess: trusted-host`，loopback 默认可用；跨站 `sec-fetch-site` 与 Host/Origin 会被拒绝；一个密钥最多保留 20 个启用项。
- 兼容：`size` 接受比例字符串及 OpenAI 像素尺寸（1024x1024 / 1536x1024 / 1024x1536 / 1792x1024 / 1024x1792 / 2048x2048）；`quality` 接受 auto/low/medium/high/xhigh/max/1k/2k/4k/standard/hd，另可用 `quality_tier` 显式指定原生档位。
- 测试：`scripts/api-gateway.test.mjs`（7 项）、`scripts/api-gateway-route.test.mjs`（2 项），并加入 `test:unit` / `test:remote`。
- 回滚：移除上述模块/面板/路由/协议常量和测试引用即可；`api-keys.json` 可保留或删除，不影响现有历史与画廊。
