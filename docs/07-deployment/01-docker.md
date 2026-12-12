# Docker 部署

> **对应代码**
> - `Dockerfile` — 多阶段构建和运行用户
> - `docker-compose.yaml` — 应用、PostgreSQL 15 和 Redis 7
> - `docker-compose.config.yaml` — 按需挂载宿主配置
> - `docker-compose.discovery.yaml` — 可选的只读服务清单
>
> **维护提示** — 镜像、挂载点、资源限制或检查路径变化时更新
> **最后验证** — 2026-12-12（本机 ARM64 构建、隔离 Compose 启动、只读清单与三项健康检查）

## 一、部署选择

### 1、使用仓库内的数据库和 Redis

首次部署见[项目首页](../../README.md)。主 Compose 文件沿用镜像内配置。需要使用自己的 TOML 文件时，同时加载覆盖文件。先创建 `.env` 与 `config.toml`，前者用于 Compose 插值，后者只读挂载。应用进程需要读取该文件的权限。

```sh
docker compose -f docker-compose.yaml -f docker-compose.config.yaml config -q
docker compose -f docker-compose.yaml -f docker-compose.config.yaml up -d --build --wait
docker compose -f docker-compose.yaml -f docker-compose.config.yaml ps
```

已初始化的数据卷沿用原密码。更换环境变量不会更改已有 PostgreSQL 账号的密码。自带 SSO 模拟器仅用于开发，另见 `docker-compose.sso-dev.yaml`。

默认仍发布宿主机端口 8088。同机反代可在 `.env` 设置 `NAVHUB_PUBLISH=127.0.0.1:18093`，把代理上游改为 `http://127.0.0.1:18093`。容器内继续监听 `0.0.0.0:8088`。调整公开域名时一并核对登录回调。

### 2、使用外部数据库与 Redis

将容器可访问的地址填入配置文件。下例使用固定的发布镜像，绑定本机端口，适用于同机反向代理。请在对应的 [GitHub Release](https://github.com/xjfyt/NavHub/releases) 镜像构建完成后执行。已有安装请先按[升级与回退](04-upgrade.md)备份。

```sh
IMAGE=ghcr.io/xjfyt/navhub:v0.3.1
docker pull "$IMAGE"
docker run -d --name navhub --restart unless-stopped --stop-timeout 35 \
  -p 127.0.0.1:8088:8088 \
  --mount "type=bind,src=$PWD/config.toml,dst=/app/config.toml,readonly" \
  "$IMAGE"
```

本地验证源码时，前两行可替换成 `IMAGE=navhub:candidate` 和 `docker build -t "$IMAGE" .`。

应用根目录为 `/app`，前端目录为 `./frontend/dist`。构建上下文必须包含前后端和共享的精选站点 JSON。浏览器需要能访问 S3 签名跳转目标。确认 `server.public_url` 与实际公开地址、SSO 回调一致。

## 二、按需接入 Homelab

### 1、发现带标签的容器

先按[集成与发现](../04-modules/07-services/03-connectors.md)给选定容器设置标签，在宿主机生成 `services.json`。准备只含清单的专用目录，并在 `.env` 设置 `NAVHUB_DISCOVERY_DIR=/srv/navhub/discovery`。允许应用用户 UID 10001 遍历目录并读取文件，定时更新清单时也应保留读取权限。

```sh
docker compose -f docker-compose.yaml -f docker-compose.config.yaml \
  -f docker-compose.discovery.yaml config -q
docker compose -f docker-compose.yaml -f docker-compose.config.yaml \
  -f docker-compose.discovery.yaml up -d --build --wait
```

覆盖文件将目录只读挂载至 `/app/discovery`，同时设置 `services.discovery_file`。无需再修改 TOML，也无需将 Docker Socket 交给应用。管理员从「服务中心 → 集成 → 读取发现清单」核对条目，确认后再导入。只希望手动上传文件时可省略此覆盖文件。

### 2、传入应用凭据

Compose 的 `.env` 用于变量替换。应用只会收到服务定义显式传入的环境变量。密钥由部署环境注入，TOML 的 `token_env` 只填变量名。例如在独立的本地 Compose 覆盖文件中声明下列内容，并通过额外的 `-f` 加载。按需保留已启用的条目。

```yaml
services:
  navhub:
    environment:
      NAVHUB_SERVICE_PVE: ${NAVHUB_SERVICE_PVE:?Provide the read-only Proxmox token}
      NAVHUB_PORTAL_WEBHOOK: ${NAVHUB_PORTAL_WEBHOOK:?Provide the HTTPS receiver}
      NAVHUB_PORTAL_TOKEN: ${NAVHUB_PORTAL_TOKEN:?Provide the receiver token}
```

只使用 `config -q` 校验这类配置，避免在终端和日志中打印插值后的密钥。更新密钥后，沿用相同的项目名和所有覆盖文件执行 `up -d --wait`，让 Compose 重建有环境变化的容器。单独重启进程不会更新容器环境。接收端与发布权限见[状态页和 Webhook](../04-modules/07-services/05-portal.md)。

### 3、监控范围

Web 容器内置服务探测和事件处理。需要宿主机资源曲线或备份结果时，按[设备与事件](../04-modules/07-services/04-fleet.md)在被监控主机或备份任务所在环境运行独立采集器。仅在应用容器内读取资源不能准确代表宿主机。

## 三、验收

```sh
curl -fsS http://127.0.0.1:8088/api/healthz
curl -fsS http://127.0.0.1:8088/api/readyz
curl -fsS http://127.0.0.1:8088/brands/deepseek.svg >/dev/null
```

健康检查验证进程响应。就绪探针按配置检查依赖，默认不探测对象存储。另需登录验证头像上传、壁纸选择和图标持久化。启动失败先检查配置挂载权限、数据库连通性和日志中的迁移版本。旧库更新见[升级与回退](04-upgrade.md)。

上例使用默认宿主机端口。镜像内就绪探针直接访问容器回环地址，绕过代理。单独使用 `docker run` 改容器端口时同时设置 `-e NAVHUB__SERVER__PORT=9000` 并将容器侧端口映射到 9000。更新 Docker 镜像时给进程留出请求和后台任务结束的时间，仓库的 Compose 配置默认等待 35 秒。

---
- [返回文档中心](../README.md)
