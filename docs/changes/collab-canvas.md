# 多端实时协作画布

## 改动

- **在线成员（多人协作基础）**：`CanvasPresence` 扩展为多客户端在线名单。每个浏览器标签页定期发送心跳（`clientId` / 昵称 / 颜色 / 选中节点 / 视口），服务端按 TTL 20 秒过期清理，可定向离开；Agent 工具读取的整份文档镜面保持兼容。
- **协作频道接口**：`CANVAS_API` 新增 `presence/list`；presence 路由新增心跳与定向清理两种模式，仍兼容旧版整份文档镜面上报。
- **三方合并**：新增纯模块 `src/canvas-collab.ts`，`mergeCanvasDocuments(base, local, remote)` 按节点/连接 id 合并独立修改与新增，同一对象双侧修改做字段级合并，同字段冲突以本地为准；一侧删除、另一侧修改时保留被修改的一端。
- **客户端实时同步**：画布工作区每 2 秒轮询远端修订，发现新版本时进行三方合并，本地未保存改动会叠加在远端更新上；保存冲突时先拉取最新服务器版本合并后重试保存，不再整份覆盖。每 2.5 秒刷新在线成员，每 5 秒发送心跳。
- **顶栏协作指示**：有其他成员在线时显示成员头像（按名字首字符和色板配色）、人数和提示；点击自己的头像可设置本机显示的昵称（联机会同步给其他人）。节点边框高亮他人选中的节点，颜色对应用户色。

## 文件

- 新增 `src/canvas-collab.ts`
- 更新 `src/canvas-presence.ts`、`src/canvas-routes`（`src/routes.ts`）、`src/protocol.ts`、`src/client/api.ts`、`src/client/CanvasWorkspace.tsx`、`src/client/canvas-workspace.module.css`、`src/client/locales.ts`
- 新增测试 `scripts/canvas-collab.test.mjs`

## 说明

- 协作范围是同一 DSH 主机（含已开启的远程访问）下打开同一画布的多个浏览器/设备；不提供公网独立协同服务器。
- 同步以画布修订号与轮询为周期（秒级），不是逐像素的光标级实时协同。
