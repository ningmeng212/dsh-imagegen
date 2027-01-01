# 图库对比图导出

- 改动：图库 A/B 对比弹窗底部新增「导出对比图」按钮，把当前 A/B 两张图按相同高度并排拼成一张 PNG（保留各自比例、顶部标 A/B、深色底），通过已有宿主下载通道保存为 `dsh-imagegen-compare-<时间戳>.png`。
- 布局算法抽到 `src/client/gallery-compare.ts` 的 `compareCompositeLayout`，单图高度上限 `COMPARE_COMPOSITE_MAX_HEIGHT = 1600`，异常尺寸回退为 1 像素，不裁剪、不拉伸变形。
- 文案：中文/英文/俄文新增 `gallery.compareExport*` 三项。
- 隐私/数据：只在浏览器本地用 canvas 合成当前已加载的两张图，不改图库、不新增服务端接口或存储。
- 回滚：移除按钮、布局函数与文案即可，无数据变更。
