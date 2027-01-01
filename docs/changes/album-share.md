# 保存到相册与系统分享

- 新增宿主相册保存：
  - `src/download-save.ts`：`PHONE_ALBUM_DIRECTORY = '/sdcard/Pictures/DSH-Go'` 与 `albumSaveDirectory()`；支持 `DSH_IMAGE_ALBUM_DIR` 覆盖；手机端使用 `/sdcard/Pictures/DSH-Go`（仅当 `/sdcard/Pictures` 存在），桌面端回退到 `~/Pictures/DSH-Go`（仅当 `~/Pictures` 存在），都没有时返回 `undefined`。
  - `src/protocol.ts`：`DOWNLOAD_API.album = '/api/dsh-imagegen/download/album'`。
  - `src/routes.ts`：新增 `POST /api/dsh-imagegen/download/album?name=…`，仅接受 `image/*`（否则 415 `album-unsupported-type`），同样受 256MB 限制，复用 `saveDownloadBuffer` 的不覆盖命名与安全文件名；目录不可用返回 404 `album-unavailable`，写入失败返回 500 `album-save-failed`。鉴权沿用 `guard(req, res, 'POST')`。
- 客户端（`src/client/result-board.ts`）：
  - `saveImageToAlbum(image, name, source?)`：把图片字节（PNG 会先写入 `dsh-imagegen.*` 元数据）POST 到相册接口；成功时通过 `DOWNLOAD_NOTICE_EVENT` 通知 `{ saved: true, kind: 'album', path, fileName }`；失败或目录不可用时通知 `{ saved: false, kind: 'album', fallback: true, error }` 并自动回退到普通下载（`downloadBlob`）。
  - `shareImageWithSystem(image, name, source?)`：优先使用 Web Share API（`navigator.canShare` / `navigator.share`）发送 PNG `File`；用户取消不提示；不支持或失败时自动回退到保存到相册（相册不可用再走普通下载）。
  - `DownloadNoticeDetail` 增加可选 `kind?: 'download' | 'album' | 'share'`，旧事件结构兼容。
- 界面（`src/client/ImageGenPanel.tsx`）：图片右键/更多菜单新增「保存到相册」「系统分享」；预览工具栏新增同名按钮（带 `data-save-album`、`data-system-share`）；下载提示按 `kind` 显示 `album.saved` / `album.failed` / `share.system.failed`，三语新增 `album.*` 与 `share.system`、`share.system.failed`。
- 测试：`scripts/album-share.test.mjs`（相册保存、失败回退下载、系统分享、分享不可用回退相册、取消分享）；`scripts/download-save.test.mjs`、`scripts/download-route.test.mjs` 增加相册目录与路由用例。
- 本地处理与回滚：只把图片写入本机存储；不新增外部网络请求。回滚删除新增路由、`albumSaveDirectory`、两个客户端函数与菜单项即可，不涉及数据迁移。
