# HTTP API 总览

> **对应代码**
> - `backend/src/routes.rs`、`backend/src/main.rs` — HTTP 方法、路径、认证中间件和探针
> - `backend/src/auth/middleware.rs`、`backend/src/handlers/util.rs` — 会话与分类写权限
> - `backend/src/handlers/layout/`、`backend/src/handlers/workspace.rs`、`backend/src/handlers/starter.rs` — 工作区、拖放、撤销和模板导入
> - `backend/src/handlers/admin/`、`backend/src/models/` — 后台权限与数据结构
> - `frontend/src/api.ts` — 浏览器请求与响应类型
>
> **维护提示** — 新增或删除路由、变更请求字段、返回结构、权限或缓存策略时同步更新
> **最后验证** — 2026-12-12（逐项核对路由表、处理函数和请求模型）

## 一、调用约定

本文列出完整路径。`{id}` 等占位符通常为 UUID，音乐曲目使用数字 ID。除了文件上传、图片、重定向与明确标注的空响应，接口主要使用 JSON。

- 浏览器通过 `nh_sid` Cookie 保持会话。Cookie 包含 `HttpOnly` 和 `SameSite=Lax`，公开地址为 HTTPS 时附加 `Secure`。详见[认证与会话](../01-auth/01-overview.md)。
- 自动化工具使用[个人 API Key](../../02-getting-started/05-api-keys.md)，在请求头中发送 `Authorization: Bearer <key>`，用 `GET /api/me` 检查 `apiKeyScope`。只读写入返回 403 `api_key_read_only`，需要网页登录的操作返回 403 `session_required`。密钥过期或撤销后返回 401。在反向代理上保留 Authorization，避免记录其值。
- 仅公开接口和允许游客访问的接口可不带认证。收到 `must_change_password` 时应先改密。管理员包含 `admin` 和 `superadmin` 两种角色，详见[权限说明](../01-auth/02-permissions.md)。
- 动态响应默认带 `Cache-Control: no-store`。图标、图片预览等接口可单独指定缓存策略。反向代理应保留这些响应头。
- 业务错误一般返回 `error` 和 `message`。框架拦截的无效请求体、网关错误等可能返回其他格式。`204` 和 `304` 不读取 JSON。

| 状态码 | 处理建议 |
| --- | --- |
| `400`、`413`、`422` | 检查字段、编码、内容类型和文件大小 |
| `401`、`403` | 分别检查会话、操作权限或强制改密状态 |
| `404` | 检查对象是否存在且可访问 |
| `409` | 重新读取工作区，核对所操作对象和当前布局 |
| `500`、`503` | 检查服务日志、上游和依赖就绪状态 |

## 二、认证与服务状态

登录和退出直接使用 `/auth` 路径。登录后的本地密码变更接口有 `/api` 前缀。浏览器应沿用发起登录时的站点地址，避免回调时丢失登录流程 Cookie。密码登录触发限流时返回 `400`。SSO 登录触发限流时临时重定向到 `/?nh_sso=rate`。

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| GET | `/auth/status` | 获取 `authenticated`、`ssoEnabled`、`passwordEnabled`、`mustChangePassword`、`ssoSession` 等状态 |
| GET | `/api/config/public` | 公开配置，返回 `appName` 和 `ssoEnabled` |
| GET | `/auth/login` | 发起 OIDC 登录，可传 `return_to`，静默登录传 `prompt=none` |
| GET | `/auth/callback` | 处理身份提供方回调，校验登录流程，成功后建立会话并跳转 |
| POST | `/auth/password` | 提交 `username` 和 `password`。仅启用本地登录且已设置密码的超级管理员可用，成功返回 `204` |
| POST | `/api/auth/password/change` | 需登录且已有本地密码。字段名为 `current_password`、`new_password` |
| POST | `/auth/logout` | 销毁当前会话并清除 Cookie，返回 `204` |
| GET | `/api/healthz` | 进程存活时返回文本 `OK` |
| GET | `/api/readyz` | 检查 PostgreSQL 和 Redis，可通过 `app.readyz_check_storage` 启用存储探测，返回 `200` 或 `503` |

## 三、工作区与布局

工作区按当前会话返回可见数据。布局变动可能同时影响源分类、目标分类和文件夹子项，客户端应使用服务端返回的受影响分类数据更新本地状态。

### 1、工作区读取与写权限

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| GET | `/api/workspace` | 读取工作区及偏好。允许未登录游客访问 |

