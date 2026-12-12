# Linux 主机采集与 Docker 容器状态

> **对应代码**
> - `agent/src/main.rs` 和 `agent/src/rates.rs` — 主机采样、速率计算与上报
> - `agent/src/probes.rs` — 显式配置的本机连通性检查与位置上报
> - `agent/docker_stats.py` 和 `agent/src/containers.rs` — 生成与验证单机容器数据
> - `agent/Dockerfile` — 无入站端口的独立采集镜像
>
> **维护提示** — 调整字段、容量或状态枚举时，同步核对服务端校验、仪表板和文件生成器
> **最后验证** — 2026-12-12，Rust 与 Python 单元测试、OrbStack Linux 镜像构建和采样。已核对临时容器的健康状态及 CPU、内存读数。隔离容器内验证 IPv4、IPv6 回环 ICMP 及权限不足时跳过检查，本机验证 TCP 成功与失败。未连接远端主机

## 一、选择采集范围

先升级 NavHub 服务端，再更新采集器。旧采集器仍可上报 CPU、内存和磁盘使用率。按[设备与事件](04-fleet.md)为每台主机登记独立的主机监控和令牌。采集器只向指定的 NavHub 上报数据，不接受远端命令。

| 显示内容 | 来源与口径 |
|---|---|
| CPU、内存、磁盘 | 使用率为百分比。`memoryBytes` 是总内存，`diskBytes` 是 `NAVHUB_MOUNT` 指定挂载点的总容量，默认根卷 |
| 负载与运行时间 | 一分钟系统负载 `load1` 和自系统启动以来的秒数 `uptimeSecs` |
| 收发速率 | Linux [网络接口计数](https://docs.kernel.org/networking/statistics.html) 的字节差值除以实际经过秒数，输出 `rxBps` 与 `txBps` |
| 磁盘读写速率 | Linux [整盘扇区计数](https://docs.kernel.org/block/stat.html) 按每扇区 512 字节换算后计算 `readBps` 与 `writeBps`。汇总可见的底层整盘，跳过分区、常见虚拟设备和叠加卷。此速率覆盖多盘，与指定挂载点的容量统计范围不同 |
| 容器 | 可选，名称、运行状态、健康检查，以及按需启用的 CPU 和内存用量。没有配置时省略 |

首次采样先等待约一秒。后续采集按真实时间差计算速率。计数器回退、设备集合发生变化或无法读取时省略受影响的速率，等取得两次连续有效读数后恢复。有效采样期间没有流量时可显示 0。服务端接收的每份上报最多 192 KiB。

## 二、部署独立采集容器

在项目根目录构建镜像，先用 `sample` 查看读数。此命令不会读取上报令牌或发出上报请求。只读挂载与待监控文件系统同卷的空目录，避免挂载整个宿主机根目录。示例假定已准备好 `/srv/navhub-monitor/volume` 和 `/etc/navhub/host-token`。令牌文件应由采集进程 UID 10001 独占读取，建议权限 0600。

```sh
# 使用已发布的多架构镜像。如需自行构建，改用 docker build -t navhub-agent:local ./agent
docker pull ghcr.io/xjfyt/navhub:agent-v0.3.1
docker tag ghcr.io/xjfyt/navhub:agent-v0.3.1 navhub-agent:local
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges \
  --network host \
  --mount type=bind,src=/srv/navhub-monitor/volume,dst=/volume,readonly \
  -e NAVHUB_MOUNT=/volume navhub-agent:local sample
```

Linux 的 `--network host` 让采集器看到宿主机网络接口，也让容器共享主机网络命名空间。无需开放端口。希望隔离网络时可删掉该参数，此时速率仅反映容器网络。Docker Desktop 等虚拟机环境中的系统资源一般对应 Linux 虚拟机。对照实际机器确认采集范围后再启用上报。

默认排除回环、常见 Docker 网桥、虚拟网卡及部分隧道接口。主机存在网桥、聚合链路或 VPN 时，建议显式设置 `NAVHUB_NETWORK=eth0` 或 `NAVHUB_NETWORK=ens3,ens4`，只选同一层的网卡。指定的任一接口不可用时省略网络速率。单网卡上报接口名，多网卡上报 `aggregate-` 加按网卡名集合计算的稳定标识，组合改变后重新建立流量基线。磁盘设备名不会上报。

以下命令以每 60 秒上报一次为例。替换为实际的 HTTPS 根地址，保留令牌在文件中。

```sh
docker run -d --name navhub-agent --restart unless-stopped \
  --read-only --cap-drop ALL --security-opt no-new-privileges --network host \
  --mount type=bind,src=/srv/navhub-monitor/volume,dst=/volume,readonly \
  --mount type=bind,src=/etc/navhub/host-token,dst=/run/secrets/token,readonly \
  -e NAVHUB_URL=https://nav.example.org -e NAVHUB_INTERVAL=60 \
  -e NAVHUB_MOUNT=/volume -e NAVHUB_AGENT_TOKEN_FILE=/run/secrets/token \
  navhub-agent:local run
```

使用原子替换方式轮换单文件挂载的令牌后，重新创建采集容器以重新挂载。若在宿主机直接运行二进制，可沿用[部署采集器](04-fleet.md)的启动方式。

### 使用 Docker Compose 常驻运行

也可单独使用仓库根目录的 [docker-compose.agent.yaml](../../../docker-compose.agent.yaml)。在每台 Linux 主机上运行一份，不合并到网页服务的 Compose 项目。先按上文准备令牌、同卷空目录，再准备一个专用数据目录。默认挂载下列路径，任一缺失都会阻止启动。

| 宿主机路径 | 容器路径 | 要求 |
|---|---|---|
| `/etc/navhub/host-token` | `/run/secrets/host-token` | 设备令牌文件，UID 10001 可读 |
| `/srv/navhub-monitor/volume` | `/volume` | 与待测磁盘同卷的空目录 |
| `/srv/navhub-monitor/data` | `/data` | 仅存可选的检查清单和 Docker 快照，UID 10001 可读 |

需要修改以上路径时，依次使用 `NAVHUB_HOST_TOKEN_FILE`、`NAVHUB_VOLUME_DIR` 和 `NAVHUB_DATA_DIR`。例如将以下变量保存在主机上的 `/etc/navhub/collector.env`。把示例地址改为自己的 NavHub 地址。没有配置的可选变量请整行省略。

```dotenv
NAVHUB_URL=https://nav.example.org
NAVHUB_INTERVAL=60
# NAVHUB_NETWORK=eth0
# NAVHUB_PROBES_FILE=/data/probes.json
# NAVHUB_LOCATION=31.23,121.47
# NAVHUB_DOCKER_FILE=/data/docker.json
# NAVHUB_SMART_FILE=/data/smart.json
```

```sh
docker compose --env-file /etc/navhub/collector.env -f docker-compose.agent.yaml build
docker compose --env-file /etc/navhub/collector.env -f docker-compose.agent.yaml run --rm collector sample
docker compose --env-file /etc/navhub/collector.env -f docker-compose.agent.yaml up -d
docker compose --env-file /etc/navhub/collector.env -f docker-compose.agent.yaml logs --tail=20 collector
```

在「设备与事件」确认时间持续更新。修改令牌、配置或探针清单后，执行同一命令的 `up -d --force-recreate`。停用时执行 `down` 并按需撤销对应设备。容器使用只读文件系统、主机网络、无额外 Linux 能力和受限日志大小，不挂载 Docker Socket。

## 三、选配单机 Docker 数据

### 1、由宿主机生成

只在需要显示容器名称与状态时启用。使用已有 Docker CLI 权限的宿主机账户执行 Python 3.9 或更高版本脚本。确认 Docker context 指向同一台主机。请勿向 NavHub 或采集容器挂载 Docker Socket，也不要授予 Docker 控制权限。

```sh
# 仅导出运行状态和已配置的健康检查结果
python3 -B agent/docker_stats.py --output /srv/navhub-monitor/data/docker.json

# 或仅导出指定容器，同时采集 CPU 和内存
python3 -B agent/docker_stats.py --name wiki --name files --stats \
  --output /srv/navhub-monitor/data/docker.json
```

使用已有调度器每分钟执行一次所选命令，改用脚本绝对路径。准备专用目录 `/srv/navhub-monitor/data`，设置目录组为采集容器的 GID 10001 并启用组继承，使新文件可被采集器读取，避免向其他账号开放读取权限。脚本采用原子替换，文件权限最高 0640。

- 默认调用 [docker ps --all](https://docs.docker.com/reference/cli/docker/container/ls/)，包括已退出容器。使用可重复的 `--name` 精确筛选。最多 128 个容器，名称最长 128 个 ASCII 字符。超限或读取失败时保留上次文件。
- `--stats` 追加一次 [docker stats --no-stream](https://docs.docker.com/reference/cli/docker/container/stats/)，读取所选运行中容器的 CPU 和内存。多核 CPU 可能超过 100%。内存用量由 CLI 格式化值换算为近似字节数。读取失败时保留可用字段，省略未知数值。
- 可选的 `--details` 增加 Compose 项目与服务名、镜像引用、重启次数，并在本地比较镜像标签与运行中的镜像。不会访问远端仓库或拉取镜像。详见[容器事件](10-docker-events.md)。
- 数据形如 `[{"name":"wiki","state":"running","health":"healthy","cpu":2.3,"memoryBytes":104857600}]`。默认文件不包含环境变量、标签、镜像名、端口、卷和日志。需要手工查看多台主机的离线快照时，另用[多主机 Docker 服务清点](07-inventory.md)。两种文件用途和格式不同。

### 2、让采集容器读取

在上面的 `docker run` 镜像名称之前添加以下参数。请挂载数据目录以便看到原子更新。建议先用 `sample` 确认只包含预期容器，再运行 `run`。

```sh
--mount type=bind,src=/srv/navhub-monitor/data,dst=/data,readonly \
-e NAVHUB_DOCKER_FILE=/data/docker.json
```

每次上报前重新读取，要求为绝对路径的普通文件。未配置、文件超过 128 KiB、修改时间超过 180 秒或在未来、符号链接、容器名重复、状态或字段不符合约定时，整组容器数据省略，主机数据照常上报。有效空数组表示此次没有匹配到容器。

## 四、累计流量与网络质量

### 1、网卡计数和主机坐标

`rxBytes` 和 `txBytes` 读取 Linux 网卡原始累计收发字节数，使用与速率相同的接口范围。单网卡的 `interface` 为网卡名，多网卡累计值相加并附上网卡集合标识。网卡重建、重启主机或更换统计范围可能导致计数回退或跳变。需要稳定的流量统计时，建议显式配置单个网卡。计数缺失或超出精确整数上限时省略相应字段。

可选的 `NAVHUB_LOCATION` 为本机地图位置，按「纬度,经度」填写十进制度数。纬度范围为 −90 至 90，经度范围为 −180 至 180。默认不定位。为了保护部署位置，可填写城市中心的近似值。

### 2、可选节点检查

网络检查默认关闭。仅为管理员明确指定且有权检查的主机和服务启用。把以下示例保存为宿主机 `/etc/navhub/probes.json`，允许采集容器读取。示例目标均为采集器所在网络命名空间的回环地址，请按实际情况替换。

```json
[
  {"name":"本机网络","kind":"icmp","address":"127.0.0.1"},
  {"name":"站点入口","kind":"tcp","address":"127.0.0.1:443"}
]
```

在 `docker run` 的镜像名称前添加以下参数。网络检查、坐标和网卡选择可以分别使用。

```sh
--mount type=bind,src=/etc/navhub/probes.json,dst=/etc/navhub/probes.json,readonly \
-e NAVHUB_PROBES_FILE=/etc/navhub/probes.json \
-e NAVHUB_LOCATION=31.23,121.47 \
-e NAVHUB_NETWORK=eth0
```

- 配置文件要求绝对路径、普通文件、最大 8 KiB。启动时校验全部 1 至 8 项，名称唯一且最长 32 字符，检查目标不可重复。仅支持单个 IP 地址，不解析域名或网段。配置有误时采集器退出，修改后重新启动。
- `tcp` 为默认类型，填写单个 IP 和端口，例如 `127.0.0.1:443` 或 `[::1]:443`。只测 TCP 建连时延，不发送应用层内容。端口未监听也会导致连接失败。请分别解读 TCP 连接失败率和 ICMP 回显丢包率。
- `icmp` 填写不带端口的 IPv4 或 IPv6 地址。使用 Linux [非特权 Ping 套接字](https://docs.kernel.org/networking/ip-sysctl.html#ping-group-range-2-integers)。环境不支持时会跳过该目标，保留其余检查和主机数据。可改用自有服务的 TCP 入口。无需添加容器能力或挂载外部命令。
- `run` 每个上报周期依次检查每个目标一次，单项超时 1 秒。目标均超时时请为上报间隔额外预留约 8 秒。每项保存最近最多 10 次检查，重启后重新累计。上报显示名称、类型、尝试次数 `sent`、成功次数 `received` 和成功样本的平均毫秒数 `latencyMs`，不上传目标地址字段。全部失败时省略时延，失败率为 `(sent - received) / sent`。
- 设置检查文件后，`sample` 和 `once` 也会各执行一轮检查。`sample` 仅打印结果，`once` 同时上报。备份心跳不读取节点配置，也不进行网络检查。

## 五、复测

```sh
(cd agent && cargo fmt --check && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings)
python3 -B -W error agent/test_docker_stats.py
docker build --target test ./agent
```

---
- [设备与事件](04-fleet.md)
- [返回文档中心](../../README.md)
