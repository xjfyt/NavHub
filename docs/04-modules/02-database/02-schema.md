# 数据表与约束

> **对应代码**
> - `backend/migrations/001_init.sql` 至 `backend/migrations/050_personal_api_keys.sql` — PostgreSQL 表、约束与索引
> - `backend/src/models/` — Rust 持久化模型和 API 数据类型
> - `backend/src/handlers/workspace.rs`、`backend/src/handlers/util.rs` — 分类可见性与编辑权限
> - `backend/src/handlers/layout/store.rs` — 布局事务和撤销补丁
>
> **维护提示** — 新增迁移，或修改表、外键、检查约束及清理策略时同步更新
> **最后验证** — 2026-12-12（本机 PostgreSQL 17，执行 001 至 050 和个人密钥生命周期测试）

本文说明[全部迁移](../../../backend/migrations/)执行完成后的结构。SQLx 另行管理 `_sqlx_migrations`，该表不计入业务表。连接、迁移校验、初始化与升级步骤见[数据库连接、迁移与升级](./01-overview.md)。

## 一、账号、偏好与管理

账号通过 UUID 关联桌面和消息。偏好中包含 JSONB 对象和 UUID 数组，数组元素不会随关联表的行删除而自动更新。

| 表 | 主键和关键字段 | 约束与用途 |
|---|---|---|
| `users` | `id`、`username`、`email`、`display_name`、`avatar_url`、`role`、`password_hash`、`casdoor_id`、`must_change_password`、`last_seen_at` | 用户名、邮箱、非空 Casdoor ID 分别唯一。角色为 `superadmin`、`admin`、`user`、`guest` |
| `personal_api_keys` | `id`、`owner_id`、`name`、`prefix`、`key_hash`、`scope`、`created_at`、`expires_at`、`last_used_at` | 摘要唯一，范围为 read 或 write。用户删除时级联删除，角色、密码、SSO 绑定或强制改密触发失效。详见[个人 API Key](../../02-getting-started/05-api-keys.md) |
| `user_preferences` | `user_id` 为主键。另有 `tweaks`、`custom_engines`、`pushed_group_wallpapers` 和 `sidebar_order` | 用户删除时级联删除。分类删除后，侧栏排序和壁纸映射由应用清理 |
| `app_settings` | 文本主键 `key`、JSONB 列 `value`、`updated_at` | 保存系统设置等键值数据 |
| `audit_log` | 自增主键 `id`、`ts`、`actor_id`、`actor_name`、`action`、`target`、`kind`、`detail` | 操作者 ID 没有用户外键，保留期由 `app.audit_retention_days` 控制 |

## 二、桌面、文件夹与整理记录

分类包含图标和小组件。文件夹也是一条图标记录，其子项保存在独立表中。删除分类会级联删除相应的图标、文件夹子项和小组件。

| 表 | 主键和关键字段 | 约束与用途 |
|---|---|---|
| `groups` | `id`、`name`、`icon`、`owner_id`、`pushed`、`sort_order`、`push_target_type`、`push_target_role`、`push_target_user_id`、`push_allow_edit` | 所有者和目标用户都引用 `users.id`，关联用户删除时级联删除对应分类 |
| `icons` | `id`、`group_id`、`is_folder`、`sort_order`、`grid_x`、`grid_y` | 所属分类引用 `groups.id`。坐标允许为空 |
| `folder_items` | `id`、`folder_icon_id`、`sort_order`、`created_at` | 引用 `icons.id`。应用检查父项的文件夹标记，父项删除时子项级联删除 |
| `widgets` | `id`、`group_id`、`widget_type`、`w_span`、`w_row`、`config`、`sort_order`、`grid_x`、`grid_y` | 按分类存放组件类型、尺寸、JSONB 配置与位置 |
| `layout_undo` | 主键 `undo_id`、`actor_id`、`operation`、`group_ids`、`inverse`、`after_hash`、`created_at`、`expires_at` | 操作者删除时级联删除。按用户及创建时间查询历史，按到期时间清理。分类数组没有外键 |

### 1、分类权限

`push_target_type` 可选 `all`、`role`、`user`。管理员可维护全部分类。普通登录用户能看到自己的分类、所有者为空的公共分类和命中推送条件的分类。未登录访客只看到面向所有人或访客角色的推送。早期的 `group_visibility` 表已删除。

普通用户编辑非推送分类时需要拥有该分类。编辑推送分类时需要命中目标，且 `push_allow_edit` 为真。启用推送只控制分发，编辑权限另行判断。

### 2、图标与子项共享字段

图标和文件夹子项都保存 `name`、`url`、`sub`、`title`、`cta`、`letter`、`color`、`image_url`、`iframe_preview`。迁移 033 补齐了子项的展示字段，移出文件夹时可沿用原先样式。

| 字段 | 允许值 |
|---|---|
| `size` | `sq`、`pill-size`、`circle-size`、`lg`、`lg-4`、`lg-9` |
| `image_style` | `plain`、`framed` |
| `image_radius` | `rounded`、`square` |
| `font_size` | `sm`、`md`、`lg` |
| `text_align` | `left`、`center`、`right` |

