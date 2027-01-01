# 图库 AI 整理与相似搜索

- 改动：新增 `src/gallery-tags.ts`（`parseModelTags` / `mergeGalleryTags`）与宿主路由 `POST /api/dsh-imagegen/gallery/ai-organize`（`src/routes.ts`）。一次最多 6 张图片；宿主读取已保存图库文件，经 `skillRunner.tagImages` 使用「提示词增强」配置的视觉模型生成 4–8 个标签；模型不可用或单张失败时返回可读失败原因，不阻断其他图片。新标签与已有标签合并去重，不覆盖原有标签。
- 客户端：`src/client/image-similarity.ts` 新增本地 9×8 dHash（`dhashFromRgba` / `hammingDistance`）、相似排序（`rankSimilarImages`）与 `localStorage` 哈希缓存（`SIMILAR_CACHE_KEY`）；`ImageGenPanel` 图库多选栏新增「AI 整理」，每张图库卡片新增「找相似」，相似源高亮并支持「退出相似筛选」。相似计算完全在浏览器本地完成（读取图库缩略图/图片），不上传图片；哈希结果仅用于本地筛选。
- 文案：`src/client/locales.ts` 新增中文 / 英文 / 俄文 `gallery.ai*` 与 `gallery.similar*` 文案。
- 测试：新增 `scripts/gallery-ai.test.mjs`（纯函数、哈希缓存、路由契约与视觉模型失败场景），并加入 `test:unit`。全量 `pnpm test` 通过（442 unit / 27 remote / e2e / iterations）。
- 回滚：删除 `src/gallery-tags.ts`、`src/client/image-similarity.ts`、`scripts/gallery-ai.test.mjs` 与对应路由/客户端入口、样式和文案即可；不涉及已有图库或历史数据迁移。
