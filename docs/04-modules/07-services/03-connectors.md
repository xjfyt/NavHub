# 集成中心与 Docker 服务发现

> **对应代码**
> - `scripts/discover_docker.py` — 宿主机读取显式授权标签
> - `backend/src/service_probe/discovery.rs` — 管理员读取部署者指定的发现清单
> - `backend/src/service_probe/adapters.rs` — 校验健康检查响应与公开字段
> - `backend/src/service_probe/exporters.rs` — 数据库、对象存储的只读指标与权限检查
> - `backend/src/service_probe/metrics.rs` — 只读指标提取
> - `frontend/src/services/connectors/` — 发现预览、去重和集成目录
>
> **维护提示** — 升级上游时核对鉴权、字段、分页与返回体限制
> **最后验证** — 2026-12-12，使用临时 Docker 容器、模拟响应和本机单测验证。未连接第三方真实账号

![Docker 发现入口及配置状态](../../assets/navhub-connectors.png)

应用旁的「已配置」表示部署配置里已有对应类型的目标。展开条目可查看绑定数量与间隔。实际运行状态请以服务概览的检查结果为准。

## 一、通过标签发现 Docker 服务

在服务的 Compose 配置中只为希望导入的容器设置下列标签。容器需重新创建才会应用标签变更。至少保留一个入口。容器必须正在运行。

```yaml
services:
  media:
    image: jellyfin/jellyfin
    labels:
      navhub.enable: "true"
      navhub.name: "家庭影音"
      navhub.category: "影音"
      navhub.description: "电影和剧集"
      navhub.url: "https://media.example.org"
      navhub.local-url: "http://media.lan:8096"
```