返回字段包括 `groups`、`icons`、`widgets`、`preferences`、`iframeWhitelist` 和 `guest`。图标的 `folderItems` 包含文件夹子项。携带上次的 `ETag` 作为 `If-None-Match` 时，内容未变可返回 `304`。

| 身份 | 可见分类 | 可编辑范围 |
| --- | --- | --- |
| 未登录游客 | 推送给全体或游客角色的分类 | 只读 |
| 普通用户 | 本人拥有、无所有者或推送目标匹配的分类 | 非推送分类须本人拥有。推送分类须属于推送目标且开启 `pushAllowEdit` |
| 管理员 | 全部分类 | 全部分类 |

以响应中的 `readOnly` 控制编辑入口。服务器会再次校验写权限，跨分类操作需要同时拥有两边的写权限。

### 2、工作区写入与历史

下列接口均要求登录。模板导入只创建新分类，布局操作则在事务中更新现有分类。

| 方法 | 路径 | 参数与结果 |
| --- | --- | --- |
| POST | `/api/workspace/starter` | 只传模板 `name`，例如 `{"name":"AI 首页"}`。同名时自动加序号，返回 `201` 和新分类的 `id` |
| POST | `/api/workspace/drop` | 提交一次拖放或解散文件夹，返回布局结果 |
| POST | `/api/workspace/batch` | 传 `ids`、`sourceGroupId`、`targetGroupId`、`merge`，返回布局结果 |
| GET | `/api/workspace/history` | 当前用户未过期的记录，按时间倒序返回 `undoId`、`groupIds`、`operation`、`createdAt` |
| POST | `/api/workspace/drop/undo` | 提交 `undoId`，成功后返回恢复的布局，`undoId` 为 `null` |

布局结果包含 `groupIds`、`icons`、`widgets` 和可空的 `undoId`。替换 `groupIds` 对应分类的图标与小组件，保留其他分类。每位用户最多保留最近 10 条记录，单条有效期 30 分钟。撤销前会检查当前权限及受影响分类的布局。记录已使用、过期或布局已变化时可返回 `409`，避免覆盖后续编辑。

批量操作的 `ids` 为不重复的顶层图标或文件夹 ID。`merge=false` 表示跨分类移动 1 至 100 项。`merge=true` 表示在同一分类合并 2 至 100 项。顺序以当前网格为准。

### 3、拖放请求

以下示例把一个图标移动到另一分类的第二个位置。使用实际对象 ID 替换示例 UUID。

```json
{
  "kind": "icon",
  "id": "11111111-1111-4111-8111-111111111111",
  "sourceGroupId": "22222222-2222-4222-8222-222222222222",
  "targetGroupId": "33333333-3333-4333-8333-333333333333",
  "index": 1
}
```

| `kind` | `id` 指向 | 操作规则 |
| --- | --- | --- |
| `icon` | 顶层图标或文件夹 | 指定 `targetId` 时与目标图标合并或加入目标文件夹。合并文件夹时移入其成员 |
| `folder-item` | 文件夹子项 | 必传 `sourceFolderId`。省略 `targetId` 时移到桌面，指定时移入目标，亦可在原文件夹内调整位置 |
| `widget` | 小组件 | 不接受 `targetId`，搜索组件不能通过此接口拖动 |
| `dissolve` | 文件夹 | 在原分类解散，不传 `targetId` |

`index` 从 0 开始，在移除源项后计算，省略时追加。仅 `folder-item` 传 `sourceFolderId`。详见[网格与拖放](../06-grid/01-overview.md)和[默认分类与模板](../04-frontend/03-starter-groups.md)。

## 四、分类、图标和小组件

以下接口要求登录。编辑、删除和排序需要对应分类可写。跨分类拖放优先使用工作区接口。旧版排序和合并接口仍可使用。

### 1、分类与图标

