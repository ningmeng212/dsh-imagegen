# 公开访问地址

- 改动：`Config` 与设置表单新增 `publicBaseUrl`（`src/client/settings-scope.ts`、`src/client/SettingsCard.tsx`、`src/index.ts`）；`src/client/public-base-url.ts` 负责校验 http/https 地址、去除末尾斜杠并拼接邀请门户链接。
- 行为：设置页「通用」里的「公开访问地址」保存后，远程访问与邀请面板生成的链接使用该地址；留空或格式无效时回退到当前页面地址，并提示当前链接只能在本机访问。
- 示例：填 `https://dshimg212.loca.lt` 后，面板复制链接为 `https://dshimg212.loca.lt/api/dsh-imagegen/invite`。
- 回滚：移除设置项、配置字段、`public-base-url.ts`/测试及 `remoteInvites.linkHint` 文案即可；不影响邀请、设备和历史数据。
