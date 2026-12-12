# NavHub 业务接口索引

用 `nh resources 壁纸`、`nh resources service-spaces` 或 `nh resources DELETE` 离线检索。省略关键词列出全部。接口对应同一 Git 版本的后端。将路径中的占位符换成查询所得实际 ID，查询参数做 URL 编码，含问号的路径加引号。示例详见 [桌面操作](desktop.md)、[权限和推送](sync.md)、[服务与后台](advanced.md)。

## 使用范围

- `nh api GET /api/me` 核对本人。公开查询可加 `--guest` 单独核对匿名视角。其他接口需要个人 Key。只读 Key 限 GET。其他方法用读写 Key 并显式指定 `--apply`，包括搜索、抓取、预览类 POST。JSON 请求体用 `--data -` 或私有文件，上传用 `--upload`。导出和设备令牌用 `--out` 写入新建的私有文件。
- “成员”指已登录非 guest。“可编辑组”看工作区 readOnly，跨组操作同时检查两组。“服务成员”看 serviceCenterAllowed，服务、监控、集成及资源检索还受此限制。管理员含超级管理员。权限不足时报告当前角色、Key 范围和所需权限，保留可读部分。
- 写入前后查同一资源的 GET 列表，按 ID 核对。无专用列表的桌面变更查 `/api/workspace`，个人偏好查 `/api/me/preferences`，服务及空间查 `/api/services`。有 revision 的操作发生冲突时重新读取并合并。
- 浏览器登录、改密、个人 Key 管理只用站点界面。设备上报 `/api/fleet/report` 由独立采集器处理。供浏览器展示的上传文件、公开状态页和音频跳转不转发 Key。部署级参数按 [实例配置](advanced.md#部署配置和验证) 处理。

## 站点、账户与偏好

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET | /api/config/public | 公开 | 站点名称、SSO 开关等公开配置 |
| GET | /api/healthz | 公开 | 后端存活状态码 |
| GET | /api/readyz | 公开 | 就绪状态码，另行验证上传或外部集成 |
| GET/PATCH | /api/me | 本人 | 查 id、role、apiKeyScope、服务能力。修改 displayName、avatarUrl 后回读 |
| GET | /api/me/export | 本人 | 导出个人数据至 --out，分组仅含本人拥有的内容 |
| GET/PATCH | /api/me/preferences | 本人 | 偏好 ownerId、tweakDelta、removeTweaks，含场景、布局、主题、壁纸、Dock 和监控面板。另可传 customEngines、pushedGroupWallpapers、sidebarOrder。保留完整嵌套对象 |
| GET/POST | /api/me/engines | 本人 | 搜索引擎 name、含 {q} 的 url，可选 label、color，核对返回数组 |
| DELETE | /api/me/engines/{id} | 本人 | 删除搜索引擎，回查默认引擎引用 |
| GET | /api/me/messages | 本人 | 查站内消息、已读状态，最多 200 条 |
| POST | /api/me/messages/read-all | 本人 | 全部消息标为已读，无请求体，回查消息 |
| POST | /api/me/messages/{id}/read | 本人 | 单条消息已读，无请求体，回查消息 |

## 分组、图标、文件夹与布局

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET | /api/workspace | 公开或本人 | 工作区 guest、groups、icons、widgets、preferences、iframeWhitelist。核对 ownerId、readOnly、推送与当前场景 |
| POST | /api/groups | 成员 | 新建分类 name、icon，记录组 id |
| PATCH/DELETE | /api/groups/{id} | 可编辑组 | 分组改 name、icon。删除影响整组，回读工作区及场景引用 |
| POST | /api/groups/reorder | 成员 | 分类顺序 order 为组 ID 数组。管理员改全局，普通用户写 sidebarOrder，个人排序优先用场景 |
| POST | /api/groups/{id}/reorder-items | 可编辑组 | 组内混排 order 列出所有顶层图标与非 search 组件的 type、id、x、y |
| GET | /api/workspace/history | 本人 | 可撤销布局历史，最近 10 条，30 分钟有效 |
| POST | /api/workspace/batch | 可编辑组 | 批量图标 ids、sourceGroupId、targetGroupId、merge。同组合并或跨组移动，记下 undoId |
| POST | /api/workspace/starter | 成员 | 按 name 导入内置精选分类，每次新建，回读新组 ID |
| POST | /api/workspace/drop | 可编辑组 | 拖动、移动、合并或解散文件夹。kind、id、sourceGroupId、targetGroupId，按需加 sourceFolderId、targetId 或 index，记录 undoId |
| POST | /api/workspace/drop/undo | 本人且可编辑组 | 用 undoId 撤销布局，冲突时重读历史和两组内容 |
| POST | /api/icons | 可编辑组 | 新建网站图标 groupId、name、url，可选 size、imageUrl、letter、color，保存新 ID |
| PATCH/DELETE | /api/icons/{id} | 可编辑组 | 改图标 name、url、imageUrl、size、imageStyle 等。删除前确认文件夹子项，回查 Dock |
| PATCH/DELETE | /api/icons/{id}/items/{item} | 可编辑组 | 修改或删文件夹子项，id 为文件夹，item 为子项。回读 folderItems 和剩余顶层图标 |
| POST | /api/icons/{id}/merge-into/{target} | 可编辑组 | 合并图标到目标图标或文件夹，无请求体，回查目标子项 |
| POST | /api/icons/{id}/extract-item/{target} | 可编辑组 | 将文件夹 id 中的子项 target 移至同组顶层，无请求体，回查剩余子项 |
| POST | /api/icons/reorder | 可编辑组 | 仅图标排序 groupId、order 为图标 ID 数组。与组件混排用分组 reorder-items |
| POST | /api/icons/{id}/reorder-folder-items | 可编辑组 | 文件夹排序 order 为完整子项 ID 数组，回查 folderItems |

## 小组件、上传与素材查询

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| POST | /api/widgets | 可编辑组 | 新建组件 groupId、widget、wSpan、wRow、config，类型和尺寸查 nh catalog，回读并核验渲染 |
| PATCH/DELETE | /api/widgets/{id} | 可编辑组 | 修改组件 wSpan、wRow、完整 config，类型不可改。删除前保存内容 |
| GET | /api/widgets/weather | 登录 | 天气查 city 或 lat、lon，核对实际地点 |
| GET | /api/widgets/feeds/{source} | 登录 | 组件源 stocks、exchange、top、hn、nba、eng.1、esp.1、ger.1、ita.1、fra.1 |
| GET | /api/widgets/hot | 登录 | 热搜 source 可用 weibo、zhihu、bilibili、juejin |
| GET | /api/widgets/music/search | 登录 | 音乐搜索 q、limit，核对歌曲 ID |
| GET | /api/widgets/music/song/{id} | 登录 | 音乐播放跳转用浏览器验证，CLI 不跟随重定向 |
| POST | /api/upload | 成员 | 上传图片，查询参数 purpose 取 icon、avatar、wallpaper。用 --upload 传单文件，核对响应 url 再更新引用 |
| GET | /api/favicon | 公开 | 网站图标代理，url 为编码后的站点源，可选 sz、asset。用 --out 验证图片或字符回退 |
| GET | /api/favicon/search | 公开 | 搜索网站图标，url 传编码后的站点源。核对候选 url、source |
| GET | /api/wallpaper-sources | 公开 | 壁纸源列表，核对来源 ID 和数量 |
| GET | /api/wallpapers | 公开 | 壁纸列表 limit、offset、mediaType、sourceId、q，核对 items、total |
| GET | /api/wallpapers/{id} | 公开 | 获取壁纸详情 url、mediaType，设置个人壁纸后回读偏好 |
| GET | /api/wallpapers/{id}/preview | 公开 | 壁纸预览可带 size=screen，用 --out 保存图片 |

## 权限、共享与后台

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET | /api/admin/dashboard | 管理员 | 后台统计概览 |
| GET | /api/admin/users | 管理员 | 账号、角色列表，按 username 确认用户 ID |
| PATCH/DELETE | /api/admin/users/{id} | 管理员 | 改 displayName 或 role。超管升降限超管。改角色撤销目标会话和 Key，删用户会级联删除，回查用户及分组 |
| POST/DELETE | /api/admin/groups/{id}/push | 管理员 | 分组推送 targetType 为 all、role 或 user，按需加 targetRole、targetUserId，明确 pushAllowEdit。删除表示撤回，核对受众与匿名视图 |
| GET | /api/admin/groups/{id}/export | 管理员 | 分组导出用 --out，核对 group、icons、widgets 和资产 |
| POST | /api/admin/groups/import | 管理员 | 导入原始分组包，新 ID 不保留推送，回查工作区 |
| GET | /api/admin/audit | 管理员 | 审计过滤 kind、q、limit、offset，核对操作与操作者 |
| GET/POST | /api/admin/messages | 管理员 | 公告 title、content、level、targetType，按需加 targetRole、targetUserId、linkUrl、expiresAt。发送后查 ID 和受众 |
| DELETE | /api/admin/messages/{id} | 管理员 | 删除公告，回查消息列表 |
| GET/PATCH | /api/admin/settings | 管理员 | 后台设置传键值对象，回读开关。部署参数另查 TOML |
| GET/PATCH | /api/admin/sso | 超级管理员 | SSO 配置 enabled、issuer、clientId、redirectUri、scopes，沿用密钥时省略 clientSecret。查 clientSecretSet，再核验浏览器登录 |

## 图库、壁纸源与图标源

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET/POST | /api/admin/icon-libraries | 登录读，管理员写 | 图标库 name、description，回查图库 ID |
| DELETE | /api/admin/icon-libraries/{id} | 管理员 | 删除图标库，复查图库和素材引用 |
| GET | /api/admin/icon-libraries/{id}/export | 管理员 | 导出图标库元数据用 --out，核对 library 和 icons |
| POST | /api/admin/icon-libraries/import | 管理员 | 导入含 library 和 icons 的图标库，核对素材 URL |
| POST | /api/admin/icon-libraries/{id}/icons | 管理员 | 添加图库图标，传数组，每项含 sha256、name、url、size、contentType。按 libraryId 回查 |
| GET | /api/admin/icons | 登录 | 图库图标过滤 libraryId、userUploadsOnly、search |
| PATCH/DELETE | /api/admin/icons/{id} | 管理员 | 修改图库图标 name 或删除，按所属库回查 |
| GET/POST | /api/admin/wallpaper-sources | 管理员 | 壁纸源 name、siteUrl、scraperType、sourceType、enabled，按需配置 fetchBatchSize、cacheTtlHours、fetchIntervalHours |
| PATCH/DELETE | /api/admin/wallpaper-sources/{id} | 管理员 | 按变更字段更新壁纸源，删除前检查关联素材，回查来源列表 |
| POST | /api/admin/wallpaper-sources/{id}/fetch | 管理员 | 壁纸抓取排队，无请求体。查 lastFetchedAt 及远程壁纸列表 |
| POST | /api/admin/wallpaper-sources/{id}/upload | 管理员 | 手动壁纸源用 --upload 上传单个图片或视频，按 sourceId 回查 |
| GET | /api/admin/remote-wallpapers | 管理员 | 后台壁纸过滤 sourceId、search、mediaType、limit、offset |
| PATCH/DELETE | /api/admin/remote-wallpapers/{id} | 管理员 | 改壁纸 title 或删除，回查来源和公开列表 |
| GET/POST | /api/admin/icon-asset-sources | 管理员 | 图标资产源 name、siteUrl，可选 scraperType、enabled 和抓取设置，回查来源 ID |
| PATCH/DELETE | /api/admin/icon-asset-sources/{id} | 管理员 | 修改图标源变更字段或删除，核对来源及素材 |
| POST | /api/admin/icon-asset-sources/{id}/fetch | 管理员 | 图标抓取排队，无请求体，核对 lastFetchedAt 和素材列表 |
| POST | /api/admin/icon-asset-sources/{id}/icons | 管理员 | 关联已存储的图标，传数组，每项含 originalUrl、storageKey、fileSizeBytes、可选 title，按 sourceId 回查 |
| GET | /api/admin/remote-icon-assets | 管理员 | 远程图标过滤 sourceId、search、limit、offset |
| DELETE | /api/admin/remote-icon-assets/{id} | 管理员 | 删除远程图标，回查来源及引用 |

## 服务中心、空间与状态页

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET/POST | /api/services | 服务成员 | 服务目录 items、spaces、targets、localHosts。新建按服务参考的十个字段，管理员可共享和绑定检查目标 |
| PUT/DELETE | /api/services/{id} | 服务项 canEdit | 服务更新传完整十个字段，删除前检查空间、依赖、状态页，按目录回查 |
| GET | /api/services/discovery | 管理员 | 从部署的只读清单查询服务发现候选 |
| GET | /api/services/{id}/history | 服务项 canEdit | 服务检查历史，核对样本时间 |
| POST | /api/services/{id}/check | 服务项 canEdit | 触发服务检查，无请求体，回读目录和历史确认新样本 |
| POST | /api/service-spaces | 服务成员 | 服务空间 name、serviceIds、readers、revision=0，仅管理员可填读者。新建私有空空间可加 restore 数组 |
| PUT/DELETE | /api/service-spaces/{id} | 空间所有者 | 更新传 name、完整 serviceIds、readers、当前 revision。删除用查询参数 revision，回查 spaces |
| GET | /api/portal/edges | 服务成员 | 个人服务依赖图 |
| PUT/DELETE | /api/portal/edges/{consumer}/{provider} | 服务成员 | 添加或移除 consumer 对 provider 的依赖，无请求体，回查依赖图并避免环路 |
| GET/PUT/DELETE | /api/portal | 管理员本人 | 发布状态页需 servicePublishingAllowed。传 revision、title、webhook、items，每项 entryId、alias。撤销后也查公开页 |
| GET | /api/services/resources | 指定管理员 | 域名和镜像资源，核对 services.resources.owner 和配置，无权限返回空数组 |
| GET | /api/services/search-sources | 指定管理员 | 查资源搜索源 ID，无权限返回空数组，凭据在服务端配置 |
| POST | /api/services/search | 指定管理员 | 资源搜索 source、query，搜索词可能外发，核对来源和结果 |

## 监控、告警和集成

| 方法 | 路径 | 权限 | 参数与核对 |
| --- | --- | --- | --- |
| GET/POST | /api/admin/fleet | 管理员本人 | 监控设备登记 name、kind 为 host 或 backup、deadlineSecs、threshold。必须 --out 保存一次性令牌，查 lastSeen |
| PATCH/DELETE | /api/admin/fleet/{id} | 管理员本人 | 监控设备静默 minutes 为 0–10080，0 取消。删除后回查设备列表和面板 |
| POST | /api/admin/fleet/{id}/rotate | 管理员本人 | 轮换监控采集令牌，无请求体，必须 --out 保存，部署后核对新上报时间 |
| GET | /api/admin/fleet/{id}/trends | 管理员本人 | 监控趋势 hours，主机 1、24、168，备份 24、168、720 |
| GET | /api/admin/fleet/{id}/history | 管理员本人 | 监控设备最近 24 小时上报历史 |
| GET | /api/admin/fleet/usage | 管理员本人 | 监控用量数据 |
| GET | /api/admin/monitor/alerts | 管理员本人 | 监控告警列表及确认状态 |
| POST | /api/admin/monitor/alerts/{id}/ack | 管理员本人 | 确认未结束的告警，无请求体，核对 acknowledgedAt |
| GET | /api/admin/integrations | 管理员本人 | 通知渠道、每日巡检、模型助手配置状态 |
| POST | /api/admin/integrations/channel | 管理员本人 | 通知渠道 kind、enabled，需部署配置及外发授权，回查集成状态 |
| POST | /api/admin/integrations/daily | 管理员本人 | 每日巡检 hourUtc 为 0–23，-1 删除计划和报告，核对 daily.nextAt |
| POST | /api/admin/integrations/preview | 管理员本人 | 模型分析 intent 为 triage、capacity、backup。预览 host、model、prompt，保留一次性 nonce |
| POST | /api/admin/integrations/ask | 管理员本人 | 确认外发后 5 分钟内传 nonce 和 confirmed=true，核对 answer，过期重新预览 |
