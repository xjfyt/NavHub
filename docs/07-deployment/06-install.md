# 首次安装脚本

> **对应代码**
> - `scripts/install.sh`、`scripts/test-install.sh` — 生成配置、启动与隔离验证
> - `docker-compose.yaml`、`config.example.toml` — 服务与配置模板
>
> **维护提示** — 发布新镜像后核对默认标签。更新 Compose 模板、容器 UID 和首次登录方式后复跑安装测试。
> **最后验证** — 2026-12-12（OrbStack 的 Linux 容器、回环端口、应用就绪、随机管理员登录）

## 一、安装到新目录

适用于新安装。已有实例请按[升级与回退](04-upgrade.md)处理。脚本依赖仓库里的模板、POSIX shell 和 OpenSSL，启动还需要可用的 Docker 与支持 `up --wait` 的 Docker Compose。

```sh
git clone https://github.com/xjfyt/NavHub.git
cd NavHub
sh scripts/install.sh
```

默认使用已发布镜像 `ghcr.io/xjfyt/navhub:v0.3.2`，创建 `$HOME/navhub`，访问 [本机首页](http://127.0.0.1:8088/)。目标目录的父目录须已存在。目标已存在、为空目录或为符号链接时脚本会退出。每次安装使用单独的项目名、网络和数据卷。

首次登录用户名为 `superadmin`，在安装机上私下查看 `.env` 的 `ADMIN_PASSWORD`，登录后按页面要求修改。脚本不会把密码打印到终端。不要公开 `.env`、未经脱敏的 Compose 配置输出或容器检查结果。

## 二、仅生成配置或指定镜像

```sh
sh scripts/install.sh --generate-only --dir "$HOME/navhub-test" --port 18088
cd "$HOME/navhub-test"
docker compose config -q
docker compose up -d --wait
curl -fsS http://127.0.0.1:18088/api/readyz
```

`--generate-only` 不访问网络或 Docker。手工启动前确认 shell 未导出其他项目的 `COMPOSE_PROJECT_NAME`、`PG_PASSWORD`、`REDIS_PASSWORD`、`ADMIN_PASSWORD` 等同名变量。若使用本地构建，请在仓库根目录中执行以下命令。

```sh
docker build -t navhub:candidate .
sh scripts/install.sh --image navhub:candidate --dir "$HOME/navhub-candidate" --port 18089
```

| 文件 | 用途 |
| --- | --- |
| `.env` | 单独生成 PostgreSQL、Redis 与初始管理员凭证，权限 0600 |
| `compose.yaml` | 镜像、回环端口、健康检查、资源限制与独立数据卷，权限 0600 |
| `config.toml` | 不含生成的凭证，只读挂载给应用。目录权限 0700，文件权限 0644，以便 Linux 容器 UID 10001 读取 |

## 三、维护与排查

只有 NavHub 绑定宿主回环地址，PostgreSQL 与 Redis 留在 Compose 网络内。远程部署时可先用 SSH 转发访问。正式接入域名时，在同机配置 HTTPS 反向代理，修改 `config.toml` 中的公开地址与登录回调，重启应用。外部存储和 SSO 需要自行配置，详见 [Docker 部署](01-docker.md)。

在生成的目录执行 `docker compose ps` 检查状态。端口被占用时修改 `compose.yaml` 的宿主端口并同步更新公开地址与回调，再执行 `docker compose up -d --wait`。拉取镜像失败时可在同一目录重试。启动失败会保留文件与数据卷。避免通过删除数据卷或重跑初始化来处理密码错误，数据维护见[备份与恢复](02-backup-restore.md)。

## 四、验证脚本

在仓库根目录运行 `sh scripts/test-install.sh` 检查离线生成、随机凭证、目录权限和拒绝覆盖。传入已存在的本机镜像可额外运行隔离安装、就绪、配置读取与登录测试，完成后自动清理本次测试的容器和卷。自动选择临时端口需要 Python 3，也可设置 `NAVHUB_TEST_PORT`。

```sh
docker pull ghcr.io/xjfyt/navhub:v0.3.2
sh scripts/test-install.sh ghcr.io/xjfyt/navhub:v0.3.2
```

---
- [返回文档中心](../README.md)
