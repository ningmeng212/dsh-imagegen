# 无障碍与显示偏好

- 改动：新增 `src/client/accessibility.ts`（localStorage 偏好读写、状态到 `<html data-dsh-imagegen-a11y>` 令牌映射、容错解析）与 `src/client/AccessibilityPanel.tsx`，在设置 → 生图配置的「通用」分组末尾渲染。
- 三个开关（立即生效、无需点击保存）：**减少动画**（关闭过渡与动画）、**大字号**（放大生图面板/历史侧栏/设置内容，`zoom:1.1`）、**高对比度**（加深弱化文字与边框，强化 `:focus-visible` 焦点轮廓）。初始状态在 `src/client/index.ts` 的 `mountUi` 中读取并应用。
- 隐私/网络：偏好只存在当前浏览器 localStorage（键 `dsh-imagegen:accessibility`），不在宿主设置文档中保存，不同步、不上传，也不触发任何 API 请求；存储被禁用或数据损坏时回退默认值。
- 样式规则追加在 `src/client/panel.module.css` 末尾（按 `html[data-dsh-imagegen-a11y~='…']` 生效），设置分组带 `data-dsh-imagegen-a11y-scope` 供大字号/高对比度限定范围；面板样式类在 `src/client/storage-usage.module.css` 末尾。
- 回滚：删除两个新增文件、`scripts/accessibility.test.mjs`、locales 中 `a11y.*` 文案、SettingsCard 的 `<AccessibilityPanel />` 与 scope 属性、`src/client/index.ts` 的初始化两行、`panel.module.css` 末尾规则、`storage-usage.module.css` 的 `.a11y*` 类及 `package.json` 测试项即可；不影响既有数据。
