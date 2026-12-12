# NavHub

[English](README.en.md) · [在线文档](https://xjfyt.github.io/NavHub/docs/) · [配置生成器](https://xjfyt.github.io/NavHub/docs/config.html)

> **对应代码**
> - `frontend/src/components/Shell.tsx` — 导航桌面
> - `backend/src/main.rs` — 应用入口
>
> **维护提示** — 主要功能、工具链、部署方式调整时同步更新
> **最后验证** — 2026-12-12（本地源码构建与旧版镜像升级）

NavHub 是开源、自托管的导航桌面与 Homelab 服务工作台。把常用网站放进 Dock，回家切到内网入口，出门走外网。网站打不开时，可以沿依赖图查看服务响应、主机负载和 Docker 容器事件。

**[在线演示](https://xjfyt.github.io/NavHub/)** · **[图文上手](docs/02-getting-started/04-first-workspace.md)** · [容器部署](docs/07-deployment/01-docker.md) · [旧版升级](docs/07-deployment/04-upgrade.md) · [文档中心](docs/README.md)

![默认桌面上的 AI 网站、分类侧栏和底部快捷栏](docs/assets/navhub-home.png)

打开演示后，按 `Alt + L` 搜索网站，或点侧栏的脉搏图标试用服务中心。演示使用模拟数据，刷新即可还原。登录、自有服务接入与管理后台需要[自行部署](#三快速部署)。[演示说明](docs/07-deployment/05-pages.md)

### v0.3.1

**[用 Codex 管理 NavHub](docs/02-getting-started/05-api-keys.md)**　用 SSO 或本地账号登录，在「偏好设置 → API Key」中创建个人密钥，将「复制配置」的两行保存到运行 Codex 的电脑上的 `~/.navhub.env`。安装仓库自带的 [navhub 技能](skills/navhub/SKILL.md) 后，就能让 Codex 预览和执行桌面、共享、服务及后台配置。默认只读，读写权限受账号与资源授权限制。

> $navhub 在研发分类加一个上海时钟，把 GitHub 固定到 Dock，保留现有图标，先给我看变更。

[桌面和移动客户端](docs/07-deployment/07-clients.md)支持连接自建站或体验演示。首页固定，网页在应用内分标签打开，支持手机、平板和桌面快捷键。

本版还增加[桌面场景和模板](docs/04-modules/04-frontend/07-scenes.md)、[浏览器扩展](docs/04-modules/04-frontend/08-extension.md)、[多地域拨测和轮播大屏](docs/04-modules/07-services/16-operations.md)、[通知和辅助分析](docs/04-modules/07-services/17-integrations.md)以及[域名、镜像与搜索插件](docs/04-modules/07-services/18-resources.md)。[验收记录](docs/08-progress/02-v031.md)列出当前范围。

![运维大屏示例，使用模拟数据](docs/assets/navhub-operations.png)

## 一、导航桌面

- **开箱即用**　AI 首页、技术论坛、常用工具、影音娱乐和开发资源各有 8 个网站，图标随镜像提供。升级后保留原有布局，可从「精选导航」选择要导入的分类。
- **图标与文件夹**　输入域名后优先匹配本地品牌，再尝试[发现站点图标](docs/04-modules/03-api/02-site-icons.md)。拖到图标边缘让位，停留在中心合并，悬停左侧分类跨组移动。也能[批量整理和撤销](docs/04-modules/06-grid/01-overview.md)。
- **启动器与 Dock**　点击头像上方的四格或 Dock 最左端的彩色九宫格，搜索全部网站。清空搜索后可拖动排序、创建文件夹。Dock 优先显示固定网站，再按本机使用频率补位。[启动器操作](docs/04-modules/04-frontend/06-launchpad.md)
- **小组件与壁纸**　右击空白处打开[小组件库](docs/04-modules/05-widgets/01-overview.md)，62 种卡片中有 45 种可试用。「偏好设置 → 背景与壁纸」内置四款[动态壁纸](docs/04-modules/04-frontend/04-wallpapers.md)，切换时保留原画面直到新图或视频首帧就绪。
- **账号与后台**　支持 OIDC 单点登录、个人数据隔离和分角色管理。管理员从头像菜单进入[管理后台](docs/04-modules/04-frontend/05-admin.md)，可推送分类、管理资源和查阅审计。

![启动器中的网站、搜索和分页](docs/assets/navhub-launchpad.png)

## 二、服务中心

右击网站选择「加入服务中心」，或按 `Alt + K` 搜索网站、服务、空间和操作。服务可按[工作空间](docs/04-modules/07-services/06-spaces.md)整理。配置健康检查后，能对照内外网的可达性、响应时间和近 30 天可用率。

![合成数据演示服务详情与可用率](docs/assets/navhub-services.png)

### 1、管理员监控

![合成主机的资源用量、网络速率与 Docker 状态](docs/assets/navhub-monitor.png)

| 想了解什么 | 从这里开始 |
|---|---|
| 主机和容器的运行状态 | [部署独立采集器](docs/04-modules/07-services/08-collector.md) · [资源、网络与流量](docs/04-modules/07-services/09-monitor.md) · [Docker 事件](docs/04-modules/07-services/10-docker-events.md) |
| 哪些服务可以接入 | [只读集成](docs/04-modules/07-services/03-connectors.md) · [Docker 清单导入](docs/04-modules/07-services/07-inventory.md) · [项目图标识别](docs/04-modules/07-services/12-brands.md) |
| 故障影响与恢复进度 | [依赖图](docs/04-modules/07-services/05-portal.md) · [磁盘健康](docs/04-modules/07-services/13-disks.md) · [趋势与备份](docs/04-modules/07-services/14-trends.md) · [证书与告警](docs/04-modules/07-services/15-alerts.md) |

![监控面板上的证书剩余天数与续签优先级，使用模拟数据](docs/assets/navhub-certificates.png)

### 2、谁能看到服务

自托管环境默认不公开服务，不接入 Docker Socket，也不主动采集主机。服务中心仅限登录成员，个人入口默认私有。管理员可共享服务摘要，内网入口须单独授权。主机监控仅管理员本人可见。

若只允许管理员和指定的已关联 SSO 账号进入，在 `config.toml` 的 `[services]` 中设置 `allowed_user_ids`。启用名单后，公开状态页同时停用，其他用户仍可登录导航桌面。省略该项时沿用原有登录成员规则。[配置示例与验收](docs/02-getting-started/04-first-workspace.md#三限制服务中心访问)

## 三、快速部署

下面的命令从当前仓库构建一体化镜像，启动 NavHub、PostgreSQL 和 Redis。准备 Docker Compose v2 和一个 S3 兼容桶。桌面内置品牌图标随镜像提供，上传头像、图库及壁纸缓存需要有效的对象存储配置。

首次试用也可在源码目录执行 `sh scripts/install.sh`，默认在新建的 `$HOME/navhub` 目录启动已发布镜像。需要 Docker Compose 和 OpenSSL。[安装脚本与凭据说明](docs/07-deployment/06-install.md)

### 1、首次安装

在仓库根目录准备配置。现有文件会保留。

```sh
test -f .env || cp .env.example .env
test -f config.toml || cp config.example.toml config.toml
```

本机试用时，在 `.env` 中设置 `NAVHUB_PUBLISH=127.0.0.1:8088` 和数据库密码，更新 `config.toml` 的 `server.public_url`、`superadmin.password` 和 `storage.s3`。保留容器监听地址 `0.0.0.0:8088`。Compose 会用环境变量指定数据库及 Redis 地址。

```sh
docker compose -f docker-compose.yaml -f docker-compose.config.yaml up -d --build --wait
curl -fsS http://127.0.0.1:8088/api/readyz
```

打开 [NavHub](http://localhost:8088)，点击侧栏头像登录。初始管理员默认为 `superadmin`，首次登录须修改初始密码。部署说明见 [Docker 部署](docs/07-deployment/01-docker.md)。

### 2、使用发布镜像

[GitHub Releases](https://github.com/xjfyt/NavHub/releases) 对应的容器镜像由 GitHub Actions 构建。已有 PostgreSQL、Redis 和 S3 的环境可在对应镜像发布后拉取固定版本。容器内的 `127.0.0.1` 指向容器自身，需在配置中填入它能访问的数据库与缓存地址。

```sh
docker pull ghcr.io/xjfyt/navhub:v0.3.1
```

使用 [Docker 部署指南](docs/07-deployment/01-docker.md)中的挂载和网络设置启动。**旧版请先备份数据库、对象存储和配置**，再按[升级与回退](docs/07-deployment/04-upgrade.md)验证登录、旧桌面和服务权限。已有部署请保持原 Compose 项目名和数据卷。

## 四、本地开发

前端采用 React 19、TypeScript 6 和 Vite 8，后端采用 Rust、Axum 和 SQLx。默认 Compose 使用 PostgreSQL 15 和 Redis 7。开发前按[构建说明](docs/02-getting-started/01-build.md)准备工具链，在 `config.toml` 指定本机可访问的依赖服务。

```sh
(cd frontend && npm ci)
./dev.sh
```

访问 [Vite 开发页](http://127.0.0.1:5173)。更多信息见[分开运行](docs/02-getting-started/02-run-and-deploy.md)、[配置覆盖](docs/03-config/01-config-file.md)和[本地验收](docs/08-progress/01-local-validation.md)。

```sh
(cd frontend && npm run lint && npm run build)
(cd backend && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked)
python3 scripts/check-docs.py
```

## 五、许可证

MIT
