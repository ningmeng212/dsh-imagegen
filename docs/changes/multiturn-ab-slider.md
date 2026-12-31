# 多轮修图 A/B 滑块对比

- 改动：`multiturn-edit.ts` 新增 `resolveMultiTurnBranchPair(leaves, first?, second?)`，确保 A/B 选中两条不同且仍保留的分支；`MultiTurnEditDialog` 在两条以上分支时新增「A/B 滑块对比」，叠加显示 A（左）与 B（右）的最新结果，拖动滑块裁切对比。
- UI：可选择 A/B 分支并一键「使用 A/B 分支」回到单列继续编辑；滑块位置只影响当前窗口展示，不写入项目文件；三语文案补齐。
- 回滚：移除滑块按钮/CSS/`resolveMultiTurnBranchPair` 与三语 keys 即可，已有分支数据不变。
