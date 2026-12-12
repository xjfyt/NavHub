# 磁盘健康与 SMART 告警

> **对应代码**
> - `agent/smart_stats.py` — 宿主机按指定磁盘运行只读查询并生成摘要
> - `agent/src/smart.rs`、`agent/src/snapshot.rs` — 校验字段、文件大小和时效
> - `backend/src/handlers/fleet/stats.rs`、`backend/src/handlers/fleet/events.rs` — 校验上报和合并事件
> - `frontend/src/services/monitor/Disks.tsx` — 磁盘卡片与缺测状态
>
> **维护提示** — 修改字段时同步更新生成脚本、两端校验、卡片和测试。保留旧采集器无磁盘信息时的未知状态。
> **最后验证** — 2026-12-12，OrbStack Linux 容器及桌面 Edge。使用合成样本，未访问真实硬盘或生产主机。

## 一、先区分健康和容量

打开「服务中心 → 监控面板 → 磁盘」。卡片顶部是主机最后一次上报时间，磁盘行内是各自的 SMART 采样时间。底部使用率来自主机采集器选择的挂载点。一个卷可能跨多块物理盘，容量和物理健康分别显示。

![磁盘面板示例，合成了通过、异常、需关注和未知四种情况](../../assets/navhub-disk.png)

| 标识 | 判定与处理 |
|---|---|
| 异常 | SMART 明确未通过，或 NVMe 的严重警告位非零。查看设备与事件中的磁盘告警及发生时间 |
| 需关注 | SMART 通过，但 NVMe 累计介质错误非零、额定耐久度用量达到 100%，或备用空间低于设备阈值。此状态只在卡片提示，不触发故障告警 |
| 通过 | 收到明确通过结果且未触发上述规则。一次通过无法排除所有硬件故障 |
| 未知 | 未接入 SMART、设备不支持、休眠、读取失败或缺少判定字段。未知数值显示为短横线，实测零值保留 |
| 已过期 | 主机心跳无效、样本已超过 15 分钟，或采样时间超前本机时钟 60 秒以上。卡片仅保留上次读数 |

NVMe 备用空间是设备预留容量比例，和卷的可用空间含义不同。图条最多显示满格，耐久度已用的原始数值允许大于 100%。介质错误按设备累计值显示。卡片不猜测 ATA 厂商自定义属性或剩余寿命。

## 二、部署只读快照

1. 先升级 NavHub 和[独立采集器](08-collector.md)。旧版只需保留原配置。确认 Linux **宿主机**已安装支持 JSON 输出的 smartmontools，并使用有读取权限的本地账户。不需要向采集容器授予设备访问权限、特权模式或 Docker Socket。
2. 确认磁盘路径及别名后，在宿主机执行下方示例。只列出已确认且授权查询的设备。不要对同一个 NVMe 控制器重复登记控制器和命名空间。
3. 在宿主机调度器中每 5 分钟更新一次快照，使用可信可执行文件搜索路径、脚本绝对路径和专用输出目录。目录和文件需要允许容器 UID 10001 读取，沿用 [Docker 快照权限设置](08-collector.md)。脚本原子替换目标，权限最多为 0640。
4. 在 `collector.env` 中设置 `NAVHUB_SMART_FILE=/data/smart.json`。使用独立 Compose 时，默认数据目录已经只读挂载为 `/data`。重建采集器后核对控制台及磁盘卡片。

```sh
python3 -B agent/smart_stats.py \
  --drive archive=/dev/sda --drive cache=/dev/nvme0 \
  --output /srv/navhub-monitor/data/smart.json

docker compose --env-file /etc/navhub/collector.env -f docker-compose.agent.yaml up -d --build --force-recreate
```

每台主机可指定 1 至 32 块磁盘，别名与设备路径分别唯一。别名长度为 1 至 32 个字符，以 ASCII 字母或数字开头，可包含点、下划线和短横线。别名会显示给设备所有人，避免使用设备序列号。仅支持 Linux 下的整盘 `/dev/sd…`、NVMe 控制器和命名空间。软件 RAID、需要特殊透传参数的控制器、虚拟机及云盘可能无法提供 SMART。

脚本只查询指定设备，不枚举其他磁盘，不修改 SMART 设置，不启动自检。对 `/dev/sd…` 传入 `-n standby`，设备或桥接器是否支持低功耗检测取决于硬件。每块盘查询超时为 8 秒。脚本退出码 0 表示已写入且各盘都有明确判定，1 表示写入失败，2 表示参数错误或至少一块盘没有明确判定。即使某块盘不可读，也会尽量写入其他磁盘的结果及该盘的未知状态。检查结果应以文件中的各盘字段为准。

## 三、数据边界和告警

快照使用 JSON 数组。每项必填 `name`、`protocol` 和 Unix 秒时间戳 `sampledAt`。可选字段只包含 `passed`、`temperature`、`hours`、`wear`、`criticalWarning`、`mediaErrors`、`spare`、`spareThreshold`。采集器仅接受绝对路径、非符号链接的普通文件，大小最多 16 KiB。文件和每条记录均须在 15 分钟内生成。格式错误、超龄或包含其他字段时整份 SMART 快照被跳过，主机其余数据照常上报。不要直接保存或上传 smartctl 的原始输出。

服务端对异常磁盘按主机合并事件，以别名跟踪每块盘。收到同一别名明确、及时的通过结果时才移除该异常，所有异常都移除后结束事件。缺失、未知和过期读数均不能视为恢复。别名更改会影响判定，故障处置期间请保留原别名。请同步主机、服务器及桌面时钟。

字段依据见 [smartctl 手册](https://manpages.debian.org/trixie/smartmontools/smartctl.8.en.html)和 [smartmontools NVMe JSON 输出](https://www.smartmontools.org/static/doxygen/nvmeprint_8cpp_source.html)。

## 四、复测

```sh
python3 -B -W error agent/test_smart_stats.py
(cd agent && cargo test --locked smart::tests)
(cd backend && cargo test --locked handlers::fleet::stats::disk_tests)
(cd frontend && npx vitest run src/services/monitor/Disks.test.tsx)
docker build --target test ./agent
```

上述单元测试只使用合成数据。实际运行效果取决于设备、桥接器和 smartmontools 版本，部署后应核对首份摘要。

---
- [监控面板](09-monitor.md)
- [返回文档中心](../../README.md)
