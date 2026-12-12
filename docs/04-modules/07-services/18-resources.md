# 域名、镜像与搜索插件

> **对应代码** — `backend/src/resources/`、`frontend/src/services/Assets.tsx`、`SourceSearch.tsx`
>
> **维护提示** — 变更采样间隔、可访问主机或搜索响应时，同步修改示例与测试。

## 一、开启资产检查

使用管理员的本地用户 UUID 替换示例值。在配置中保留一份 `[services.resources]`。域名、镜像和搜索源合计最多 48 条。未配置时不向外部发送请求。修改后重启 NavHub。

```toml
[services.resources]
owner = "00000000-0000-4000-8000-000000000001"

[[services.resources.domains]]
host = "nav.example.com"
expires = "2028-06-30"

[[services.resources.images]]
repository = "docker.io/library/redis"
tag = "7-alpine"
upstream = "redis/redis"
```

打开「服务中心 → 监控面板 → 域名与镜像」。只有指定账号仍具备管理员权限时才可查看。启动时采集一次，以后每小时采集。刷新记录只读取已有结果。

- 域名到期日由用户填写，按 UTC 日期计算。单独解析公网地址并用 HTTPS HEAD 检查 443 端口的证书，记录到期时间变化。DNS 变化也可能来自 CDN 轮转。证书验证失败时保留上次成功的记录。
- 公共镜像支持 Docker Hub 和 GHCR。若要比对，在对应镜像条目中加 `digest = "sha256:…"`，使用实际部署的清单摘要，不能使用容器 ID 或本地 image ID。可以用 `docker image inspect --format '{{json .RepoDigests}}' 镜像名称` 查看。标签漂移需要人工确认，不自动拉取或重启。上游 GitHub 最新正式版可能属于其他分支，点击发行说明再决定是否更新。
- 数据按账号及资产隔离。保留最近 8 次变更，持续运行采集时清理 90 天未检查的记录。非公开地址被拒绝。注册域名到期与 TLS 证书续签为两个独立事件。

## 二、注册搜索插件

在相同配置中按需追加以下条目。只配置自己有权查询的站点，使用单独的低权限账号。仅支持提供公网 HTTPS 域名的根路径部署，不跟随重定向。

```toml
[[services.resources.sources]]
id = "知识库"
kind = "outline"
origin = "https://docs.example.com"
token_env = "NAVHUB_SEARCH_OUTLINE"

[[services.resources.sources]]
id = "网盘"
kind = "openlist"
origin = "https://files.example.com"
token_env = "NAVHUB_SEARCH_OPENLIST"

[[services.resources.sources]]
id = "GitHub"
kind = "link"
origin = "https://github.com"
template = "/search?q={query}&type=repositories"
```

- Outline 使用 `/api/documents.search`，OpenList 使用 `/api/fs/search`，OpenList 需先启用索引。凭据只在服务端使用。将上面的变量名加入 NavHub 容器的 `environment`，由部署环境提供值，重新创建容器。仅写入 Compose 的 .env 文件不会自动注入容器。
- 登录后按 `Alt + K`。默认只搜索站内服务、场景和网站。输入文字后点击来源才会请求该来源，最多显示 10 个同站链接。站点菜单和令牌不会共享给其他管理员。超时、索引未启用或令牌过期时，站内搜索仍然可用。
- 新增链接型插件只需填写名称、固定来源和含 `{query}` 的相对路径。选择后返回跳转链接，用户点击才会打开目标站。插件不能执行脚本。

## 三、桌面状态

服务中心有访问权限的账号登录后，桌面会比对服务入口和图标的完整网址。只忽略末尾斜杠，保留查询参数和片段。绿、黄、红、紫、灰色分别表示正常、慢、不可用、维护和未知或过期。页面可见时每分钟刷新，失去访问权限或请求失败后清除。浏览器不直接探测各服务。

[返回文档中心](../../README.md)
