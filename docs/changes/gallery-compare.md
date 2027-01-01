# 图库 A/B 滑块对比

- 改动：新增纯逻辑模块 `src/client/gallery-compare.ts`（`galleryComparePair`、`clampComparePosition`、`resolveCompareEntries`）与弹窗 `src/client/GalleryCompareDialog.tsx`（配套样式 `gallery-compare-dialog.module.css`）。
- 交互：在图库多选栏出现「对比」按钮（至少选中两张后可用）。点击后按勾选顺序取前两张，弹窗内 A 图以滑块裁切叠在 B 图上，可拖动滑块、交换 A/B、按 Esc 或点击遮罩关闭。
- 数据来源：弹窗用 `fetch(entry.images[0].url)` 读取宿主图片地址并转为临时 object URL，关闭时释放；不新增宿主路由、不改历史/图库数据。缺失或已删除的作品会自动关闭对比。
- 文案：`zh` / `en` / `ru` 三语 `gallery.compare*` 共 9 条。
- 回滚：删除上述模块、ImageGenPanel 中的状态/按钮/挂载点、三语文案与 `scripts/gallery-compare.test.mjs` 即可。
