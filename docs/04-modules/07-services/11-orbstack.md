# OrbStack 四节点网络验收

> **对应代码**
> - `agent/Dockerfile.static` — 构建可直接复制的静态 Linux 采集器
> - `scripts/test-orb-fleet.sh` 和 `scripts/orb_fleet.py` — 采样、模拟服务中断、校验与清理
> - `agent/src/probes.rs` — TCP 建连和 Linux 非特权 ICMP 检查
>
> **维护提示** — 修改检查目标、速率字段、拓扑名称匹配或权限处理时同步更新验收条件
> **最后验证** — 2026-12-12，Apple Silicon 上的四台临时 OrbStack Linux 虚拟机，静态 AArch64 采集器

## 一、适用范围

这项验收在本机手工运行，独立于 CI。使用四台专用临时虚拟机验证同一份静态二进制可以在不同 Linux 发行版采集主机信息，区分服务停机、网络连通与无权发送 ICMP 三种情况。脚本只执行 `sample`，无需上报令牌，不写入 NavHub 服务端。

| 虚拟机 | 设备及探测名称 | 已验证系统 | 地图演示坐标 |
|---|---|---|---|
| `nh-test-ubuntu` | Ubuntu | Ubuntu 24.04 | 上海，31.23、121.47 |
| `nh-test-debian` | Debian | Debian 13 | 北京，39.90、116.41 |
| `nh-test-rocky` | Rocky | Rocky Linux 9 | 深圳，22.54、114.06 |
| `nh-test-alpine` | Alpine | Alpine Linux | 东京，35.68、139.69 |

地图坐标仅用于检查布局。流量和延时均来自本机虚拟网络，不代表跨城链路。虚拟机可能共享内核资源，部分系统读数相同属于正常现象。

## 二、准备环境

需要 macOS、OrbStack CLI、本地 Docker、Python 3.9 或更高版本。虚拟机需有独立的私有 IPv4 地址，支持 `ip -4 -o addr show dev eth0`，能够彼此通信。Ubuntu 需有 Python 3。若尚未创建测试机，可执行以下命令。请勿复用存有业务数据的同名机器。

```sh
orbctl create ubuntu:24.04 nh-test-ubuntu
orbctl create debian:13 nh-test-debian
orbctl create rocky:9 nh-test-rocky
orbctl create alpine nh-test-alpine
```

脚本在每台虚拟机的 `/tmp` 下使用独立临时目录，普通用户执行采集器。在 Ubuntu 的虚拟网络地址上临时监听一个自动分配的 TCP 端口，只提供空目录。请在不对外开放的测试网络运行。

如果 `net.ipv4.ping_group_range` 原本禁用了非特权 Ping，会先保留受限样本，再通过 `orbctl run -u root` **仅在该测试机内**临时允许采集账号的主组发送 ICMP。原有范围已涵盖该组时保持原样。其他权限策略会使测试停止。

## 三、执行与结果

在仓库根目录运行。每次选择新的私有输出目录。首次使用可由脚本调用 Docker 构建当前架构的静态二进制。

```sh
out=$(mktemp -d)
scripts/test-orb-fleet.sh "$out"
printf '%s\n' "$out"
```

复用已构建且架构匹配的可信二进制时，可改用 `scripts/test-orb-fleet.sh "$(mktemp -d)" "$out/static/navhub-agent"`。

每个阶段在输出目录下保存 `ubuntu.json`、`debian.json`、`rocky.json`、`alpine.json`。每个样本检查 `eth0`、累计收发字节数、地图位置和另外三台主机的名称。指向 Ubuntu 的三条连接使用 TCP，其余九条链路使用 ICMP。

| 输出目录 | 临时服务 | 预期结果 |
|---|---|---|
| `restricted/` | 运行 | 仅保存原本禁用非特权 Ping 的主机。省略 ICMP 结果，已配置的 TCP 检查仍可用 |
| `round1/` | 运行 | HTTP 空目录返回 200。三条 TCP 连接和九条 ICMP 链路全部成功 |
| `round2/` | 停止 | 三条 TCP 建连失败，成功次数为 0，省略时延。九条 ICMP 仍成功 |
| `round3/` | 原端口恢复 | 三条 TCP 恢复，九条 ICMP 仍成功 |

本次实际验收保留了 Ubuntu 和 Alpine 的受限样本，三轮共 12 份主机报告符合预期。每份报告为一次独立 `sample`，因此每个目标的 `sent` 为 1。常驻运行的滑动窗口见[采集器说明](08-collector.md)。如需复核[监控面板](09-monitor.md)的拓扑连线，应在隔离环境中按表格的名称分别登记设备并按顺序上报，遵守上报间隔。

## 四、收尾与异常

脚本会停止临时 HTTP 服务、清理本次临时目录、恢复并复核 Ping 权限，保留虚拟机和本地 JSON。正常完成时终端显示 `All three rounds passed`。测试机生命周期由创建方管理，命令不会删除虚拟机。

遇到宿主机关机或进程被强制终止时，应核对专用测试机的临时目录、残留服务和 `/proc/sys/net/ipv4/ping_group_range`。若无法确认原始权限，重新创建专用测试机后再复测。报告包含设备资源和演示位置，避免将结果提交到仓库。

---
- [Linux 主机采集与 Docker 容器状态](08-collector.md)
- [返回文档中心](../../README.md)
