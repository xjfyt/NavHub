# 数据库连接、迁移与升级

> **对应代码**
> - `backend/src/config.rs`、`backend/src/db.rs` — 连接参数、连接池和启动迁移
> - `backend/build.rs`、`backend/migrations/` — 编译时收录的 SQL 文件
> - `backend/src/handlers/layout/store.rs` — 桌面事务与撤销记录
> - `backend/src/handlers/wallpaper_preview.rs`、`backend/src/tasks.rs` — 壁纸派生图片与后台清理
>
> **维护提示** — 迁移编号、部署约束、连接池参数、撤销记录保留策略或壁纸缓存策略调整时更新
> **最后验证** — 2026-12-12（本机 PostgreSQL 17，迁移 001 至 050）

## 一、连接与初始化

NavHub 通过 SQLx 连接 PostgreSQL，启动时先检查目标库，再运行随程序编译的迁移。账户、桌面、偏好、消息与资源元数据保存在数据库中，原始壁纸和上传文件还依赖配置的文件存储。完整字段关系见[数据表与约束](./02-schema.md)。

### 1、准备数据库

1. 根据[示例配置](../../../config.example.toml)填写 `[database]` 下的 `host`、`port`、`user`、`password`、`database` 和 `max_connections`。容器内的数据库主机名见 [Docker Compose](../../../docker-compose.yaml)。
2. 服务尝试直连目标库。检测到数据库不存在时，使用同一账户连接维护库 `postgres` 并执行 `CREATE DATABASE`。限制建库权限的环境可以提前创建数据库。
3. 迁移账户需要能创建、修改表和索引。迁移 001 执行 `CREATE EXTENSION IF NOT EXISTS pgcrypto`。使用受管数据库时，检查目标库是否已经提供该扩展。

### 2、核对连接池

连接池按进程创建。部署多个实例时，预估总连接量应计入每个实例的上限和维护连接。

| 参数 | 当前配置 |
|---|---|
| 最大连接数 | `database.max_connections`，省略时为 10 |
| 最小连接数 | 1 |
| 获取连接超时 | 10 秒 |
| 空闲回收时间 | 300 秒 |
| 连接最大生命周期 | 1,800 秒 |
| 健康检查和日志 | 获取前测试连接，关闭 SQLx 语句日志 |

## 二、迁移与版本兼容

`sqlx::migrate!` 在编译时收录 [SQL 迁移](../../../backend/migrations/)。增加迁移后要重新构建程序。启动代码读取 `_sqlx_migrations`，按版本跳过已登记的 SQL，逐个执行未登记版本。每个新版本通过 SQLx 在事务中写入结构变更和迁移记录。

### 1、完整性校验

已发布的迁移保留原文件。修复已上线的数据或结构时，追加新版本并验证新装和旧库升级。

| 检查项 | 普通发布构建 | 调试构建或 `NAVHUB_DEV=1` |
|---|---|---|
| 存在重复版本号 | 中止启动 | 记录警告，后续重复文件跳过 |
| 已登记版本校验和变化 | 默认告警，`NAVHUB_MIGRATION_STRICT=1` 时中止启动 | 告警，跳过已登记版本 |

出现告警时，对比已部署版本的 SQL 和迁移记录，保留校验信息以定位差异。删除迁移记录可能让程序重复执行初始化或结构变更。

### 2、桌面、壁纸与服务相关迁移

早期迁移创建基础表、维护推送规则、增加资源库并优化过期索引。以下为主要增量变化。

