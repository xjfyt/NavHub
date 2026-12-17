# 更新日志 / Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/) 风格。

## [Unreleased]

## [0.3.2] - 2026-12-17

### Changed 改进

- 桌面网站可拖入 Dock 固定。Dock 网站也可拖回可编辑分类，放置原有图标并保留快捷方式。
- 优化网页弹窗、启动台、手机侧栏和客户端标签切换的动效，遵循系统的「减少动态效果」设置。

### Fixed 修复

- 启动台直接显示桌面壁纸，手机上轻触空白即可关闭，动态壁纸保持内联播放。
- 移除桌面网站图标右上角的服务状态角标。服务中心继续显示健康状态。
- 管理后台侧栏显示当前账户头像，加载失败时回退到姓名缩写。

## [0.3.1] - 2026-12-12

### Added 新增

- SSO 和本地账号可自助创建、查看及撤销个人 API Key。默认只读，按账号、资源和服务授权检查读写请求。
- 随仓库分发 [Codex 技能](skills/navhub/SKILL.md)，支持桌面增量预览、快照、回读、接口查询和授权范围内的业务操作。[安装与配置](docs/02-getting-started/05-api-keys.md)

- 桌面增加独立场景、布局分享、按键增量同步、服务状态、扩展搜索以及 Chrome 和 Edge 收藏入口。
- 监控增加多地域拨测对比、费用与续期、故障时间线、轮播大屏及域名和镜像变化记录。
- 可选的通知、巡检和手动辅助分析默认关闭。新增迁移 048–050，分别用于资产观测、自动化和个人密钥。升级前请[备份并验证恢复](docs/07-deployment/04-upgrade.md)。
- 壁纸预览串行解码，限制像素数和分配预算，屏幕版本失败后保留原有缩略图。
- 新增首次安装脚本、独立文档站、配置生成器和英文项目介绍。

## [0.3.0] - 2026-12-12

### Changed 改进
- 重做桌面拖拽、文件夹、启动器和 Dock，提供精选默认入口、动态壁纸、组件库和新版管理界面。
- 服务中心可限制为管理员及指定的 SSO 成员，限制模式禁止匿名发布。静态演示使用隔离样本。
- 升级自动执行迁移 033–047。保留既有用户配置，升级前备份数据库及配置文件，详见[升级指南](docs/07-deployment/04-upgrade.md)。

### Added 新增
- 增加 49 个本地项目标识、资源历史趋势、逐次备份统计、磁盘健康、证书有效期和统一告警确认。
- 服务中心支持多主机资源、Docker Compose 和网络拓扑，可按个人偏好组合七种看板模块。
- 增加 PostgreSQL、Redis、RustFS 指标适配，支持 TCP 与 ICMP 检查、每日流量、月配额及费用估算。
- 增加容器异常、重启和恢复事件，本地镜像标签变更提示。详见[采集器](docs/04-modules/07-services/08-collector.md)与[升级说明](docs/07-deployment/04-upgrade.md)。

## [0.2.5] - 2026-09-27

### Fixed 修复
- 去掉 v0.2.3 加在图标名称上的半透明底色和白色光晕，恢复紧贴字形的细阴影。

## [0.2.4] - 2026-09-27

### Fixed 修复
- 容器访问宿主机公网域名超时的排查说明（发夹 NAT）。
- 自动获取图标不再把首字母占位和猜出来的路径塞进候选格，弹窗文字不再叠在一起。
- 站点图标可以来自页面里的 CDN 地址，而不只是同一主机。
- Casdoor 未标记邮箱已验证时，仍可把 SSO 绑到配置文件中的超管账号。
- 登录回调失败后不再立刻静默重试；登录次数过多时回到首页提示，不再整页显示 JSON。

## [0.2.3] - 2026-09-04

本版本在 SSO 静默续登之上加固会话与 SSRF，并系统打磨壁纸切换、弹窗/拖拽、小组件与中文界面。升级不涉及数据库迁移。

### Security 安全
- SSO 用户名冲突不再 `ON CONFLICT DO UPDATE` 接管已有账号；邮箱冲突返回 409。
- Favicon 搜索/代理拒绝 CGNAT、文档网段与 NAT64；搜索只拉取站点根路径；HTTP 连接钉住解析 IP。
- 改角色/删用户立即作废 Redis 会话；滑动续期维护 `user_sessions`；过期 `nh_sid` 会清 Cookie；`require_login` 回读库中角色。
- OIDC 支持 discovery 与可配置 authorize/token/userinfo/jwks，校验支持 ES256；SSO 默认关闭。
- 密码登录错误统一为无效凭据；后台 SSO 接口不再回传明文 `client_secret`。
- SSO 与密码登录限流分离；`prompt=none` 独立配额；限流窗口 `EXPIRE NX`。

