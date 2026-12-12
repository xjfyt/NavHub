# NavHub 后台、服务中心与实例配置

以下路径均为站点根路径。按已部署版本核对 `backend/src/routes.rs`、`backend/src/{integrations,resources}/mod.rs` 和对应 handler。仓库开发版的自动化和资源接口可能尚未进入已装镜像。处理管理操作时先用 `nh inspect` 检查 apiKeyScope、角色和能力位。可用 `nh resources 关键词` 查 [业务接口索引](resources.md)，写操作还需要读写 Key 和 `--apply`。涉及发布、外发、重启时，核对用户授权的对象及影响范围。

## 个人资料和素材

- `PATCH /api/me` 只传要改的 `displayName`、`avatarUrl`。个人搜索引擎用 `GET /api/me/engines` 去重，`POST` 同路径传 `{"name":"文档","url":"https://docs.example.com/search?q={q}"}`，返回完整列表。删除用 `DELETE /api/me/engines/{id}`。
- 头像、图标、壁纸用 `POST /api/upload?purpose=avatar`（或 `icon`、`wallpaper`），multipart 单文件。需有效对象存储，受 `app.upload_max_mb` 限制。引用返回的稳定 `url`，避免保存临时签名链接。图标上传会按 SHA-256 去重并进入图库，素材可能对他人可见。
- 个人消息用 `GET /api/me/messages`，按 ID 查看内容及 readAt。用户明确要求标记时，向 `/api/me/messages/{id}/read` 或 `/api/me/messages/read-all` POST 空请求体，再核对已读状态。
- 图库与桌面图标分开管理。先查 `GET /api/admin/icon-libraries` 和 `GET /api/admin/icons?libraryId={id}`。管理员用 `POST /api/admin/icon-libraries` 传 `{"name":"团队"}`，再向 `/api/admin/icon-libraries/{id}/icons` POST 数组，每项包含 `sha256,name,url,size,contentType`。逐项回读，批次中途失败可能已部分入库。库的 `/{id}/export` 和 `/import` 处理元数据，迁移时另查文件是否可访问。
- 管理员可在 `/api/admin/wallpaper-sources`、`/api/admin/icon-asset-sources` 查找或新增来源，按 ID PATCH。手动壁纸源可传 `{"name":"本地","siteUrl":"","scraperType":"manual","sourceType":"both"}`，POST 到该来源的 `/{id}/upload` 上传单文件。联网来源按前端 `components/admin/{wallpaper-library,icon-asset-library}/constants.ts` 选择适配器。创建默认启用，未获抓取授权时传 `enabled:false`。已启用来源的 `POST .../{id}/fetch` 只表示排队，回读 `lastFetchedAt` 与 `/api/admin/remote-wallpapers` 或 `/api/admin/remote-icon-assets` 确认。

## 系统、公告和单点登录

- `GET/PATCH /api/admin/settings` 中的 `public_access`、`developer_mode`、`auto_assign_user_role`、`enable_drag_sort`、`enable_iframe_preview`、`enable_audit_log` **只保存开关值**。访客内容走分类推送，预览看图标和目标站嵌入策略，审计保留天数走 `app.audit_retention_days`。见 `frontend/src/components/admin/tabs/Settings.tsx`。设置内容进入审计，勿写入秘密。
- 公告先查 `GET /api/admin/messages`。获发送授权后向同路径 POST `title,content,level,targetType`，级别选 `info/success/warning/error`。目标 `all` 无附加字段，`role` 加 `targetRole`，`user` 加 `targetUserId`。可传 RFC 3339 格式的 `expiresAt`。核对返回 ID 和受众，超时先回查，避免重复发送。
- 仅超级管理员可 `GET/PATCH /api/admin/sso`。已有数据库配置优先于文件。读取 `clientSecretSet`，保留原密钥时省略 `clientSecret`。核对 `issuer,clientId,redirectUri,scopes`，scopes 传字符串数组。自定义发现和端点用 `discoveryUrl,jwksUri,authorizeUrl,tokenUrl,userinfoUrl`。回调通常为站点的 `/auth/callback`。保留可用登录路径，回查 `/auth/status`，其他副本缓存约 30 秒。成功保存不代表身份提供方已完成登录验证。见 `backend/src/auth/sso_cache.rs` 和 `handlers/admin/sso.rs`。

## 服务、工作空间和状态页

检查 `serviceCenterAllowed`，再 `GET /api/services` 读取 `items,spaces,targets,localHosts`。网站图标、服务、后台检查目标各自独立。按名称、入口、ID 去重。新增用 `POST /api/services`，更新限 `canEdit` 项，用 `PUT /api/services/{id}`，从新读的对象提取以下十个字段，再合并变更，勿回传计算字段。

```json
{"name":"文档","description":"","category":"工作","publicUrl":"https://docs.example.com","localUrl":"","shared":false,"shareLocal":false,"maintenance":false,"publicTarget":"","localTarget":""}
```