| 方法 | 路径 | 用途与关键字段 |
| --- | --- | --- |
| POST | `/api/groups` | 传 `name` 和可选的 `icon` 创建分类 |
| PATCH、DELETE | `/api/groups/{id}` | 修改名称或图标，或删除分类及其内容 |
| POST | `/api/groups/reorder` | `order` 为分类 ID 列表。普通用户写入个人侧栏顺序，管理员修改全局顺序 |
| POST | `/api/groups/{id}/reorder-items` | `order` 中每项含 `id`、`type`，可带 `x`、`y`。类型为 `icon` 或 `widget` |
| POST | `/api/icons` | 创建站点图标，传 `groupId` 和 `name`，可带 `url`、`size`、`imageUrl` 等 |
| PATCH、DELETE | `/api/icons/{id}` | 编辑或删除顶层图标、文件夹 |
| PATCH、DELETE | `/api/icons/{id}/items/{item}` | 编辑或删除指定文件夹子项，返回可撤销的布局结果 |
| POST | `/api/icons/reorder` | 按 `groupId` 和 `order` 调整图标顺序 |
| POST | `/api/icons/{id}/reorder-folder-items` | `order` 为文件夹子项 ID 列表 |
| POST | `/api/icons/{id}/merge-into/{target}` | 把源图标合入目标，返回目标图标视图 |
| POST | `/api/icons/{id}/extract-item/{target}` | 从文件夹提取指定子项，按旧协议返回原文件夹和提取出的图标 |

### 2、小组件与数据源

| 方法 | 路径 | 用途与关键字段 |
| --- | --- | --- |
| POST | `/api/widgets` | 创建组件，传 `groupId`、`widget`，可传 `wSpan`、`wRow`、`config` |
| PATCH、DELETE | `/api/widgets/{id}` | 更新尺寸、配置、排序或分类，或删除组件 |
| GET | `/api/widgets/weather` | 传 `city` 或 `lat` 和 `lon`。配置和风天气密钥后优先使用和风天气，否则使用 Open-Meteo。检查 `source` 识别回退数据 |
| GET | `/api/widgets/feeds/{source}` | 登录后读取行情、赛事、汇率或新闻。[来源和缓存](../05-widgets/03-feeds.md)包括时间戳与上游失败规则 |
| GET | `/api/widgets/hot` | `source` 支持 `weibo`、`zhihu`、`bilibili`、`juejin`，返回热榜数组 |
| GET | `/api/widgets/music/search` | 按 `q` 和可选的 `limit` 搜索，返回 `songs` |
| GET | `/api/widgets/music/song/{id}` | 按曲目 ID 重定向至播放地址 |

组件字段和可用类型见[小组件说明](../05-widgets/01-overview.md)。

## 五、个人资料、偏好和消息

这些接口只针对已登录用户本人。分类迁移使用管理员分类导入导出，个人数据导出格式单独提供。

| 方法 | 路径 | 用途与关键字段 |
| --- | --- | --- |
| GET、PATCH | `/api/me` | 读取账号资料，更新 `displayName` 或 `avatarUrl` |
| GET、POST | `/api/me/api-keys` | 仅本人网页会话。列表无密钥原文。传 `name`、可选 `scope`（read 或 write）、`expiresInDays`，返回 201 和一次性 `key` |
| DELETE | `/api/me/api-keys/{id}` | 仅本人网页会话。撤销本人的密钥。三个操作均可传 `ownerId` 防止切换账号后误操作，POST 使用请求体，其他使用查询参数 |
| GET | `/api/me/export` | 导出当前用户的个人数据，返回 JSON |
| GET、PATCH | `/api/me/preferences` | 读取或部分更新 `tweaks`、`customEngines`、`pushedGroupWallpapers`、`sidebarOrder` |
| GET、POST | `/api/me/engines` | 查询搜索引擎或添加自定义引擎，创建时传 `name`、`url` 和可选的 `color`、`label` |
| DELETE | `/api/me/engines/{id}` | 删除自定义引擎 |
| GET | `/api/me/messages` | 获取本人可见消息 |
| POST | `/api/me/messages/{id}/read` | 标记单条消息已读 |
| POST | `/api/me/messages/read-all` | 标记全部已读 |

## 六、图标、壁纸与文件

除上传外，本节接口允许游客访问。引用用户上传的资源时应保存 `/uploads/` 路径，避免将临时签名地址写入偏好或导出数据。

| 方法 | 路径 | 用途与关键字段 |
| --- | --- | --- |
| POST | `/api/upload` | 需登录。使用 `multipart/form-data`，首个字段为图片或视频。`purpose` 常用 `icon`、`avatar`、`wallpaper`，请求体上限由 `app.upload_max_mb` 控制 |
| GET | `/uploads/{*path}` | 临时重定向至对象存储的预签名 URL，重定向响应禁止缓存 |
| GET | `/api/favicon/search` | 按 `url` 返回真实图片候选的 `url` 和 `source`，无结果返回空数组 |
| GET | `/api/favicon` | 按 `url`、可选 `sz` 和 `asset` 返回图片，抓取无结果时回退字母图 |
| GET | `/api/wallpapers` | 按 `mediaType`、`sourceId`、`q`、`limit`、`offset` 筛选，默认每页 24 项，最多 100 项，返回 `items` 和 `total` |
| GET | `/api/wallpapers/{id}` | 按 ID 读取壁纸元数据及稳定地址 |
| GET | `/api/wallpapers/{id}/preview` | 返回 JPEG 预览，`size=screen` 取屏幕预览。客户端应在预览不可用时回退原图 |
| GET | `/api/wallpaper-sources` | 列出有可用缓存的公开壁纸来源 |

