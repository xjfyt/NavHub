# 配置文件

> **对应代码**
> - `backend/src/config.rs`、`config.example.toml`
>
> **维护提示** — 配置项变更时同步更新本文档。
> **最后验证** — 2026-12-12（文档结构与本地链接）

## 一、配置文件位置

| 文件 | 用途 | 是否纳入版本控制 |
|------|------|------------------|
| `config.example.toml` | 配置示例 | 是 |
| `config.toml` | 实际配置 | 否（已加入 .gitignore） |

未配置 `[services]` 时，所有已登录的非访客成员可使用服务目录，不发起服务探测。`allowed_user_ids` 可将访问范围限制为管理员及名单内已关联 SSO 的成员，空数组仅允许管理员。配置该项会停用公开状态页及相关 Webhook。详见[访问名单与验收](../02-getting-started/04-first-workspace.md#三限制服务中心访问)。参阅[目标与集成](../04-modules/07-services/02-targets.md)设置 `local_hosts`、`[[services.targets]]` 和独立凭据。部署后重启所有实例。

## 二、配置优先级

1. 环境变量（`NAVHUB__<SECTION>__<KEY>`）
2. 后台运行时覆盖（存储在 `app_settings` 表）
3. `config.toml` 文件
4. 默认值

## 三、配置项说明

### 1、服务器配置

```toml
[server]
host = "0.0.0.0"          # 监听地址
port = 8088                # 监听端口
public_url = "http://localhost:8088"  # 生产环境反代域名
# trusted_proxies = ["10.0.0.0/8", "172.18.0.1"]  # 受信反向代理 IP/CIDR
```

### 2、数据库配置

```toml
[database]
host = "127.0.0.1"         # 数据库主机
port = 5432                # 数据库端口
user = "navhub"            # 数据库用户
password = "CHANGE_ME"     # 数据库密码
database = "navhub"        # 数据库名
max_connections = 10       # 最大连接数
```

### 3、Redis 配置

```toml
[redis]
host = "127.0.0.1"         # Redis 主机
port = 6379                # Redis 端口
password = ""              # Redis 密码（无密码留空）
db = 0                     # Redis 数据库编号
```

### 4、超级管理员配置

```toml
[superadmin]
username = "superadmin"    # 超级管理员用户名
password = "superadmin"    # 超级管理员密码（首次登录强制修改）
email = "admin@example.com"  # 超级管理员邮箱
display_name = "Super Admin"  # 显示名称
# password_login_enabled = true  # 是否允许超管用账号密码登录
# first_sso_bind = false  # 首位 SSO 登录用户自动升级为 superadmin
# first_sso_bind_allowlist = ["admin@example.com"]  # 首位 SSO 登录白名单
# force_change_password = true  # 是否要求超管首次登录强制修改密码
```

### 5、SSO 配置

```toml
[sso]
enabled = false            # 是否启用 SSO
issuer = "https://sso.example.com"  # OIDC Issuer
client_id = "CHANGE_ME"   # 客户端 ID
client_secret = "CHANGE_ME"  # 客户端密钥
redirect_uri = "http://localhost:8088/auth/callback"  # 回调地址
scopes = ["openid", "profile", "email"]  # 请求的权限范围
# jwks_uri = ""  # JWKS 端点（留空则从 issuer 推导）
```

### 6、应用配置

```toml
[app]
audit_retention_days = 90  # 审计日志保留天数
session_ttl_days = 7       # 会话有效期（天）
upload_max_mb = 2          # 上传文件大小限制（MB）
log_level = "info"         # 日志级别
# log_format = "pretty"   # 日志格式：pretty 或 json
# admin_fetch_max_concurrency = 2  # 管理员抓取任务最大并发数
# tls_accept_invalid_certs = false  # 是否关闭 HTTPS 证书校验
# favicon_allow_private_targets = false  # 是否允许 favicon 代理访问私有 IP
# readyz_check_storage = false  # 是否在就绪探测中检查 S3
# readyz_storage_timeout_ms = 2000  # S3 就绪探测超时（毫秒）
```

### 7、S3 存储配置

```toml
[storage.s3]
endpoint = "https://s3.example.com"  # S3 端点
region = "us-east-1"       # 区域
bucket = "navhub"          # 存储桶
access_key = "CHANGE_ME"   # 访问密钥
secret_key = "CHANGE_ME"   # 秘密密钥
path_style = true          # 是否使用路径风格
key_prefix = "assets"      # 键前缀
presign_ttl_secs = 86400   # 预签名 URL 有效期（秒）
```

### 8、天气配置

```toml
[weather]
key = ""                   # 旧版预留字段，当前天气组件使用 Open-Meteo
```

### 9、前端配置

```toml
[frontend]
dist_dir = "./frontend/dist"  # 前端静态文件目录
```

## 四、环境变量覆盖

所有配置项均可通过环境变量覆盖，格式为 `NAVHUB__<SECTION>__<KEY>`：

```bash
# 示例
NAVHUB__DATABASE__HOST=postgres
NAVHUB__DATABASE__PASSWORD=secret
NAVHUB__SERVER__PORT=9000
NAVHUB__APP__LOG_LEVEL=debug
```

## 五、运行时覆盖

超级管理员可在后台管理 SSO，服务端会读取保存的 SSO 配置。系统设置中的六个旧开关仅保存到 `app_settings`。它们不会覆盖部署参数、改变权限、停止审计或开启调试模式。详情见[管理后台](../04-modules/04-frontend/05-admin.md)。

---
- 上一篇：[02-getting-started/03-data-directory.md](../02-getting-started/03-data-directory.md)
- 下一篇：[02-design-tokens.md](./02-design-tokens.md)
- [返回文档中心](../README.md)
