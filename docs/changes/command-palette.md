# 命令面板

- 改动：新增 `src/client/command-palette.ts`（搜索/过滤与键盘导航纯函数）、`src/client/CommandPalette.tsx`（可访问的快捷命令弹窗）和 `command-palette.module.css`；`ImageGenPanel.tsx` 注册 `Ctrl/⌘+K`，把当前面板的导航、对话框和开关动作接入命令面板；三语补充文案。
- 命令覆盖：文本生图/图生图/素材库、无限画布/电商模式、模板库、配方库、生图统计、成本用量、回收站、任务队列、提示词矩阵、诊断日志，以及隐私模式、智能路由、质量档位开关。
- 行为：输入即时过滤，支持 ↑/↓/Enter/Esc、鼠标悬停与点击、禁用项跳过；不新增服务端接口、不改变请求协议或存储格式。
- 回滚：删除上述新文件与 `ImageGenPanel.tsx` 中的快捷键/渲染/命令定义、`locales.ts` 的 `commandPalette.*` 文案及测试脚本项即可；不影响数据。