使用已有 Docker 访问权限的账户在宿主机运行脚本。需要 Python 3.9 或更高版本与 Docker CLI。脚本按当前 Docker context 读取已启用标签的容器，先确认目标 context。脚本只调用 [docker container ls](https://docs.docker.com/reference/cli/docker/container/ls)，通过模板分别读取名称、分类、描述和两条入口。请勿将 Docker Socket 挂载给 NavHub。

```sh
python3 scripts/discover_docker.py --output services.json
```

登录管理员账户，进入「服务中心 → 集成」，点击「选择 JSON」在浏览器里预览文件。核对来源和地址后，选择需要的项目并「导入所选」。未选择的条目不会创建。文件也可以按如下结构自行准备。

```json
{
  "version": 1,
  "items": [
    { "name": "家庭影音", "category": "影音", "localUrl": "http://media.lan:8096" }
  ]
}
```

- 文件上限 512 KiB、128 项。每项只允许 `name`、`category`、`description`、`publicUrl`、`localUrl`。入口须是完整 HTTP(S) 地址，不得包含用户信息、查询参数和片段。切勿在名称、路径或其他标签中放密钥。
- 预览与写入前均检查可见目录，按协议、主机、端口和路径比较两个入口，忽略默认端口与域名大小写。任一地址重复时跳过整项，先出现的项目优先。避免在多个标签页并发导入同一清单。
- 每项独立保存，默认私有、未共享、未绑定检查。若提交中断，已成功项会保留。核对最新目录后可重试其余项目。来源删除、标签变更和容器停机均不会覆盖或删除已导入项。

## 二、自动刷新发现清单

可让脚本定时更新清单。下例假定通过受限组共享目录，新文件权限为 0640 或沿用更严格的旧文件权限。应用容器用户须有目录遍历和文件读取权限。建议专用目录配置组继承。目录只存发现文件，不可放配置和凭据。

```sh
python3 scripts/discover_docker.py --output /srv/navhub/discovery/services.json --watch 60
```

将目录以只读方式挂载到应用。脚本使用原子替换文件，单文件挂载可能继续指向旧文件。

```yaml
volumes:
  - /srv/navhub/discovery:/app/discovery:ro
```

将以下设置合并到部署配置的同一 `[services]` 表中，并重启应用。

```toml
[services]
discovery_file = "/app/discovery/services.json"
```

管理员点击「读取发现清单」时，后端通过 `GET /api/services/discovery` 读取最新版本，未配置时返回 JSON null。仅支持绝对路径、普通 JSON 文件，拒绝软链接文件及未授权字段。启用前确认所有管理员均可读取清单中列出的地址。定时刷新间隔最低 30 秒。Docker 调用失败时保留上次成功结果，若清单过期应检查采集脚本日志和文件修改时间。脚本会跳过无效或完全重复的入口并输出跳过数量，空清单表示没有有效候选。

## 三、应用指标

所有接入都由部署者指定完整只读端点。进入「服务中心 → 集成」展开相应应用查看路径、已配置的目标以及当前可见服务的绑定数。使用「编辑服务」绑定后才会开始检查。基础 HTTP(S)、TCP、Uptime Kuma、Jellyfin 和 Immich 参阅[探测与集成](02-targets.md)。

| 类型 | 示例路径 | 凭据与指标范围 |
|---|---|---|
| `proxmox` | `/api2/json/cluster/resources` | [Proxmox VE 资源接口](https://github.com/proxmox/pve-manager/blob/master/PVE/API2/Cluster.pm)。环境变量值为 `用户@域!令牌名=密钥`，客户端添加 `PVEAPIToken=` 前缀。仅统计令牌可见的节点在线数及 QEMU、LXC 运行数。使用启用权限分离的审计令牌，并仅授权所需范围 |
| `beszel` | `/api/collections/systems/records` | [Beszel 系统集合](https://www.beszel.dev/guide/rest-api)。使用普通只读用户的 [PocketBase 身份令牌](https://pocketbase.io/docs/authentication/)，按原值发送 Authorization 头。固定读取第一批最多 500 项的状态，按在线、离线、暂停、待接入计数。条目不完整时返回未知 |
| `prometheus` | `/api/v1/targets` | [Prometheus Targets API](https://prometheus.io/docs/prometheus/latest/querying/api/)，可选 Bearer。统计活跃采集目标的健康分布。丢弃标签、实例名和抓取地址 |
| `glances` | `/api/4/fs` 或 `/api/5/fs` | [Glances 文件系统接口](https://glances.readthedocs.io/en/develop/api/restful.html)，按实际版本选择路径，可经只读 Bearer 代理。用于运行 Glances 的 NAS 或主机，统计文件系统数、最高使用率和使用率达到 90% 的数量。只统计采集器可见挂载点，不代表整机物理容量 |
| `syncthing` | `/rest/system/status` | [Syncthing 运行状态](https://docs.syncthing.net/rest/system-status-get)，环境变量中的 [API Key](https://docs.syncthing.net/dev/rest.html) 由 X-API-Key 头发送。展示运行小时数、内存分配与协程数 |
| `qbittorrent` | `/api/v2/transfer/info` | 需要 [qBittorrent 5.2.0 起的 API Key](https://github.com/qbittorrent/qBittorrent/wiki/API-Key-Authentication-%28%E2%89%A5v5.2.0%29)，经 Bearer 鉴权，展示[全局传输速率和会话流量](https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-%28qBittorrent-5.0%29) |

### 1、虚拟化与存储

按需将下列目标块复制到 `config.toml`。替换示例地址、端口和环境变量名称。已有相同 ID 时先改用未占用的 ID。内网地址需要显式设置 `allow_private = true`，应按实际访问范围逐项目核对。

```toml
[[services.targets]]
id = "pve"
label = "虚拟化集群"
kind = "proxmox"
url = "https://pve.example.org:8006/api2/json/cluster/resources"
allow_private = true
token_env = "NAVHUB_SERVICE_PVE"

[[services.targets]]
id = "nas-fs"
label = "存储空间"
kind = "glances"
url = "http://nas.home.arpa:61208/api/4/fs"
allow_private = true
interval_secs = 120
```

### 2、监控平台

```toml
[[services.targets]]
id = "beszel-main"
label = "系统监控"
kind = "beszel"
url = "https://beszel.example.org/api/collections/systems/records"
token_env = "NAVHUB_SERVICE_BESZEL"

[[services.targets]]
id = "prometheus-main"
label = "指标采集"
kind = "prometheus"
url = "https://prometheus.example.org/api/v1/targets"
# 如已启用 Bearer 鉴权，取消下一行注释
# token_env = "NAVHUB_SERVICE_PROMETHEUS"
```

### 3、同步和下载

```toml
[[services.targets]]
id = "sync"
label = "文件同步"
kind = "syncthing"
url = "https://sync.example.org/rest/system/status"
token_env = "NAVHUB_SERVICE_SYNCTHING"

[[services.targets]]
id = "qbittorrent"
label = "下载器"
kind = "qbittorrent"
url = "https://downloads.example.org/api/v2/transfer/info"
token_env = "NAVHUB_SERVICE_QBITTORRENT"
```

### 4、影音与相册

```toml
[[services.targets]]
id = "jellyfin"
label = "影音库"
kind = "jellyfin"
url = "https://media.example.org/System/Info/Public"

[[services.targets]]
id = "immich"
label = "照片库"
kind = "immich"
url = "https://photos.example.org/api/server/statistics"
token_env = "NAVHUB_SERVICE_IMMICH"

[[services.targets]]
id = "kuma"
label = "应用监控"
kind = "kuma"
url = "https://uptime.example.org/metrics"
token_env = "NAVHUB_SERVICE_KUMA"
```

以上适配器只读取汇总数值。绿色状态表示指标端点返回了有效信息，具体设备、虚拟机和采集目标可能处于离线状态。接口响应上限为 512 KiB。指标字段不兼容、授权失败和结果不完整时请核查版本、权限和响应大小。

## 四、常见容器的健康检查

### 1、校验返回内容

下表的五种专用类型均使用 HTTP(S) GET，无需登录，也不接受 `token_env`。每次只请求配置的完整 URL，不跟随重定向。HTTP 200 还需要满足表中的内容要求。登录页、代理返回的 HTML 或格式变更会显示「未知」，避免将这些情况判为在线。服务返回 HTTP 503 时显示离线。

| 类型 | 路径 | 判断依据与显示范围 |
|---|---|---|
| `openlist` | `/api/public/settings` | [公开设置](https://github.com/OpenListTeam/OpenList/blob/v4.2.9/server/handles/setting.go)的 `code` 为 200，且 [`data.version`](https://github.com/OpenListTeam/OpenList/blob/v4.2.9/internal/bootstrap/data/setting.go) 含有效版本号。只显示服务端数字版本，丢弃站点名称、提交号及其他设置。此检查不验证挂载盘是否可读 |
| `headscale` | `/health` | [控制面健康检查](https://github.com/juanfont/headscale/blob/v0.29.8/hscontrol/handlers.go#L210-L242)的 `status` 为 `pass`，表示数据库连接正常。无需读取设备或用户清单 |
| `casdoor` | `/.well-known/openid-configuration` | [OIDC 发现文档](https://casdoor.ai/docs/how-to-connect/oidc-client/)包含有效的签发者、授权和密钥集地址，以及非空的响应类型列表。仅显示文档可用性和响应类型数，不访问文档里的地址，不执行登录 |
| `outline` | `/_health` | 按 [Outline 容器健康检查](https://github.com/outline/outline/blob/v1.13.0/Dockerfile#L44)验证纯文本 `OK`，不读取文档或成员 |
| `navhub` | `/api/readyz` | [就绪端点](../../../backend/src/main.rs)返回空正文。检查 PostgreSQL 和 Redis 连接获取情况，启用 `app.readyz_check_storage` 时还包括对象存储。可用于观察另一台运行 v0.2.5 的实例 |

例如将服务入口设为 `https://files.example.org`，在部署配置添加以下目标，重启 NavHub 后编辑服务，选择「文件服务」作为检查目标。服务入口保留原站点地址，检查路径仅供后端读取。

```toml
[[services.targets]]
id = "files"
label = "文件服务"
kind = "openlist"
url = "https://files.example.org/api/public/settings"
```

### 2、使用通用检查

对于只需检查状态码的服务，按协议使用 `http` 或 `https`。请使用服务实际返回 2xx 的最终路径，并确认反向代理不会将未知路径统一重写为首页。通用 HTTP(S) 目标不会让 RustFS 或 MinIO 的专用卡片显示「已配置」，绑定关系可在对应服务的编辑页查看。

| 服务 | 类型与地址示例 | 检查范围 |
|---|---|---|
| [RustFS](https://github.com/rustfs/cli/blob/main/docs/reference/rc/ops.md) | `http` · `http://rustfs:9000/health/ready` | S3 API 服务就绪。若已关闭公开健康端点，按部署策略改用其他检查 |
| [MinIO](https://docs.min.io/aistor/operations/monitoring/healthcheck-probe/) | `http` · `http://minio:9000/minio/health/ready` | 单节点就绪。检查集群写入仲裁可另建 `/minio/health/cluster` 目标 |
| [Headplane](https://headplane.net/CHANGELOG) | `http` · `http://headplane:3000/admin/healthz` | 按实际 `server.base_path` 替换 `/admin`，与 Headscale 控制面分别配置 |
| [Tailscale](https://tailscale.com/docs/features/containers/docker/docker-params) | `http` · 已配置监听地址下的 `/healthz` | 1.78 起，需启用 `TS_ENABLE_HEALTH_CHECK` 并配置 `TS_LOCAL_ADDR_PORT`。通过表示已有 Tailscale IP，无法判断其他节点连通性 |
| OpenResty | `https` · 部署者配置的健康页 | 检查指定站点或代理转发路径，按实际路由选择 |
| PostgreSQL、Redis | `tcp` · `tcp://postgres:5432`、`tcp://redis:6379` | 仅检查 TCP 握手，不发送口令、查询或写入命令 |

以上容器名假设 NavHub 与目标在同一个 Docker 网络内，且内部 DNS 能够解析这些名称。私网目标需逐项设置 `allow_private = true`。跨主机时使用 NavHub 容器已能访问的受控地址。无需将数据库或对象存储管理端口开放到公网。

```toml
[[services.targets]]
id = "objects"
label = "对象存储"
kind = "http"
url = "http://rustfs:9000/health/ready"
allow_private = true
```

## 五、数据库与对象存储指标

在「服务中心 → 集成」展开 PostgreSQL、Redis 或 RustFS，复制对应的 `[[services.targets]]` 配置到部署文件。使用 NavHub 容器可以访问的内部 DNS 名称，重启后编辑服务并绑定检查目标。没有监控权限时，沿用上节的 TCP 或 HTTP(S) 检查即可，升级无需修改已有配置。

以下三个类型只请求部署者指定的单个 HTTP(S) 地址。使用内网 HTTP 时不传任何凭据。如有 HTTPS 反向代理，可通过 `token_env` 指定代理的只读 Bearer 令牌。将代理限制为只允许 GET 对应路径，校验证书并限制来源。数据库口令、Redis ACL 密码和 S3 密钥无需交给 NavHub。不要把采集器直接暴露到公网。

### 1、PostgreSQL

使用 [postgres_exporter](https://github.com/prometheus-community/postgres_exporter) 的单实例 `/metrics`。PostgreSQL 10 及以上可为独立登录账号授予 [pg_monitor](https://github.com/prometheus-community/postgres_exporter/blob/master/docs/database-permissions.md)，避免使用超级用户。由采集器连接数据库。NavHub 要求 `pg_up = 1`，仅汇总可见数据库的当前连接、占用空间、累计死锁和实例连接上限。数据库占用包含导出器列出的模板库。当前连接包含采集器自身的连接。

```toml
[[services.targets]]
id = "postgres-main"
label = "PostgreSQL"
kind = "postgres"
url = "http://postgres-exporter:9187/metrics"
allow_private = true
```

### 2、Redis

连接 [redis_exporter](https://github.com/oliver006/redis_exporter) 的单实例接口。要求 `redis_up = 1`，显示客户端、阻塞客户端、已用内存、各库键数量合计和累计淘汰数。不需要启用键扫描或导出键值。

在 Redis 8.12.2 和 redis_exporter 1.99.0 的本地测试中，专用监控账号只需 `+info`、`+ping`、`+client|setname`、`+client|setinfo`、`+latency|latest`，无需任何键访问模式。对应的采集器参数为 `-exclude-latency-histogram-metrics -exclude-slowlog-metrics -config-command=-`。按具体 Redis 版本和采集器功能核对 [ACL 说明](https://github.com/oliver006/redis_exporter#authenticating-with-redis)。

```toml
[[services.targets]]
id = "redis-main"
label = "Redis"
kind = "redis"
url = "http://redis-exporter:9121/metrics"
allow_private = true
```

### 3、RustFS

同一个 `rustfs` 类型支持两种返回格式。优先使用直连就绪检查。如需查看容量，再为专用采集器创建独立目标。

- **节点就绪**。读取 [S3 API 端口的就绪 JSON](https://github.com/rustfs/cli/blob/main/docs/reference/rc/ops.md)，显示服务就绪状态、版本、读写仲裁、身份服务和锁服务。上游可能在读取仲裁满足时返回 HTTP 200，仍需单独关注写入仲裁。旧版本只有状态码时，使用通用 HTTP(S) 类型。
- **磁盘和对象**。按 [RustFS 可观测性配置](https://github.com/rustfs/docs.rustfs.com/blob/main/content/en/operations/observability.md) 将 OTLP 指标发送至 OpenTelemetry Collector，读取 Collector 的 Prometheus 导出端口 8889。9000 为 S3 API，8888 通常为 Collector 自身指标。选取 RustFS 的在线与离线磁盘数、磁盘占用、剩余空间、存储桶和对象数。对象数量受上游扫描周期影响，采集器的缓存也可能滞后，实时就绪状态以直连检查为准。

```toml
[[services.targets]]
id = "rustfs-ready"
label = "对象存储就绪"
kind = "rustfs"
url = "http://rustfs:9000/health/ready"
allow_private = true

[[services.targets]]
id = "rustfs-capacity"
label = "对象存储容量"
kind = "rustfs"
url = "http://otel-collector:8889/metrics"
allow_private = true
```

### 4、判断采集是否成功

- 每个目标只连接一个实例的采集器。重复的实例级指标会导致样本无效，避免错误累加多个观察者发布的同一份容量。多节点环境请先在 Collector 中过滤到单一来源。响应最大 512 KiB，超出时可在采集器侧先过滤无关指标。
- 只保留白名单中的数值和固定状态，未返回的指标不显示。拒绝非有限值、负值、小数计数和重复序列。累计计数可能在重启或重置统计后下降。库名、标签、磁盘路径、原始错误和上游地址不会出现在指标里。
- 数据库不可连接或凭据不正确时，采集器仍可能返回 HTTP 200。若上游的 `pg_up` 或 `redis_up` 为 0、上次采集出错，或代理返回 HTTP 401/403，NavHub 显示「未知」。请核查采集器的连接与只读授权。若采集器本身无法连接，按普通网络故障处理。
- 已在 OrbStack 独立网络中验证 PostgreSQL 17.12 配合 postgres_exporter 0.21.1、Redis 8.12.2 配合 redis_exporter 1.99.0、RustFS 1.0.7 直连和 OpenTelemetry Collector Contrib 0.167.0。通过本地 HTTP 测试回放真实响应，包含两个数据库的错误口令场景。

## 六、凭据与轮换

1. 凡使用密钥的目标均强制 HTTPS 且校验证书。环境变量名须以 `NAVHUB_SERVICE_` 开头。Proxmox、Beszel、Syncthing、qBittorrent 与 Immich 必须指定 `token_env`。Prometheus、Glances 与 Uptime Kuma 可按部署设置凭据。凭据值只填令牌本身，避免复制 Bearer 等前缀。
2. 若应用密钥权限较大，例如 Syncthing 或下载器，优先设置只允许该 GET 路径的内部代理，并由代理隔离应用密钥。无适当授权时使用普通健康检查。
3. 在上游签发新凭据，通过部署系统替换容器环境变量，重新创建各实例。核对重检结果后再撤销旧凭据。Beszel 的登录令牌有有效期，需提前轮换。NavHub 不保存账户密码，不自动续签。
4. 只更换令牌时保留采样历史。若更换账户使可见资源范围变化，可另建目标 ID 以免混淆统计。移除发现文件时同步移除配置并重启。

## 七、复测

```sh
python3 -B scripts/test_discover_docker.py
(cd backend && cargo test --locked service_probe)
(cd frontend && npx vitest run src/services/connectors)
```

---
- [使用服务中心](01-overview.md)
- [返回文档中心](../../README.md)
