# 品牌套件（Brand Kit）

## 改动

- 新增 `src/client/brand-kit.ts`：浏览器本地保存品牌套件（名称、视觉风格、语气、配色、字体、默认水印文字），提供校验、导入导出、去重和提示词拼接。
- 新增 `src/client/BrandKitPanel.tsx` + `brand-kit-panel.module.css`：设置 → 生图配置 → 通用里的创建/编辑/删除/导入/导出面板。
- 新增 `src/client/BrandKitDialog.tsx` + `brand-kit-dialog.module.css`：生图/图生图提示词框的「品牌」按钮，一键把品牌套件追加到提示词。
- `src/client/ImageGenPanel.tsx`、`src/client/SettingsCard.tsx`、`src/client/locales.ts`：入口、三语文案与命令面板命令。
- `scripts/brand-kit.test.mjs` 覆盖校验、持久化容错、提示词幂等追加、导入导出与合并上限。

## 数据与隐私

- 不迁移服务端数据，不新增宿主接口；套件只保存在当前浏览器 `localStorage` 的 `dsh-imagegen.brand-kits.v1`。
- 只有用户主动点「应用」时，品牌风格文本才会进入提示词并随生图请求发送到已配置的上游。
- 套件上限 20 个，配色最多 6 个十六进制色，字体最多 4 个；非法条目会跳过，损坏的存储降级为空列表。

## 回滚

- 删除新增模块、面板与对话框、入口、文案和测试脚本项即可。
- 不会影响历史、图库、生成设置或现有服务端数据；残留的本地存储键可手动清除。