### Fixed 修复
- SSO 回调失败始终清除 `nh_oauth`；`127.0.0.1`/`localhost` 回环归一后再进 OIDC；失败回首页登录态而非裸 JSON。
- 管理端 `/api/admin/*` 401 不再触发整页静默续登把后台卸掉。
- 游客天气不再展示 `ERROR`/`unauthorized`。
- 壁纸切换保留上一张直至新图解码完成再交叉淡入；失败重试不清成纯色；空池不宣称轮换中。
- 添加图标失败保留弹窗并 toast；S3 不可用返回 503 `storage_unavailable`。

### Added 新增
- 小组件：系统状态、今日站点；搜索引擎页签与提交；日历格子节日名。
- 组件空态可点：设置事件 / 添加歌曲 / 设置城市等。

### Changed 变更
- 默认简体中文；登录/添加/角色/审计/SSO 表单等可见文案统一；浅色壁纸磁贴对比度加强。
- 同一时刻只保留一块浮层；拖拽幽灵与文件夹合并停留高亮。
- 时钟默认 Asia/Shanghai；健康组件展示延迟与上次正常。

## [0.2.2] - 2026-09-03

本版本让 SSO 会话过期后可在 IdP 仍登录时无感续登，并修好官方 Docker 镜像的 bookworm 构建与 Postgres 健康检查。升级不涉及数据库迁移。

### Added 新增
- SSO 静默续期（Outline 式）：应用会话过期但 IdP 会话仍在时，`prompt=none` 自动重登并回到原路由；IdP 无会话则回退交互登录且不循环。
- 会话滑动续期：认证请求刷新 Redis TTL，Cookie Max-Age 最多每 60 秒重写一次。
- 本地 SSO 开发栈：`docker-compose.sso-dev.yaml` + Casdoor 形态 mock IdP（alice/alice）与 `scripts/mock-oidc/e2e_sso.py`。

### Changed 变更
- Docker 运行时基础镜像由 `debian:bullseye-slim` 改为 `debian:bookworm-slim`（并加重试），避免 bullseye apt 源 502 导致官方镜像构建失败。
- `docker-compose.yaml` 的 Postgres 健康检查改为 `POSTGRES_USER`/`POSTGRES_DB`，修复原先引用容器内不存在的 `PG_USER` 而一直 unhealthy、阻塞 `depends_on`。
- SSO 开发 overlay 将 `postgres`/`redis`/`localhost` 解析到 `host-gateway`，以便在 compose 网桥被 iptables-legacy FORWARD 丢弃的宿主上仍能连库与 IdP。

## [0.2.1] - 2026-07-15

本版本重点修复壁纸偶发长期停留在主题底色的问题，并补齐项目展示与壁纸模块文档。升级不涉及数据库迁移。

### Fixed 修复
- 升级 `crossbeam-epoch` 至 `0.9.20`、`quinn-proto` 至 `0.11.15`，修复 `RUSTSEC-2026-0204` 与高危远程内存耗尽公告 `RUSTSEC-2026-0185`。
- 壁纸列表不再向前端返回会过期的 S3 预签名 URL，改为稳定的同源 `/uploads/...` 地址；后端在每次请求时生成新的短期签名重定向。
- `/uploads/...` 重定向响应增加 `Cache-Control: no-store`，避免浏览器、代理或 CDN 复用已经过期的签名地址。
- 修复图片 `error` 事件被误判为加载成功的问题，失败时继续保留已显示壁纸或主题底色，不再把故障 URL 标记为已加载。
- 图片加载增加 20 秒卡死检测、8 秒解码保护，以及 1/3/8/15 秒退避重试；网络请求无响应时也能主动恢复。
- 修复启动预加载总是优先使用历史随机壁纸缓存的问题；现在会先判断当前是固定壁纸还是随机轮换模式，并避免原图与缩略图争抢高优先级带宽。
- 修复旧版用户偏好和本地缓存中预签名地址过期后无法自行恢复的问题；前端会识别 `X-Amz-*` 临时参数并按壁纸 UUID 重新解析稳定地址。