图片缓存与私有站点限制详见[站点图标与自动获取](./02-site-icons.md)。

## 七、管理后台

本节默认要求管理员权限。SSO 配置仅超级管理员可读写。图库列表和图库图标列表另有登录用户只读例外。普通用户可使用的接口不会因路径含 `/admin/` 而自动具备写权限。

### 1、概览、账号与配置

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| GET | `/api/admin/dashboard` | 汇总用户、角色、分类、图标、组件、壁纸、预览就绪与重试数量，以及近期审计记录 |
| GET | `/api/admin/users` | 查询用户、角色及绑定状态 |
| PATCH、DELETE | `/api/admin/users/{id}` | 更新 `role` 或 `displayName`。仅超级管理员可授予超级管理员角色。不能删除本人或超级管理员 |
| GET | `/api/admin/audit` | 按 `kind` 筛选，`q` 匹配动作、目标或操作者。`limit` 默认 200、最高 500，`offset` 默认 0 |
| GET、PATCH | `/api/admin/settings` | 读取或按键更新全局设置。`sso` 键由独立接口维护 |
| GET、PATCH | `/api/admin/sso` | 仅超级管理员。读取时用 `clientSecretSet` 表示密钥状态。更新时省略 `clientSecret` 或传空字符串会保留原密钥 |

### 2、分类分发和站内通知

推送与消息共用目标字段。`targetType` 为 `all` 时发给全体，为 `role` 时传 `targetRole`，为 `user` 时传 `targetUserId`。

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| POST、DELETE | `/api/admin/groups/{id}/push` | 发布或撤销分类推送，发布时可传 `pushAllowEdit` |
| GET | `/api/admin/groups/{id}/export` | 导出分类、图标、文件夹子项、小组件及可打包资源 |
| POST | `/api/admin/groups/import` | 提交分类导出 JSON，在当前账号下新建未推送分类 |
| GET、POST | `/api/admin/messages` | 查询或创建站内消息。创建时传 `title`、`content`、`level` 和目标字段，可带 `linkUrl`、`expiresAt` |
| DELETE | `/api/admin/messages/{id}` | 删除指定消息 |

### 3、图库与图标源

图库用于管理已入库的图标。图标源用于抓取或手工登记远程资源。两类对象各自有独立 ID。

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| GET、POST | `/api/admin/icon-libraries` | **登录用户可读**。管理员可传 `name` 和可选 `description` 创建图库 |
| DELETE | `/api/admin/icon-libraries/{id}` | 删除图库 |
| GET | `/api/admin/icon-libraries/{id}/export` | 导出图库与图标数据 |
| POST | `/api/admin/icon-libraries/import` | 导入图库导出数据 |
| POST | `/api/admin/icon-libraries/{id}/icons` | 批量提交 `sha256`、`name`、`url`、`size`、`contentType` 组成的对象数组 |
| GET | `/api/admin/icons` | **登录用户可读**。按 `libraryId`、`userUploadsOnly`、`search` 查询图库图标。`userUploadsOnly=true` 表示未分配到图库的上传项，不限定上传人 |
| PATCH、DELETE | `/api/admin/icons/{id}` | 重命名或删除图库图标 |
| GET、POST | `/api/admin/icon-asset-sources` | 列出或创建图标源 |
| PATCH、DELETE | `/api/admin/icon-asset-sources/{id}` | 修改或删除图标源 |
| POST | `/api/admin/icon-asset-sources/{id}/fetch` | 启动后台抓取 |
| POST | `/api/admin/icon-asset-sources/{id}/icons` | 手工登记图标数组，每项含 `originalUrl`、`storageKey`、`fileSizeBytes` 和可选 `title` |
| GET | `/api/admin/remote-icon-assets` | 按 `sourceId`、`search`、`limit`、`offset` 查询资源，返回 `items` 与 `total` |
| DELETE | `/api/admin/remote-icon-assets/{id}` | 删除指定图标资源 |

### 4、壁纸源与壁纸资源

