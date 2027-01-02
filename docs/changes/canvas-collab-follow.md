# 画布协作增强：远端光标与视角跟随

## 改动

- **远端光标**：每个协作者在画布上移动/拖动时，按节流频率上报画布世界坐标光标（`CanvasCursor`），其他设备以对应颜色显示光标和昵称标签；离开画布后清除光标。字段在 `CanvasPeerPresencePayload`、`CanvasPresencePeer` 和 presence 路由中透传并校验。
- **视角跟随**：点击顶栏协作者头像即可跟随其视口，画布平移/缩放时持续同步；再次点击或主动操作画布即停止跟随，并在头像上高亮跟随状态。
- **文案与测试**：三语新增 `canvas.collab.follow` / `canvas.collab.stopFollow`；`scripts/canvas-collab.test.mjs` 增加光标字段保留/清除以及界面接线断言。

## 文件

- 更新 `src/canvas-presence.ts`、`src/routes.ts`、`src/protocol.ts`、`src/client/CanvasWorkspace.tsx`、`src/client/canvas-workspace.module.css`、`src/client/locales.ts`
- 更新 `scripts/canvas-collab.test.mjs`

## 说明

- 光标同步仍是秒级轮询协作，不是 WebSocket 级实时协同；跟随仅在本机当前画布内生效。
