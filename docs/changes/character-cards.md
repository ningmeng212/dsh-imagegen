# 角色卡（Character Cards）

- 改动：新增 `src/client/character-card.ts`（角色卡数据、localStorage 存取、参考图上限与校验、提示词追加）和 `src/client/CharacterCardDialog.tsx` / `character-card-dialog.module.css`；`ImageGenPanel` 增加命令面板入口、图生图参考图区的「角色卡」按钮与弹窗挂载；`locales.ts` 增加三语文案。
- 数据：仅保存在当前浏览器的 `dsh-imagegen.character-cards.v1`，最多 20 张角色卡、每张最多 3 张参考图；参考图在浏览器内压缩为最长边 512px 的 JPEG 后保存，不上传、不写入历史或宿主数据。
- 使用：打开角色卡 → 新建并保存 → 套用后切到图生图，恢复参考图并把角色特征提示词追加到现有提示词（若原文已包含则不重复追加）。
- 回滚：删除新增模块与面板入口/挂载、三语文案和 `scripts/character-card.test.mjs`/`package.json` 测试项即可；不涉及服务端数据或迁移。浏览器里已有的角色卡数据可保留或由用户自行清理。