壁纸源和图标源的抓取接口都以 `{"status":"started"}` 表示任务已提交。获取结果时重新查询资源列表。手动壁纸源只允许上传。

| 方法 | 路径 | 用途与限制 |
| --- | --- | --- |
| GET、POST | `/api/admin/wallpaper-sources` | 列出或创建壁纸源 |
| PATCH、DELETE | `/api/admin/wallpaper-sources/{id}` | 修改或删除壁纸源 |
| POST | `/api/admin/wallpaper-sources/{id}/fetch` | 对非手动源启动后台抓取 |
| POST | `/api/admin/wallpaper-sources/{id}/upload` | 向手动源提交 `multipart/form-data`，请求体上限 200 MiB |
| GET | `/api/admin/remote-wallpapers` | 按 `sourceId`、`mediaType`（`image` 或 `video`）及 `search`（标题或作者，不区分大小写的字面匹配）筛选，`limit`、`offset` 分页，返回 `items` 与 `total` |
| PATCH、DELETE | `/api/admin/remote-wallpapers/{id}` | 更新壁纸的 `title` 或删除资源 |

## 八、服务中心

以下接口要求已登录且不为访客。普通成员只可管理自己的私有入口。管理员可设置探测目标和共享，超级管理员可管理所有共享服务。权限和状态定义见[服务中心](../07-services/01-overview.md)。

| 方法 | 地址 | 结果 |
|---|---|---|
| GET | `/api/services` | 当前成员可见的 `spaces`、`items`、可用目标 `targets` 和自动选网主机 `localHosts`。普通成员的目标列表为空 |
| POST | `/api/services` | 新增服务，返回新记录 |
| PUT | `/api/services/{id}` | 完整替换可编辑字段，返回更新后的记录 |
| DELETE | `/api/services/{id}` | 删除服务，返回 204 |
| POST | `/api/services/{id}/check` | 请求异步检查，返回 204。维护中或所有目标均在检查或冷却时返回 409 |
| GET | `/api/services/{id}/history` | 有管理权限时返回 `samples` 与 `uptime24h`、`uptime7d`、`uptime30d`，按有效样本百分比计算，缺少样本时为 null |

创建与编辑都使用以下字段。地址至少填写一个，目标必须引用[服务配置](../07-services/02-targets.md)中的 ID。目标的真实 URL 和令牌只保存在服务端配置与环境变量中。

```json
{
  "name": "家庭相册",
  "description": "",
  "category": "照片",
  "publicUrl": "",
  "localUrl": "http://photos.lan:2283",
  "publicTarget": "",
  "localTarget": "",
  "shared": false,
  "shareLocal": false,
  "maintenance": false
}
```

返回记录另含 `id`、`canEdit`、`external` 和 `internal`。未绑定或不可见的检查为 null。时间戳 `checkedAt` 使用 Unix 秒，0 表示尚无数据。只读成员只能查看授权入口和状态摘要。审计类型 `service` 对应 `service.create`、`service.update`、`service.delete`、`service.check`。个人导出新增 `services` 数组，不含目标或历史。

### 1、工作空间与监控接口

| 方法 | 地址 | 结果 |
|---|---|---|
| POST | `/api/service-spaces` | 创建个人空间，返回 `id`。提供 `restore` 时在同一事务恢复为私有副本 |
| PUT | `/api/service-spaces/{id}` | 所有者按当前 `revision` 更新名称、顺序和成员 |
| DELETE | `/api/service-spaces/{id}?revision=N` | 删除匹配版本的空间及关联，保留服务 |
| GET | `/api/services/discovery` | 管理员预览部署端指定的清单，不直接访问 Docker |
| GET、PUT、DELETE | `/api/portal` | 管理员读取本人状态页、发布、撤销 |
| GET | `/api/admin/fleet` | 管理员读取本人的设备与事件 |
| POST | `/api/fleet/report` | 用每个监控项的独立 Bearer 令牌上报，无需浏览器会话 |

空间主体为 `name`、`revision`（新建时 0）、按序的 `serviceIds` 和 `readers` 用户名数组。仅管理员可以添加成员。参见[模板字段与权限](../07-services/06-spaces.md)、[设备注册和撤销](../07-services/04-fleet.md)、[依赖及公开接口](../07-services/05-portal.md)。

## 九、相关文档

数据结构和前端调用方式可继续查阅[数据库表结构](../02-database/02-schema.md)、[前端概述](../04-frontend/01-overview.md)和[配置文件](../../03-config/01-config-file.md)。其他入口见[文档中心](../../README.md)。
