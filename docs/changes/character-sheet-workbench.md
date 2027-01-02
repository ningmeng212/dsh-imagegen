# 角色设定表工作台

## 改动

- **纯模块**：新增 `src/client/character-sheet.ts`，维护角色档案（姓名、性别、年龄、外貌、服装、性格、世界观、补充设定、画风），生成角色设定文字与四类视图提示词：半身头像、全身三视图、表情表、场景插图；提示词加入统一的角色身份约束，保证外观一致。
- **对话框**：新增 `CharacterSheetDialog`，表单编辑档案并实时预览提示词，可单独重置某项视图提示词，勾选后批量生成；结果可下载、存入图库（复用 `addToGallery`）或导出 ZIP（图片 + `character.md` + `character.json`）。
- **入口与文案**：生图工具栏、命令面板加入「角色设定表」入口；补齐中、英、俄三语文案。

## 文件

- 新增 `src/client/character-sheet.ts`、`src/client/CharacterSheetDialog.tsx`、`src/client/character-sheet-dialog.module.css`、`scripts/character-sheet.test.mjs`
- 更新 `src/client/ImageGenPanel.tsx`、`src/client/locales.ts`

## 说明

- 角色一致性通过统一提示词约束表达，不依赖模型的原生参考图机制。
