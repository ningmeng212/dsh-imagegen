# 多轮修图分支并排对比

- 改动：`multiturn-edit.ts` 新增 `multiTurnBranchPaths(rounds)`，按保留叶子返回每条分支从初始到叶子的完整路径；`MultiTurnEditDialog` 在存在 2 条以上分支时提供「并排对比」开关，按列展示每个分支的完整轮次、图片与指令，并可直接「使用此分支」切回单列继续编辑。
- 渲染：对比视图在弹窗内横向滚动，每列独立纵向滚动，移动端每列约 82vw；只改变展示，不修改分支存储、ZIP/项目导入导出或请求逻辑。
- 回滚：移除 `multiTurnBranchPaths`/对比状态/按钮/CSS 与三语 keys 即可，已有分支数据不变。
