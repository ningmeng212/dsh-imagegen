# 手机端数据目录浏览

- 改动：新增 `src/data-folder.ts`（安全列目录/读文件）、`DATA_FOLDER_LIST_API`/`DATA_FOLDER_FILE_API` 只读路由、客户端 `DataFolderDialog` 与 `data-folder-dialog.module.css`；`ImageGenPanel` 和 `StorageUsagePanel` 在宿主无法调起系统文件管理器时改为打开应用内目录浏览器，可进入子目录、查看大小并下载可下载文件。
- 顺带：`ImageGenPanel` 的完成通知在手机 WebView 无系统 Notification API 时回退为应用内完成提示，开关仍可正常启用/关闭。
- 安全：仅允许 `root/images/gallery` 与数据根内的相对路径，拒绝 `..`/NUL/符号链接逃逸；文件下载走同源只读接口，不新增写接口。
- 数据：不改动历史/图库数据，不需要迁移；回滚只需移除新模块、路由、界面入口和文案。
