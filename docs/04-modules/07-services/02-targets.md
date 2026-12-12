# 服务中心探测目标与只读集成

> **对应代码**
> - `backend/src/service_probe.rs` — 调度入口、网络检查与证书有效期
> - `backend/src/service_probe/config.rs` — 目标配置、地址权限与前端可见字段
> - `backend/src/service_probe/adapters.rs` — 集成授权和指标提取
> - `backend/src/handlers/services/` — 绑定权限、调度、采样与历史
>
> **维护提示** — 增加类型时同步核对凭据权限、允许展示的字段、离线测试和[配置示例](../../../config.example.toml)
>
> **最后验证** — 2026-12-12，核对上游接口，使用本机模拟响应测试

## 一、从纯导航启用监控

旧配置可直接启动。未配置探测目标时服务中心只提供服务目录与浏览器入口。服务的内外网地址供用户点击打开，后端检查只访问部署者在 `config.toml` 中声明且管理员已绑定的目标。检查结果描述 **NavHub 后端所在网络** 的可达性。两条地址都由同一台后端检查。

1. 在运行 NavHub 的机器或容器网络中确认能解析并访问目标。优先使用应用专用的只读健康检查接口。
2. 复制以下配置，替换地址。已有 `[services]` 时合并配置，保留一个表头。每个目标使用独立的 `[[services.targets]]`。
3. 将所需凭据作为环境变量注入后端。重启后端，若更改了容器环境变量则重新创建容器。多实例使用相同配置。
4. 以管理员身份打开服务中心，编辑服务，在外网或内网监控项中选择对应目标并保存。打开详情查看最近一次检查。未绑定的目标不会被定时访问。

```toml
[services]
local_hosts = ["nav.home.arpa"]

[[services.targets]]
id = "files-public"
label = "文件服务 · 外网"
kind = "https"
url = "https://files.example.com/health"
interval_secs = 60

[[services.targets]]
id = "files-home"
label = "文件服务 · 内网"
kind = "tcp"
url = "tcp://files.home.arpa:443"
allow_private = true
```

`local_hosts` 填写浏览器访问 **NavHub** 时使用的主机名或 IP，不含端口、协议或路径。最多 64 项，IPv6 写成 `[fd00::1]`。该名单发给已登录成员，自动模式下按主机名匹配，不能用作访问控制。内外网使用同一域名时可手动切换。

## 二、字段与检查结果

| 字段 | 约束 |
|---|---|
| `id` | 1 至 64 个英文字母、数字、连字符或下划线，区分大小写，不可重复。每个部署最多 128 个目标 |
| `label` | 管理员可见名称，1 至 80 个字符，不填密钥或内部地址 |
| `kind` | `http` 接受 HTTP 和 HTTPS，`https` 强制 HTTPS，`tcp` 只建立连接。Kuma、Jellyfin 和 Immich 见下文。其他十四种见[集成中心](03-connectors.md) |
| `url` | 完整地址，最长 2048 字节。禁止用户信息、查询串与片段。TCP 必须带端口，不能带路径 |
| `interval_secs` | 整数，默认 60，范围 30 至 3600 秒 |
| `allow_private` | 默认关闭。单个目标需要访问 RFC 1918 或 IPv6 ULA 地址时才启用 |
| `token_env` | Kuma、Immich 与[新增集成](03-connectors.md)支持，指向以 `NAVHUB_SERVICE_` 开头的环境变量。使用大写字母、数字和下划线，最长 128 个字符 |

普通 HTTP 检查发出一次 GET，读取状态和响应头，2xx 表示成功。TCP 只完成握手，无法验证应用内容与证书。HTTPS 使用正常的证书及主机名验证，能获取叶证书时显示剩余完整天数，少于一天显示 0。握手失败时通常没有证书天数。

解析、连接、TLS、请求和指标读取共用 6 秒期限。成功且耗时达到 1 秒时标为较慢。解析失败、连接失败、超时、重定向和普通 HTTP 非 2xx 响应判为离线。集成授权失败、指标格式不兼容、响应超限、地址策略拒绝标为未知，未知样本不计入可用率。相同目标 ID 更换 URL 或类型时，采样按新地址与类型隔离。修改显示名或轮换密钥保留原有历史。