## 三、消息与已读状态

消息按收件范围分发。每位用户对同一条消息最多保存一条已读记录。

| 表 | 主键和关键字段 | 约束与用途 |
|---|---|---|
| `system_messages` | `id`、`title`、`content`、`level`、`target_type`、`target_role`、`target_user_id`、`link_url`、`created_by`、`created_at`、`expires_at` | 校验接收范围和目标字段组合。删除创建人时 `created_by` 置空，删除指定收件人时级联删除发给此人的消息 |
| `message_reads` | 联合主键 `(message_id, user_id)`、`read_at` | 删除消息或用户时级联删除已读状态 |

`level` 可选 `info`、`success`、`warning`、`error`。全员消息的两个目标字段均为空，角色消息仅设置 `target_role`，个人消息仅设置 `target_user_id`。过期消息由后台分批清理。

## 四、图标库、资源来源与壁纸

上传的图标库与远程采集资源分表管理。数据库里的存储键指向文件存储中的原始对象。备份时应同时保存数据库和文件，详见[备份与恢复](../../07-deployment/02-backup-restore.md)。

| 表 | 主键和关键字段 | 约束与用途 |
|---|---|---|
| `icon_libraries` | `id`、`name`、`description` | 管理员维护的图标库 |
| `library_icons` | `id`、`library_id`、`sha256`、`name`、`url`、`uploader_id`、`size`、`content_type` | 同一非空库内按 SHA-256 去重。删除库会级联删除其图标，删除上传者只清空上传者 ID |
| `icon_asset_sources` | `id`、`name`、`site_url`、`source_type`、`scraper_type` | 保存图标来源及抓取配置 |
| `remote_icon_assets` | `id`、`source_id`、`original_url`、`storage_key`、`media_type`、`file_size_bytes` | 引用图标来源，按 `(source_id, original_url)` 去重，随来源删除 |
| `wallpaper_sources` | `id`、`name`、`site_url`、`source_type`、`scraper_type` | 保存壁纸来源及抓取配置 |
| `remote_wallpapers` | `id`、`source_id`、`original_url`、`page_url`、`storage_key`、`thumbnail_key`、`thumbnail_url`、`media_type`、`file_size_bytes`、`width`、`height` | 引用壁纸来源，按 `(source_id, original_url)` 去重，随来源删除 |
| `wallpaper_previews` | 主键 `wallpaper_id`、`source_key`、`jpeg`、`screen_jpeg`、`retry_after` | 每张远程壁纸最多一行。两档 JPEG 都是可空的 `bytea`，删除壁纸时级联清理 |

两类来源都有 `enabled`、`fetch_batch_size`、`cache_ttl_hours`、`fetch_interval_hours`、`last_fetched_at` 和 `total_fetched`。两类远程资源都记录 `title`、`author`、`fetched_at`、`expires_at`、`is_active`。迁移 032 为非空到期时间增加了部分索引，支持过期清理。

缩略图可由后台预热，显示图 `screen_jpeg` 只在请求时生成。源文件存储键变化后，旧缓存失效。完整生成条件见[壁纸缩略图与显示图](./01-overview.md#2壁纸缩略图与显示图)。

## 五、服务中心

| 表 | 关键字段 | 用途 |
|---|---|---|
| `service_entries` | `id`、`owner_id`、`shared`、`share_local`、`maintenance` | 服务入口、检查目标 ID、绑定和恢复时间。随用户删除 |
| `service_pauses` | `service_id`、`paused_at`、`resumed_at` | 记录维护区间，随服务删除 |
| `service_jobs` | `target_id`、`due_at`、`lease_until` | 多实例按目标合并调度，租约过期可重新领取 |
| `service_samples` | `target_id`、`checked_at` 组成主键 | 按目标 ID 与类型和地址的摘要区分采样序列。样本保留 30 天 |
| `fleet_devices` | `id`、`owner_id`、`token_hash`、`due_at` | 每项监控独立授权，轮换令牌只替换摘要 |
| `fleet_samples` | `device_id`、`sampled_at` | CPU、内存和磁盘百分比，保留约 7 天 |
| `fleet_events` | `id`、`device_id`、`started_at`、`ended_at` | 故障与恢复、静默标记 |
| `service_spaces` | `id`、`owner_id`、`revision` | 个人空间，版本控制并发更新 |
| `service_space_items` | `space_id`、`service_id`、`position` | 空间与服务的有序关联 |
| `service_space_readers` | `space_id`、`user_id` | 指定只读成员，不额外授予服务访问权 |
| `service_edges` | `owner_id`、`consumer`、`provider` | 个人依赖图，删除端点清理关联 |
| `service_portals` | `id`、`owner_id`、`revision` | 每位发布者最多一个状态页 |
| `service_portal_items` | `page_id`、`entry_id` | 选定的服务和公开别名 |

浏览器入口、部署者配置与检查权限详见[服务中心](../07-services/01-overview.md)。

返回[文档中心](../../README.md)。
