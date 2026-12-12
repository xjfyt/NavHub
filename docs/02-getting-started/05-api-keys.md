# 用 Codex 管理 NavHub

> **对应代码** — [技能源码](../../skills/navhub/SKILL.md)、[个人密钥接口](../../backend/src/handlers/api_keys.rs)、[权限检查](../../backend/src/auth/middleware.rs)
>
> **维护提示** — 修改认证、权限、命令或目录时同步更新。
> **最后验证** — 2026-12-12

在 Codex 里输入「$navhub 把 GitHub 固定到 Dock，在研发分类的第一格加一个上海时钟，只给我看预览」。技能会先读取你的工作区，检查分类归属和现有图标，列出拟新增、移动和保留的内容。你也可以直接用 Python 工具查看计划。

## 一、创建个人 API Key

1. 在自己的 NavHub v0.3.1 或更高版本登录。SSO 用户直接用原来的登录方式。首次登录要求修改密码时先在网页完成。
2. 从头像菜单打开「偏好设置 → API Key」。按设备或用途取名，例如「笔记本 Codex」。默认只读、90 天有效，可选 1 至 365 天。需要实际更改资源时选读写。
3. 点击「创建 API Key」，然后选择「复制配置」。完整密钥只在创建时显示一次。把配置保存到运行 Codex 的电脑，保存后关闭提示。不要将密钥发送给助手或贴进项目。

![个人 API Key 的名称、权限和有效期设置](../assets/navhub-api-keys.png)

个人 API 默认可用，无需修改部署配置。每个账号最多同时持有 20 个有效密钥。匿名访客和静态演示站没有创建入口。已登录的 guest 角色仅可创建只读密钥。

## 二、安装技能并连接

在运行 Codex 的 macOS 或 Linux 电脑上准备 Python 3.9 或更高版本。已有同版本仓库时，直接从仓库根目录执行第二段。

```sh
git clone --depth 1 --branch v0.3.1 https://github.com/xjfyt/NavHub.git
cd NavHub
```

```sh
skills_dir="${CODEX_HOME:-$HOME/.codex}/skills"
mkdir -p "$skills_dir"
if [ ! -e "$skills_dir/navhub" ] && [ ! -L "$skills_dir/navhub" ]; then
  ln -s "$PWD/skills/navhub" "$skills_dir/navhub"
fi
python3 -B skills/navhub/scripts/navhub.py init
```

链接随本地仓库更新，移动仓库后需要重建。也可以把发行附件里的 `navhub` 整个目录解压到上述技能目录。重开 Codex 会话后用 `$navhub` 调用。其他支持 SKILL.md 的工具可直接读取项目中的 `skills/navhub/SKILL.md`。

`init` 创建仅本人可读写的 `~/.navhub.env`，已有文件会保留。在本地编辑器里把「复制配置」得到的两行填入文件，替换示例。旧版试用文件需移除用户名和密码。

```dotenv
NAVHUB_URL=https://nav.example.com
NAVHUB_API_KEY=在本机填入完整密钥
```

站点地址只填根地址，不附加 `/api`。远程使用 HTTPS，本机可用 `http://127.0.0.1:8088`。文件应归本人所有且不能是符号链接。多实例可用 `--env /私有路径/实例.env` 选择其他配置。

```sh
chmod 600 "$HOME/.navhub.env"
python3 -B skills/navhub/scripts/navhub.py status
python3 -B skills/navhub/scripts/navhub.py inspect
```

`status` 检查公开站点和就绪状态。`inspect` 验证密钥，返回账号、角色、`apiKeyScope`、服务中心授权及可见分类。确认站点和账号正确后再修改。对照游客视角可执行 `inspect --guest`。

## 三、先预览，再执行

在 Codex 中可以这样说。

- 「$navhub 整理研发分类，把已有 GitHub 移到第一格并固定到 Dock，保留其他图标，先预览。」
- 「$navhub 建立名为值班的独立场景，切换到深色主题，保留默认桌面。」
- 「$navhub 检查研发分类推送给了谁，普通成员能否修改。只查询。」
- 「$navhub 列出我的服务、工作空间及未确认告警，说明哪些资源当前账号无权读取。」

也可以手工验证。下面的计划将时钟放在研发分类首位，使用上海时区。对同名的多个分类，先通过 `inspect` 确认 UUID，再在计划中用 `id` 定位。

```sh
plan=$(mktemp)
cat > "$plan" <<'JSON'
{"groups":[{"name":"研发","front":true,"items":[{"widget":"clock","config":{"timeZone":"Asia/Shanghai"}},{"name":"GitHub","url":"https://github.com/","pin":true}]}]}
JSON
python3 -B skills/navhub/scripts/navhub.py sync "$plan"
```

预览不写入。确认目标和变更后，将下方占位符换成预览中的 `fingerprint`。数据变动导致指纹不匹配时，重新预览。

```sh
python3 -B skills/navhub/scripts/navhub.py sync "$plan" --apply --expect '预览返回的指纹'
python3 -B skills/navhub/scripts/navhub.py sync "$plan"
```

执行前会将涉及对象的快照和执行记录保存在 `~/.navhub/backups/`，请按私有数据保管。执行后回读，重复预览的 `changes` 应为空。多步修改可能部分成功，失败时先检查执行记录和当前状态。

## 四、可管理的资源和权限

| 任务 | 入口 | 边界 |
|---|---|---|
| 分类、图标、组件、排序、Dock、场景、推送与角色 | `sync` | 本人、共享编辑或相应管理权限 |
| 文件夹、上传、引擎、图库、壁纸、消息与个人偏好 | `resources` 查接口，`api` 执行 | 按对象归属和角色检查 |
| 服务、空间、依赖、状态页、监控、资产与自动化 | 同上 | 还会检查服务中心名单、发布许可及部署开关 |
| 用户、站点设置、公告、审计与 SSO | 同上 | 后台沿用角色限制，SSO 配置仅超级管理员可管理 |
| 创建或撤销个人密钥、修改本地密码 | 网页会话 | 不能用个人密钥再次签发密钥或改密 |
| 数据库、对象存储连接、探测目标和其他部署项 | 服务器配置文件、部署环境 | 需单独具备主机操作权限，个人密钥不授予主机权限 |

```sh
python3 -B skills/navhub/scripts/navhub.py catalog 时钟
python3 -B skills/navhub/scripts/navhub.py resources 服务
python3 -B skills/navhub/scripts/navhub.py api GET /api/services
```

`resources` 在本地查找接口，不代表账号已获授权。`api` 直接访问本站业务接口，非 GET 需显式传 `--apply`。它不会自动备份、去重或回读，先核对现状，修改后再查一次。参阅[接口总览](../04-modules/03-api/01-overview.md)和[角色权限](../04-modules/01-auth/02-permissions.md)。

## 五、常见问题和撤销

- 只读 Key 可以查询和预览。读写 Key 仍受当前账号、共享范围和资源归属限制。SSO 普通用户不能借此管理用户，管理员的只读 Key 也不能写入。
- 返回 401 时确认实例版本、地址、有效期和密钥状态。反向代理需保留 `Authorization` 请求头。返回 403 时查看错误原因，检查 Key 范围、角色、名单及共享编辑授权。部分不可见对象会返回 404。
- 更换设备或怀疑泄露时，在「偏好设置 → API Key」按名称和前缀撤销。撤销后新的请求会被拒绝。退出网页登录不会撤销 Key。更改角色、密码、SSO 绑定或要求强制改密时原 Key 失效。恢复旧数据库后需复核并撤销不再使用的密钥。

---

[返回文档中心](../README.md)