### Added 新增
- 新增公开接口 `GET /api/wallpapers/:id`，用于按 UUID 恢复固定壁纸的当前稳定地址。
- 新增临时壁纸 URL 检测与缓存校验测试，后端新增稳定对象路径编码测试。
- README 增加脱敏后的产品主图；项目简介与壁纸库文档增加设置界面截图。
- 壁纸文档补充稳定地址、签名刷新、失败恢复和接口行为说明。

### Changed 变更
- 随机壁纸仅使用后端已本地化的资源池；资源池请求失败时按 5/15/30 秒退避重试，避免依赖不可控的外部直链。
- Vite 配置改用标准 Import Attributes `with { type: "json" }`，消除新版 Node.js 构建警告。
- GitHub Actions 官方运行时依赖升级到 `actions/checkout@v6`、`actions/setup-node@v6` 与 `actions/cache@v6`，消除 Node 20 Action 运行时弃用提示。
- 统一后端、前端、锁文件、部署示例和项目文档版本号为 `0.2.1`。

### Validation 验证
- 后端：143 项 Rust 单元测试通过。
- 前端：37 个测试文件、379 项测试通过。
- `cargo fmt --check`、TypeScript 类型检查、Prettier、ESLint 与生产构建通过。

## [0.2.0] - 2026-05-29

对安全、正确性、性能、可用性与工程化做了系统性加固(三轮审计 + 五维度复查共百余项,后端 142 + 前端 376 单测全绿)。

### Security 安全
- 修复推送分组写权限越权(IDOR)与 `merge_into` 跨分组删除;补全管理员接口权限校验。
- favicon 代理与爬虫下载的 SSRF 加固:重定向不再盲从、私网/链路本地地址始终拒绝、按字节流式限额。
- 前端 XSS 加固:URL 协议白名单(`safeHttpUrl`)、iframe 默认拒绝白名单 + 收紧 sandbox、Markdown 链接清洗。
- SSO/OIDC 登录加固:校验 ID Token(JWKS 签名 + iss/aud/exp/nonce)+ PKCE,`state`/`nonce` 绑定浏览器 Cookie,始终用校验 TLS 的客户端;按 email 绑定要求 `email_verified`;`first_sso_bind` 提权增加显式 allowlist 门控。
- 改密需校验当前密码并提高强度下限;登录限流仅信任受信代理的 XFF 并增加按账号限流。
- 关闭 SQLx 语句日志防止 PII/凭据泄露;示例配置去除真实密钥。

### Added 新增
- 可观测性:`/metrics`(Prometheus)、可切换的 JSON 结构化日志、`x-request-id` 透传与回写。
- 数据可携带性:`GET /api/me/export` 导出当前用户全部数据(GDPR)。
- PWA:manifest、应用图标、离线 Service Worker 与社交分享 head 元信息。
- 轻量 i18n 基础设施(`t()` + 字典 + 语言切换)并迁移代表性界面。
- CI 门禁(后端 fmt/clippy/test/audit、前端 eslint/prettier/typecheck/test/build)与 lint/format 工具链。
- 备份/恢复脚本与运行手册、CONTRIBUTING/SECURITY/.env.example 等项目文档。

### Changed / Fixed 变更与修复
- 数据治理:过期 `system_messages` 后台分批清理、删除用户/壁纸/孤儿资源时一并清理 S3 对象、删除分组时清理偏好中的幽灵引用、过期清理走部分索引。
- 健壮性:外发 HTTP 客户端超时、`CatchPanicLayer`、Redis 连接池上限与超时、缓存击穿单飞去重、迁移完整性校验、分页钳制等。
- 一致性/可访问性:统一可访问 `<Modal>`(焦点陷阱/Esc/aria)、导航磁贴改真实 `<a href>`、`:focus-visible`、`prefers-reduced-motion`、语义化菜单与键盘导航、表单 Enter 提交、危险操作确认/撤销。
- 大量前端反馈与正确性修复(toast/撤销、AbortController、不可变更新、stale 闭包、定时器清理等)与 Widget 功能补全。
- 可维护性重构(QUAL-9):拆分超大文件——WallpaperLibrary(1885→574)、TweaksPanel(1705→305)、IconAssetLibrary(1286→443)、AddIconModal(1217→562)、后端 `admin/wallpapers.rs`(780→子模块目录),抽离子组件/纯函数/类型并补充单测,行为保持不变。

### Performance 性能
- 拆分 `useWorkspace` data/actions context 并稳定回调、`React.memo` 磁贴与排序单元格、widgetData 模块级 TTL 缓存 + 在途去重、Milkdown 独立分包、`content-visibility` 跳过离屏单元格、管理端图片懒加载等。
