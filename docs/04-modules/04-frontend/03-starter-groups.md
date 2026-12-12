# 精选导航与内置图标

> **对应代码**
> - `frontend/src/constants/starterGroups.json` — 精选分类、站点、域名别名
> - `frontend/src/utils/brandIcons.ts` — 按主机名匹配本地图标
> - `frontend/src/components/DesktopTools.tsx` — 个人分类导入入口
> - `backend/src/handlers/starter.rs` — 分类白名单、事务导入与图标路径校验
> - `backend/migrations/035_starter_groups.sql` — 新装桌面初始化
>
> **维护提示** — 分类内容、图标来源、初始化条件或导入契约变动时同步更新
> **最后验证** — 2026-12-12（PostgreSQL 17 新装、升级、重复导入，Rust 与 Vitest 测试）

## 一、使用精选导航

新安装提供五个公共分类，每类 8 枚等大的圆角图标。「AI 首页」上方还有一个搜索框。站点图标随服务一起部署，打开桌面无需从第三方加载这些图片。访问站点本身仍取决于网络和站点的地区、登录要求。

| 分类 | 站点 |
|---|---|
| AI 首页 | ChatGPT、DeepSeek、Claude、Kimi、Gemini、千问、Perplexity、豆包 |
| 技术论坛 | 稀土掘金、V2EX、CSDN、知乎、Stack Overflow、DEV、Reddit、Medium |
| 常用工具 | 百度、Google、DeepL、iLovePDF、Excalidraw、Photopea、阿里云、腾讯云 |
| 影音娱乐 | 哔哩哔哩、网易云音乐、豆瓣、小红书、YouTube、Spotify、Netflix、Twitch |
| 开发资源 | GitHub、Gitee、GitLab、Docker Hub、MDN、npm、PyPI、Figma |

普通用户可以浏览公共分类。需要自己排序、增删站点或从旧版升级后想使用精选内容时，按以下步骤添加个人副本。

1. 登录后右键桌面空白处，打开「精选导航」。
2. 核对分类名称和图标，选择「添加为个人分类」。
3. 在新分类中编辑。副本独立保存，重复添加会保留已有数据，遇到同名个人或公共分类时追加 ` (2)`、` (3)` 等编号。

## 二、新装与升级

[迁移 035](../../../backend/migrations/035_starter_groups.sql) 只替换初始演示数据。它在创建首个账号前运行，同时检查用户、文件夹内容、分类和条目数量，并核对旧版演示记录的内容摘要。摘要覆盖分类共享规则、链接、外观、排序和小组件配置，剔除随机行标识和时间戳。

1. 没有用户、没有文件夹子项，且 5 个分类、33 个图标、9 个小组件均与演示数据一致时，保留原分类 ID，更新为五个全员推送分类。普通用户只读，管理员可维护。
2. 已有用户或演示内容发生变动时，跳过替换，保留原布局和推送规则。升级前仍应执行常规数据库与上传资源备份。
3. 升级后需要新内容时，使用上一节的个人副本功能。无需删除数据库或清空迁移记录。

## 三、导入接口

`POST /api/workspace/starter` 接受已登录用户的分类名称。请求体只允许一个字段，名称必须和[目录](../../../frontend/src/constants/starterGroups.json)完全匹配。

```json
{"name":"AI 首页"}
```

服务端从内置目录读取站点，锁定当前用户的记录，在同一事务中写入个人分类、图标和可选搜索框。只有事务成功后才返回 HTTP `201`，响应的 `id` 为新分类的 UUID。审计事件名为 `import_starter`。

| 场景 | 结果 |
|---|---|
| 分类名未知 | HTTP `400` |
| 未登录 | HTTP `401` |
| 访客角色 | HTTP `403` |
| 请求体缺少名称、字段类型错误或附加了自选站点等字段 | JSON 反序列化失败，不执行导入 |

## 四、图标来源与维护

前端和服务端共享同一份目录。浏览器只匹配站点主机名和显式别名，忽略大小写、开头的 `www.` 和末尾的点。例如 `gemini.google.com` 和 `www.google.com` 分别使用 Gemini 和 Google 的标志，其他子域名不会继承 Google 图标。

| 图标集合 | 取用版本 | 授权 |
|---|---|---|
| [Lobe Icons](https://github.com/lobehub/lobe-icons) | `@lobehub/icons-static-svg` 1.107.0 | MIT |
| [Simple Icons](https://github.com/simple-icons/simple-icons) | `simple-icons` 16.40.0 | CC0-1.0 |
| [SVG Logos](https://github.com/gilbarbara/logos) | `@iconify-json/logos` 1.2.21 | CC0-1.0 |

图标保留矢量标志，统一底色和留白。商标归各权利人所有，原始图标名称、出处与授权文本见[资源清单](../../../frontend/public/brands/LICENSE.txt)。

1. 每个站点提供唯一的 `id`、显示名称、HTTPS 地址及显式域名别名。图标使用 `/brands/<id>.svg`，文件放在 `frontend/public/brands/`。新增、编辑及分类导入时，服务端按目录校验该命名空间下的图标。
2. 只引入自包含、无脚本、无外链图片的 SVG，更新资源清单。已发布的图标路径要继续可用，避免旧桌面失去图标。
3. 已发布迁移保留原样。后续调整初始化内容时，使用新迁移和对应快照测试，继续保护老数据。域名别名只影响前端匹配。

## 五、回归验证

在仓库根目录运行以下命令。快速测试覆盖名称和域名匹配、路径校验、图标文件、初始目录一致性和用户权限。

```bash
(cd frontend && npm test -- src/utils/brandIcons.test.ts)
(cd backend && cargo test --locked handlers::starter)
```

数据库集成测试使用独立的本机 PostgreSQL 测试库，库名以 `navhub_starter_` 开头。把测试连接串放入 `NAVHUB_STARTER_TEST_URL`，认证信息通过本机 PostgreSQL 客户端配置提供。测试在事务中创建独立 schema，分别验证有用户、无用户但修改过链接、原始空库以及两次导入，结束时回滚。

```bash
(cd backend && cargo test --locked handlers::starter::tests::postgres -- --ignored)
```
