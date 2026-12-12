# 设备与事件

> **对应代码**
> - `agent/` — 独立 Rust 采集器，可单独构建和更新
> - `backend/src/handlers/fleet/` — 令牌授权、状态变化、站内消息与历史
> - `backend/migrations/039_fleet.sql` — 设备、样本与事件
> - `frontend/src/services/fleet/` — 监控列表、资源趋势与接入令牌
>
> **维护提示** — 修改 Agent 字段、上报间隔或事件合并条件时同步更新本文和测试
> **最后验证** — 2026-12-12（Apple Silicon 真机采集、本机独立 PostgreSQL 与 Edge 合成数据）

查看[监控面板](09-monitor.md)了解主机、容器和流量的展示口径。[容器异常与重启](10-docker-events.md)分别记录事件，主机资源正常不会自动关闭容器事件。部署到 Linux 时可使用[容器采集手册](08-collector.md)。

## 一、选择监控项

以管理员或超级管理员登录，进入「服务中心 → 设备与事件 → 添加监控」。监控列表归创建人所有，每人最多 100 项。设备不会因服务空间或公开状态页而共享。升级后默认列表为空，未登记设备时无需安装采集器。

没有监控项时，点击「接入主机」或「关联备份任务」，表单会预选类型及对应的心跳超时时间。确认后才会登记设备。

![选择首个监控项](../../assets/navhub-enroll.png)

![使用合成数据展示主机资源趋势和备份失败事件](../../assets/navhub-fleet.png)

| 类型 | 运行位置 | 默认超时 | 使用方式 |
|---|---|---|---|
| 主机资源 | 被监控的主机 | 3 分钟 | 常驻运行，每 60 秒报告 CPU、内存、一个挂载点的磁盘使用率 |
| 备份心跳 | 实际执行任务的主机 | 25 小时 | 每次任务成功或失败后上报一次结果 |

点击「生成令牌」后只显示一次明文。为每台主机和每项任务分别登记，令牌保存到运行账号独占的文件。数据库仅保存随机令牌的 SHA-256 摘要。**请勿把令牌写入 URL、项目文件、命令参数或日志。** 轮换后旧令牌立即失效，保留历史。移除监控会撤销令牌并清除该项采样和事件，已发送的站内消息按过期策略处理。

## 二、部署采集器

在目标系统安装 Rust 工具链。仓库中的 `agent/rust-toolchain.toml` 固定了构建版本。以下示例在 POSIX 终端执行。只需给运行账号授予读取资源与令牌文件所需的权限，无需 Docker Socket 或后台账号。

```sh
cd agent
cargo build --release --locked
./target/release/navhub-agent sample
```

`sample` 只打印本机使用率和可用的扩展指标，不发起网络请求。用安全的密钥管理工具将令牌写到专用文件，限制文件权限，例如 `0600`。请替换服务器地址和文件路径。

```sh
export NAVHUB_URL=https://nav.example.org
export NAVHUB_AGENT_TOKEN_FILE=/etc/navhub/host-token
export NAVHUB_INTERVAL=60
export NAVHUB_MOUNT=/
./target/release/navhub-agent once
```

确认页面出现最新上报时间后，执行 `./target/release/navhub-agent run`，可交由已有进程管理工具托管。两次上报间隔至少 10 秒。若刚运行过 `once` 就启动常驻模式，首次请求可能被限流，下个周期自动重试。

- `NAVHUB_URL` 使用 HTTPS 根地址，禁止账号密码、查询参数和重定向。仅本机回环允许 HTTP。远端主机请替换网页示例中的本机地址。采集器使用系统信任链，不继承 HTTP 代理。
- 也可以由服务管理器注入 `NAVHUB_AGENT_TOKEN`，优先读取 `NAVHUB_AGENT_TOKEN_FILE`。每次发送前重新读取文件。收到 401 会退出，应核对令牌、创建人的角色和进程配置。
- `NAVHUB_INTERVAL` 支持 15 到 3600 秒。超时从注册或上次上报起算，范围 1 分钟至 31 天。建议至少留出三个上报周期，避免短时网络抖动触发告警。
- `NAVHUB_MOUNT` 选择实际挂载点，默认使用根卷。采集器还可发送负载、容量、运行时间、网络与磁盘速率，显式启用后上报容器名称与状态。容器中的系统视图可能与宿主不同，应在实际目标主机检查 `sample`。
- 前端切换 CPU、内存、磁盘可以查看过去 24 小时的 15 分钟均值。最新读数取单次采样。没有样本的时间段留空。资源阈值默认 90%，任一指标达到阈值就进入预警，范围为 1% 至 100%。

