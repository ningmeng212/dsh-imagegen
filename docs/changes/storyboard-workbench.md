# 分镜故事板工作台

## 改动

- **纯模块**：新增 `src/client/storyboard.ts`，解析粘贴的剧本或分镜列表（支持 Markdown 标题、`镜头 N` / `Shot N` / 编号列表、空行分段），自动识别景别（远景/中景/特写/过肩/航拍/低角度）与时长（1–30 秒），限制最多 24 镜和 20000 字符；按画面风格生成统一提示词，并提供 Markdown 表格、JSON 与 ZIP 文件名导出。
- **对话框**：新增 `StoryboardDialog`，支持粘贴/导入 `.md`、`.txt`，拆分镜头后逐项编辑标题、景别、时长、描述与提示词，勾选镜头后按顺序调用当前渠道模型生成，结果可单张下载或打包 ZIP（图片 + `storyboard.md` + `storyboard.json`）。
- **入口与文案**：生图工具栏、命令面板加入「分镜故事板」入口；补齐中、英、俄三语文案。

## 文件

- 新增 `src/client/storyboard.ts`、`src/client/StoryboardDialog.tsx`、`src/client/storyboard-dialog.module.css`、`scripts/storyboard.test.mjs`
- 更新 `src/client/ImageGenPanel.tsx`、`src/client/locales.ts`

## 说明

- 镜头出图复用当前所选模型、渠道、尺寸与质量参数；每镜生成一张，失败会保留已完成的镜头并逐项报错。