| 版本 | 变化 | 对既有数据的影响 |
|---|---|---|
| [033](../../../backend/migrations/033_layout_drop.sql) | 文件夹子项补齐标题、样式、字号、对齐、预览等字段，创建 `layout_undo` | 旧子项获得默认值，后续移入和移出可保留样式 |
| [034](../../../backend/migrations/034_wallpaper_previews.sql) | 创建 `wallpaper_previews` 缩略图缓存 | 保留原始壁纸，后台逐批生成缩略图 |
| [035](../../../backend/migrations/035_starter_groups.sql) | 更新原始演示桌面，内置 5 类、40 枚品牌图标和首页搜索 | 有用户或桌面内容已定制时跳过替换，旧用户可[按分类添加个人副本](../04-frontend/03-starter-groups.md) |
| [036](../../../backend/migrations/036_layout_history.sql) | 将撤销记录主键改为 `undo_id`，新增 `created_at` 和 `operation` | 保留既有记录和原有效期，旧操作类型默认为 `drop` |
| [037](../../../backend/migrations/037_wallpaper_screen.sql) | 在 `wallpaper_previews` 增加可空的 `screen_jpeg` | 保留已有缩略图，首次请求显示图时才生成对应字节 |
| [038](../../../backend/migrations/038_services.sql) | 增加服务目录、维护时间段、探测任务和样本 | 初始为空，不迁移图标或自动探测 |
| [039](../../../backend/migrations/039_fleet.sql) | 主机和备份心跳、采样与事件 | 默认无设备 |
| [040](../../../backend/migrations/040_service_spaces.sql) | 空间、服务顺序和只读成员 | 不改服务访问权限 |
| [041](../../../backend/migrations/041_portal.sql) | 依赖、状态页和发布项 | 不自动发布 |
| 042–047 | 设备统计与流量、容器事件、备份回执、证书及磁盘告警 | 已有设备可继续上报，新增记录从升级后积累 |
| [048](../../../backend/migrations/048_resource_observations.sql) | 资源观测 | 无预置资产 |
| [049](../../../backend/migrations/049_integrations.sql) | 渠道、回执、每日摘要和分析预览 | 默认关闭外部集成 |
| [050](../../../backend/migrations/050_personal_api_keys.sql) | 个人密钥摘要、范围与身份变动失效触发器 | 不为旧账号自动创建密钥，迁移账号须可创建函数和触发器 |

## 三、运行时行为

桌面整理涉及跨分类写入，壁纸显示涉及对象存储读取和图片解码。两者采用不同的并发控制和保留策略。

### 1、桌面整理与撤销

1. 排序、跨分类拖动、合并等操作在事务内按 ID 顺序锁定受影响分类，检查编辑权限，读取并锁定图标、文件夹子项与小组件。
2. 仅持久化发生变化的记录。撤销补丁只保存小组件位置，避免旧布局覆盖新的便签或待办正文。修改与撤销记录在同一事务提交。
3. 每位用户最多保留最近 10 条整理记录，新记录有效 30 分钟。历史列表按操作者过滤，后台每 5 分钟清理过期项。
4. 撤销时再次核对操作者、有效期、分类权限和操作后内容摘要。若桌面已改变，事务回滚，保留当前数据。

### 2、壁纸缩略图与显示图

`GET /api/wallpapers/{id}/preview` 返回缩略图，追加 `?size=screen` 获取显示图。仅处理启用、未过期、有本地存储键的静态图片，源文件上限为 24 MiB。两档 JPEG 都保持宽高比，小图不会被放大。

| 数据列 | 最大尺寸 | JPEG 质量 | 生成时机 |
|---|---|---|---|
| `jpeg` | 480 × 360 | 74 | 请求缺失时生成，后台每 15 秒最多预热 4 张缺少独立缩略图的壁纸 |
| `screen_jpeg` | 1920 × 1920 | 86 | 按需生成，同次解码也更新缩略图 |

每张壁纸最多一行缓存。读取时核对 `source_key` 与当前 `storage_key`，换源后旧图失效。请求在等待解码许可后再次查询缓存，同一进程最多并行进行两次解码。首次生成失败且没有可用缩略图时，可通过 `retry_after` 延迟一小时再试。删除壁纸记录会级联删除派生图片。

## 四、升级验证

先按[备份与恢复](../../07-deployment/02-backup-restore.md)保存数据库和文件，在隔离副本验证迁移。下列只读查询适用于通过 NavHub 启动迁移的数据库。

```sql
SELECT version, description, success, installed_on
FROM _sqlx_migrations
WHERE version BETWEEN 33 AND 41
ORDER BY version;

SELECT count(*) AS cached_rows,
       count(jpeg) AS thumbnails,
       count(screen_jpeg) AS display_images,
       count(*) FILTER (WHERE retry_after > now()) AS waiting_retry
FROM wallpaper_previews;
```

1. 检查 033 至 041 均有成功记录，原用户、分类和文件夹内容正常。首次升级后 `display_images` 可以为零。
2. 在测试分类拖动图标、跨分类移动并撤销，刷新后确认布局一致。
3. 对同一张符合条件的壁纸请求两档预览，核对返回格式和缓存行数。仅浏览缩略图时无需生成全部显示图。
4. 新装与升级的自动化回归命令见[精选导航验证](../04-frontend/03-starter-groups.md#五回归验证)。

返回[文档中心](../../README.md)。
