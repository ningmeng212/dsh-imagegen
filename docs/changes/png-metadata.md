# PNG 生成信息元数据

- 新增 `src/client/png-metadata.ts`：纯 `Uint8Array` 实现的 PNG iTXt 读写（`embedPngMetadata` / `readPngMetadata`），保存 `dsh-imagegen.*` 键（prompt、revisedPrompt、model、channel、size、quality、qualityTier、detail、mode、n、createdAt、historyId、durationMs、generator、version）；只替换本插件写入的块，不改动像素、CRC 或其他工具的文本块；非 PNG 字节原样返回。
- 下载：`downloadImage(image, name, source?)` 与 `downloadUrl(url, filename, source?)` 在 PNG 下载时写入元数据；面板右键下载、预览下载、结果卡片下载与图库多选下载都传入生成请求/历史条目作为来源。
- 查看：图片右键菜单新增「生成信息」，打开 `ImageMetadataDialog`（`image-metadata-dialog.module.css`），展示提示词与参数，可复制提示词、复用参数（历史/图库条目会回填到生图表单），三语文案 `metadata.*`。
- 本地处理，不新增宿主接口、不上传图片或元数据；非 PNG（JPEG/WebP）不写入元数据，避免破坏原字节或改变画质。
- 回滚：删除新增文件与菜单项、`downloadImage`/`downloadUrl` 的可选 `source` 参数、locales `metadata.*` 与测试脚本项即可，无数据迁移。