- 至少一个 HTTP(S) 入口。管理员可共享或绑定 `targets[].id`，绑定须有对应入口。共享给有服务中心权限的成员，内网另需 `shareLocal:true`。启动或恢复检查可能自动排队。按需 `POST /api/services/{id}/check`，查目录样本时间和 `GET /api/services/{id}/history`，不要将已排队或旧样本当作成功。浏览器网络选择和当前空间保存在本机，参见 `frontend/src/services/ServiceCenter.tsx`。
- `POST /api/service-spaces` 传 `{"name":"工作","serviceIds":[],"readers":[],"revision":0}`，按顺序填入服务 UUID。更新用 `PUT /api/service-spaces/{id}` 携带当前 `revision` 和完整两个数组，冲突时重读再合并。只有管理员可指定读者，填其他成员的用户名，且只能包含已共享服务。空间只做筛选，无法把服务访问权限定给读者。见 `backend/src/handlers/services/spaces.rs`。
- 从外部清单恢复服务时，只在新建的私有空间请求中传 `restore` 数组，`serviceIds` 和 `readers` 传空数组。每项仅包含 `name,category,description,publicUrl,localUrl`。回查新空间和服务 ID，避免重复导入。删除空间用 `DELETE /api/service-spaces/{id}?revision=N`，N 取当前版本。
- 个人依赖用 `GET /api/portal/edges`，`PUT/DELETE /api/portal/edges/{consumer}/{provider}` 表示前者依赖后者，禁止环路。公开状态页另查 `servicePublishingAllowed` 与 `GET /api/portal`。获授权后 PUT `revision,title,webhook,items`，首次 revision 为 null，后续用 `page.revision`。items 为 1–32 个 `{entryId,alias}` 对象，只选可管理、已共享且有公网入口及有效公网检查目标的服务。公开别名避免泄露内网名称。Webhook 需超级管理员与可用通道。核对 `/status/{page.id}`。见 `backend/src/handlers/portal/`。

## 监控、自动化和资源

- 主机和备份归当前管理员。查 `GET /api/admin/fleet` 及 `GET /api/admin/monitor/alerts`。设备登记 `POST /api/admin/fleet` 如 `{"name":"本机","kind":"host","deadlineSecs":180,"threshold":90}`，也支持 `backup`。deadlineSecs 为 60–2678400，threshold 为 1–100。登记或 POST 到 `/api/admin/fleet/{id}/rotate` 轮换均需 `--out 新私有文件`。一次性令牌只交给指定采集器的受保护配置，不在命令输出中展示。检查 `lastSeen`。PATCH 设备仅支持 `{"minutes":30}` 静默，0 取消。确认未结束告警用 `POST /api/admin/monitor/alerts/{id}/ack`，回查 `acknowledgedAt`。套餐、位置、面板属于偏好 `monitorPlans,monitorBoard`，先合并旧对象，保留其他主机。参见 `frontend/src/services/monitor/`。
- 先查 `GET /api/admin/integrations`。每日站内巡检用 `POST /api/admin/integrations/daily`，北京时间 08:00 传 `{"hourUtc":0}`，核对 `daily.nextAt`。-1 会删除计划和末次报告。外发渠道需 `[[integrations.channels]]` 配置 `owner_id,kind,credential_env` 并注入对应环境变量，确认收件人与外发授权后方可 POST 同前缀的 `/channel`，如 `{"kind":"feishu","enabled":true}`。模型分析按 `[integrations.assistant]` 授权，`/preview` 接受 `{"intent":"triage"}`，先展示接收端、模型与内容，用户确认后才可在 5 分钟内向 `/ask` POST 本次的 `nonce` 和 `confirmed:true`，优先用原生确认页面。测试用模拟投递。
- `[services.resources]` 指定管理员 `owner`，域名、镜像和搜索源合计最多 48 项。按 `config.example.toml` 配置，查 `GET /api/services/resources`、`GET /api/services/search-sources`。非指定管理员可能只看到空列表，不能据此断言实例未配置。link 源用 HTTPS origin 和含 `{query}` 的同源路径模板，区别于个人引擎的 `{q}`。outline/openlist 需服务端 `NAVHUB_SEARCH_*` 变量。查询 `POST /api/services/search` 传 `source,query`，注意搜索词可能外发。详见项目 `docs/04-modules/07-services/` 的 08、16、17、18 章。

## 部署配置和验证

1. 按 `backend/src/config.rs` 确定生效文件，依次看 `NAVHUB_CONFIG`、进程工作目录及其上级的 `config.toml`。检查 `NAVHUB__节__键` 覆盖及实际挂载。仓库 Compose 用 `docker-compose.config.yaml` 挂载宿主配置。保留原项目名、覆盖文件和卷。只改目标字段，备份到私有目录。示例文件不写真实值。
2. 标题为 `[app].site_name`，站点地址为 `[server].public_url`。服务中心白名单 `[services].allowed_user_ids` 使用已绑定 SSO 的本地 UUID，空数组只允许管理员，省略则允许所有已登录非访客。设置名单会停用公开状态页及其 Webhook。内网自动切换 `local_hosts` 填访问 NavHub 的主机名，不带端口。检查目标 `[[services.targets]]` 需 `id,label,kind,url` 四项，id 唯一，间隔 30–3600 秒，依 `backend/src/service_probe/config.rs` 核对。Docker 清单只读挂载绝对 JSON 路径到 `discovery_file`，管理员从 `GET /api/services/discovery` 核对候选，避免给应用挂载 Docker Socket。
3. 校验 TOML 语法及 Compose 配置（原参数加 `config --quiet`）。经授权按原方式重启应用或重建更换环境变量的容器。检查 `GET /api/readyz`、`GET /api/config/public` 和对应业务接口。默认就绪检查不覆盖对象存储，上传需单独验证。未重启、缺外部依赖或未实测时明确标注。若加载失败，恢复原配置及环境，再按相同步骤验证。