## 三、接入应用

### 1、Uptime Kuma

```toml
[[services.targets]]
id = "kuma"
label = "监控汇总"
kind = "kuma"
url = "https://monitor.example.com/metrics"
token_env = "NAVHUB_SERVICE_KUMA"
```

在 Kuma 生成 [Prometheus API 密钥](https://github.com/louislam/uptime-kuma/wiki/Prometheus-API-Keys)，将值注入后端环境。NavHub 使用空用户名和密钥作为 Basic 认证密码。已有无需认证且受网络隔离保护的指标端点可省略 `token_env`。不要为接入而关闭认证。

读取 [Prometheus 指标](https://github.com/louislam/uptime-kuma/wiki/Prometheus-Integration) 中带标签的 `monitor_status`，按[上游状态定义](https://github.com/louislam/uptime-kuma/blob/master/server/prometheus.js)汇总在线、离线、待定与维护数量。不保存原始标签、监控名称和 URL。此目标的可用率表示指标端点自身的可用率。若需单独跟踪某个应用，请另设健康检查。

### 2、Jellyfin

```toml
[[services.targets]]
id = "media-home"
label = "影音库"
kind = "jellyfin"
url = "http://media.home.arpa:8096/System/Info/Public"
allow_private = true
```

读取[公开系统信息](https://github.com/jellyfin/jellyfin/blob/master/Jellyfin.Api/Controllers/SystemController.cs)中的[版本号](https://github.com/jellyfin/jellyfin/blob/master/MediaBrowser.Model/System/PublicSystemInfo.cs)，只展示数字版本，不需要管理员令牌。不保存服务器名称、标识或本地地址。

### 3、Immich

```toml
[[services.targets]]
id = "photos"
label = "相册"
kind = "immich"
url = "https://photos.example.com/api/server/statistics"
token_env = "NAVHUB_SERVICE_PHOTOS"
```

该[统计接口](https://github.com/immich-app/immich/blob/main/server/src/controllers/server.controller.ts)要求管理员身份。为管理员创建独立密钥，仅授权 [`server.statistics`](https://github.com/immich-app/immich/blob/main/server/src/enum.ts)。NavHub 通过 `x-api-key` 请求头发送密钥，从[统计结果](https://github.com/immich-app/immich/blob/main/server/src/dtos/server.dto.ts)中提取照片数、视频数与总用量（GiB）。不保存单个用户的统计数据。如果只需检测在线状态，优先选用普通 HTTPS 健康检查。

## 四、安全与故障排查

- 带凭据的请求强制使用 HTTPS。密钥只由后端环境提供，禁止写入目标 URL、标签、浏览器入口或版本库。使用专用只读密钥，避免复用其他系统的管理员密钥。
- 域名每次检查只解析一次，全部结果均须符合策略。连接固定使用已检查的地址，不继承系统代理，不跟随重定向。即使允许私网，仍拒绝回环、链路本地、共享地址段、常见云元数据地址等。部署环境还应限制应用的出站权限。
- Docker 内请使用可解析的服务名或内部域名。以同一网络中服务名为 `navhub`、容器端口为 8088 的 NavHub 为例，存活检查用 `http://navhub:8088/api/healthz`，同时启用该目标的 `allow_private`。注意 `/healthz` 可能返回前端 HTML，无法反映 API 是否存活。回环地址指向容器自身。目标若同时返回被拒绝的地址，请检查容器 DNS 配置。接口跳转至登录页时，应配置最终只读端点。
- 适配器响应最多 512 KiB。超限时可在受信任的内部代理侧裁剪必要指标，避免把原始响应写入日志。指标格式错误时核对上游版本、路径和返回内容。Kuma 至少需要一条有效监控样本。
- 管理员的目标列表只包含 ID、显示名、类型、检查间隔。只读成员收不到目标清单、业务指标、原始响应和诊断详情。若共享了访问链接，确保链接本身不携带密钥。
- 检查探测模块可在 `backend/` 运行 `cargo test --locked service_probe`。测试使用本机临时端口和模拟数据，无需连接真实应用。上线前仍应使用实际证书链和受限凭据逐项核验。

---
- [返回文档中心](../../README.md)