## 三、把心跳接入备份任务

为每个任务登记独立的「备份心跳」。在仓库根目录配置采集器和令牌，按场景选择下面一条任务命令。

```sh
export NAVHUB_URL=https://navhub.example.org
export NAVHUB_AGENT_TOKEN_FILE=/etc/navhub/backup-token
export NAVHUB_AGENT_BIN=/usr/local/bin/navhub-agent
# 直接运行仓库的 backup.sh，沿用原有数据库环境变量
./scripts/backup-with-heartbeat.sh
# 或者用自有的备份与验证程序，参数逐个传递
./scripts/backup-with-heartbeat.sh /opt/backup/run-and-verify
```

包装脚本先运行备份，再上报 `backup-ok` 或 `backup-failed`。不会把令牌变量传给备份进程。备份失败时保留原退出码，仅上报失败时返回 1。任务本身不受上报配置是否完整的影响。可用 `./scripts/test-backup-heartbeat.sh` 复核四种组合。

心跳只能反映脚本上报的结果。请定期执行备份恢复演练。若任务未执行、进程被杀或无法连接，服务端会按超时识别心跳逾期。

## 四、事件和告警

1. 主机达到阈值、备份报告失败或超过心跳期限都会产生事件。过期扫描每 20 秒执行，多个实例使用数据库行锁避免重复发送。
2. 同一设备连续异常只打开一条事件，记录最初触发原因，卡片展示最新状态。首次健康上报结束事件并按需发送恢复消息。站内通知只发给创建人，正文不含设备名称、资源值、地址或凭据。
3. 「静默 1 小时」继续记录状态和事件，可提前取消。静默期间开始的事件不补发告警或恢复消息。静默期间结束的事件也不补发恢复消息。站内消息保留 7 天。
4. 样本保留约 7 天，结束超过 30 天的事件由后台分批清理。列表保留最近 50 条事件，优先展示未结束的事件。当前面板可见时每 20 秒刷新。若 NavHub 自身停机，逾期判定要等后端恢复，重要系统还应有独立的外部观察点。

## 五、接口与复测

| 方法 | 路径 | 用途 |
|---|---|---|
| GET、POST | `/api/admin/fleet` | 列表与事件，或创建监控并返回一次性可见的凭据 |
| PATCH | `/api/admin/fleet/{id}` | `minutes` 为静默分钟数，0 取消，最多 10080 |
| POST | `/api/admin/fleet/{id}/rotate` | 轮换令牌 |
| GET | `/api/admin/fleet/{id}/history` | 当前账号该项监控的近 24 小时趋势 |
| GET | `/api/admin/fleet/usage` | 查看本人设备的[按日流量](09-monitor.md) |
| DELETE | `/api/admin/fleet/{id}` | 撤销并删除 |
| POST | `/api/fleet/report` | 仅按 `Authorization` 请求头中的 Bearer 令牌识别设备 |

上报 JSON 限 192 KiB。主机可附带可选的 `stats` 对象，容器上限为 128 个，名称上限为 128 字节。每次完整替换上一份快照，缺失项不沿用旧值。主机格式为 `{"cpu":12.5,"memory":60,"disk":30.2}`，备份格式为 `{"success":true}`。成功返回 204，令牌无效返回 401，类型或数值不符合约定会被拒绝，过快重复上报返回 429。没有通过上报接口读取设备、运行命令或下发脚本的功能。

```sh
(cd agent && cargo fmt --check && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings)
(cd frontend && npx vitest run src/services/fleet)
(cd backend && cargo test --locked handlers::fleet)
```

数据库专项需把 `NAVHUB_SERVICES_TEST_URL` 指向本机隔离测试库 `navhub_services_test`，再运行 `cargo test --locked handlers::fleet -- --include-ignored`。本机验收使用临时数据库、真实 Agent 和 API，覆盖资源上报、趋势、轮换、撤销、备份失败站内通知与恢复。未验证 Linux、Windows 真机和长期连续运行。

---
- [服务中心](01-overview.md)
- [返回文档中心](../../README.md)
