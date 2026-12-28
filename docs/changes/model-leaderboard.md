# 模型评测榜

- 改动：新增 `src/client/model-leaderboard.ts`，只使用浏览器已加载的 history 与 gallery 记录，按当前统计时段聚合每个模型的运行数、图片数、平均生成耗时、进入图库数量和入选率，并按入选率、出图量排名。
- UI：`HistoryStatsDialog` 新增「模型评测榜」表格；`ImageGenPanel` 把当前图库记录传给统计对话框。
- 数据/迁移：不涉及服务端接口和数据结构变更，不迁移或修改任何已保存文件；旧记录没有 `durationMs` 时该列显示 `—`。
- 回滚：删除新增模块/测试与统计对话框内的榜单区块，移除 `locales.ts` 的 `stats.leaderboard*` 文案和 `package.json` 的测试项即可。
