# 备份与恢复

> **对应代码**
> - `scripts/db-env.sh` — 数据库参数
> - `scripts/backup.sh` — 导出和保留
> - `scripts/backup-with-heartbeat.sh` — 可选的成功与失败上报
> - `scripts/restore.sh` — 单事务恢复
>
> **维护提示** — 数据位置、环境变量、工具版本或恢复流程调整时更新
> **最后验证** — 2026-12-12（Docker Compose、PostgreSQL 15、独立目标库）

## 一、备份范围

数据库保存用户、布局、偏好和资源元数据。单独备份 S3 对象、配置文件和密钥。Redis 保存会话及缓存，替换空实例会导致重新登录。脚本支持旧目录打包选项 `NAVHUB_UPLOADS_DIR`，不会自动备份 S3。将备份复制到异地并定期演练恢复。

升级后还要保护服务入口、设备授权摘要和状态页记录。恢复旧快照可能重新启用已撤销的令牌或发布页，恢复实例先隔离外部网络。恢复后核对公开链接、密钥轮换、设备与通知配置，再放行流量。

## 二、导出

需要监控任务结果时按[备份心跳](../04-modules/07-services/04-fleet.md)运行。显式指定的本地上传目录不可用时，脚本会报错并退出，避免遗漏文件后仍显示成功。

从项目根目录运行。脚本读取环境变量及根目录 `.env` 中的简单 `PG_*` 赋值。显式传入的连接参数优先。包含变量引用或特殊转义的密码应由环境直接注入。Compose 模式使用当前项目的 postgres 服务。直连时安装与数据库匹配的 PostgreSQL 客户端。

```sh
USE_DOCKER_COMPOSE=1 RETENTION=14 ./scripts/backup.sh
# 或在已设置 PG_PASSWORD 的环境中直连
PG_HOST=127.0.0.1 PG_PORT=5432 PG_DATABASE=navhub ./scripts/backup.sh
```

默认输出到 `backups/`，按修改时间保留最近 7 份数据库转储，`RETENTION=0` 关闭清理。自定义格式 dump 完成后才发布最终文件，使用同目录硬链接避免覆盖同秒任务。备份目录所在文件系统需要支持硬链接。上传目录压缩包另行管理保留周期。

## 三、恢复演练

**恢复会清理目标库中的同名对象。** 先创建独立的空白目标库并确认连接，检查备份可读性，按提示输入目标库名。下例使用同一个 Compose 项目内已经准备好的 `navhub_drill` 数据库。

```sh
PG_DATABASE=navhub_drill USE_DOCKER_COMPOSE=1 ./scripts/restore.sh /path/to/navhub-db.dump
```

恢复使用 `pg_restore --clean --if-exists -1`。检查表数量、迁移版本、抽样文件夹内容及对象访问，随后以隔离配置启动应用检查登录和桌面。脚本只恢复数据库，配置和对象由运维人员独立管理。

---
- [升级与回退](04-upgrade.md)
- [返回文档中心](../README.md)
