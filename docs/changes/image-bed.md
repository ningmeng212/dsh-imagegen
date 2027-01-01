# 自托管图床

- 改动：新增 `src/image-bed.ts`（把 PNG/JPEG/WebP/GIF 图片持久化到数据目录 `image-bed/`，索引 `index.json`，每条记录带 24 字符不可猜测令牌、大小、观看次数和可选标题；最多 300 张、单张 20MB）；`src/routes.ts` 新增 `IMAGE_BED_API` 四条路由（发布/列表/撤销需本机或已授权的远程访问，图片 GET 路由匿名且仅返回图片字节，带 `access-control-allow-origin: *`、`nosniff`）；`src/protocol.ts` 增加 `IMAGE_BED_API`、`ImageBedRecord`、`ImageBedPublishResult`、`ImageBedLink`；`src/client/api.ts` 增加 `imageBedList/imageBedPublish/imageBedRevoke`。
- UI：图片右键菜单新增「发布到图床」，发布成功后自动复制链接并提示；设置 → 生图配置新增「自托管图床」面板（`src/client/ImageBedPanel.tsx`），列出发布记录、预览、复制链接与撤销。三语新增 `imageBed.*` 文案。
- 链接基准：优先使用设置里的 `publicBaseUrl`（支持路径前缀），否则按请求 Host / `X-Forwarded-Proto`、`X-Forwarded-Host` 推导；需要公网访问或远程访问时请在设置里配置 `publicBaseUrl`。
- 隐私：图床图片路由为匿名公开访问，拿到链接即可查看；撤销后记录与字节一并删除，旧链接立即失效；不修改历史记录或图库条目。
- 测试：`scripts/image-bed.test.mjs`（存储、令牌、视图计数、撤销、限制、坏索引、URL 归一化）；`scripts/image-bed-route.test.mjs`（发布/列表/匿名读取/HEAD/撤销/非法输入/非本机鉴权/基准 URL 回退）。
- 回滚：删除上述新增模块、路由、客户端入口、文案与测试并移除 `package.json` 的测试脚本项；图床数据位于 `~/.dsh/dsh-imagegen/image-bed/`，可手动删除，不影响历史、画廊及其他功能。
