# 本地构建与验收

> **对应代码**
> - `scripts/test-upgrade.sh` — 拆分新装和升级路径
> - `scripts/drag-benchmark.mjs` — 浏览器移动采样
> - `backend/src/handlers/layout/tests.rs` — 权限、并发和历史记录
> - `backend/src/handlers/starter/tests.rs` — 新装和旧库保护
>
> **维护提示** — 发布前重跑检查，区分合成数据、真实服务和真机结果
> **最后验证** — 2026-12-12（Apple Silicon、Docker、浏览器）

## 一、验证范围

候选版本来自 v0.2.5 之上的本地工作区。测试使用独立 PostgreSQL、Redis、模拟 OIDC 和兼容 S3 的 Moto。使用三张线上公开图片、公开服务检查接口以及经授权的主机和 Docker 只读采样，未复制生产用户、令牌、私有书签或数据库。生产部署与正式 SSO 配置保持原样。

| 项目 | 结果 |
|---|---|
| 前端 | 79 个文件，596 项通过，包含启动器、偏好、无障碍、静态演示和动态壁纸 |
| Rust | 227 项通过，包含 PostgreSQL 集成及联网测试 |
| 构建 | TypeScript、Prettier、rustfmt、严格 Clippy、Vite 生产构建和 ARM64 镜像构建通过 |
| 静态检查 | ESLint 10 零错误、零警告，npm ci 无弃用警告。npm audit 和 cargo audit --deny warnings 通过 |
| 新装 | 5 类各 8 项，共 40 个 SVG，AI 首页有搜索框。品牌图形合计 61,149 字节 |
| 升级 | PostgreSQL 15 配 Redis 7、PostgreSQL 17 配 Redis 8 均通过。官方 v0.2.5 镜像运行到迁移 032，候选镜像自动迁移到 047。分类、图标、子项、组件和偏好共 54 行旧列导出一致 |
| 存储 | Compose 环境中从 PostgreSQL 15 转储，自定义格式恢复到独立库，读取校验值通过 |
| 服务 | 本机三个实例的 `/api/healthz` 和 `/api/readyz` 均通过。管理员首次改密前受限，改密重新登录后总览、用户、壁纸和审计可用 |

### 1、工作台专项

- [项目图标](../04-modules/07-services/12-brands.md)新增 47 份本地文件和两项复用标识。Edge 测试解码全部新增文件，核对浅色和深色主题的集成、服务概览与容器列表。
- [证书与告警](../04-modules/07-services/15-alerts.md)使用隔离数据库验证服务连续失败、证书阈值升级、通知去重、非所有者拒绝与恢复。磁盘使用模拟 SMART 数据，覆盖过期、部分恢复、缺测与敏感字段拦截。未对真实硬盘执行检测。
- 在升级到迁移 047 的本地 Docker 实例上，使用临时主机和备份设备提交受控故障。Edge 确认磁盘告警后事件仍为进行中，后续健康上报结束两项事件。备份趋势返回两次回执、一次成功。验证后删除临时设备。另刷新已配置的 8 个 HTTPS 入口，均从旧版的剩余天数补齐精确到期时间，8 项项目图标均可见。

- [四节点网络](../04-modules/07-services/11-orbstack.md)在 Ubuntu、Debian、Rocky Linux 和 Alpine 各采样三次，临时服务停机时 3 条 TCP 失败、9 条 ICMP 仍通，恢复后全部成功。将 12 份样本按顺序提交给本机后端，逐台核对两个计费区间。另在 Debian 验证多网卡调整顺序后标识稳定，切换为单网卡后标识改变。Edge 实测修改坐标、保存套餐、拖动布局及刷新恢复。截图只用合成数据。
- 独立 [Compose 采集器](../../docker-compose.agent.yaml)以默认 UID、只读文件系统、无附加能力运行，间隔 15 秒上报三轮，真实 TCP 检查成功。用健康、异常且重启计数增加、恢复三份受控快照，验证两类事件的触发和结束。另以真实 Docker 容器验证 Compose 标签、重启计数、镜像变更和资源用量。
- 本地 PostgreSQL 17、Redis 8、RustFS 1.0.7 与对应的指标端点验证有效指标、就绪及错误凭据等情况。无效的数据库凭据不能只凭指标接口 HTTP 200 判为健康。

- [监控面板](../04-modules/07-services/09-monitor.md)在本机执行迁移 042。SSH 只读采集三台 Linux 主机，五轮共 15 次本机上报均返回 204。另在心跳逾期后补采一轮，三台设备均从逾期恢复正常。核对 19 个运行容器、网络曲线、键盘选点、主机筛选、容器排序、搜索与后台入口。未安装远端采集器，停止测试后心跳会逾期。
- [集成](../04-modules/07-services/03-connectors.md)使用真实域名和 TLS 测试 NavHub、两套 OpenList、Headscale、Headplane、Outline、Casdoor 和 MinIO。测试容器为已确认的虚拟主机指定解析，8 项首次返回 HTTP 200，其中 4 项为慢响应。未修改生产部署。真实入口和 SSH 地址仅保留在本机实验环境。
- [启动器](../04-modules/04-frontend/06-launchpad.md)在 Edge 验证快速换位、停留合并、右键改名、解散、菜单关闭和透明区域点击不弹出网站。通知验证撤销、错误和长文本。文档截图使用合成数据。


| 范围 | 实测结果 |
|---|---|
| 设备与脚本 | Rust Agent 12 项、Docker 与 SMART 快照生成各 5 项、多主机清点与采样等 Python 用例 17 项、备份心跳退出码组合 4 项通过。真实 Apple Silicon 采样、设备令牌轮换、备份失败及恢复使用本机 API 和隔离库。用实际 pg_dump 流和 pg_restore 读取校验后由 Agent 上报，后台状态正确 |
| 数据库 | 迁移 041 完成后新建空库恢复 PostgreSQL 自定义格式转储。核对 31 张业务表、4 项服务、2 个空间、4 条空间成员服务关联和 1 条依赖，服务与排序内容摘要一致。该副本无对外发布和常驻设备 |
| 授权 | 服务、设备、门户等七项隔离数据库测试全部通过。新增表在旧版升级后为空。验证只读成员、撤回共享、陈旧版本、模板恢复失败回滚、循环依赖、撤销设备、状态页最小公开字段 |
| 桌面 | Edge 测试搜索、空间切换、模板导出和私有恢复、删除空间、服务组件实际添加与展开、依赖增删、管理员发布和撤回、匿名访问撤回后 404、导入标签清单及重复识别。最终回归未记录控制台警告或错误 |
| 交付 | 本地构建 ARM64 Docker 镜像和普通、静态演示前端。CI 文件补充了 PostgreSQL 生命周期、采集器、发现脚本与心跳验证。此次未触发远程 CI、正式发布或重新部署 Pages |

应用适配器使用本地模拟和固定响应测试，新接入的公开接口另有下述实测。Docker 导入使用显式标签的临时容器。Webhook 使用模拟投递，没有对外发送。未接入真实第三方账号、厂商 NAS 专有接口或生产数据。Glances 展示其可读的文件系统。采集器未在 Linux 或 Windows 真机、连续多日环境验收。巡检摘要为浏览器本地规则。Rust 审计基于本机 RustSec 缓存（1641 条公告），正式发布时需重新同步。

### 2、服务中心与容器专项

- 在独立 Compose 项目使用本机候选镜像、PostgreSQL 15、Redis 7 和只读发现覆盖文件，宿主端口绑定回环。三项健康检查通过，首页和就绪接口均返回 HTTP 200。实测停机等待配置为 35 秒，清单可读并以只读方式挂载，Web 容器没有 Docker Socket。测试后回收此临时项目和临时卷。
- Edge 在 1440 × 850、1280 × 720、920 × 740 核对服务中心。检查启动器在头像上方、放大还原、桌面链接填入、服务键盘切换、响应曲线指针和键盘读数、备份心跳类型预选、五个页面和后台复用。另用浏览器测试数据检查深色主题、减少动效和空目录。最终浏览器回归与新容器启动日志未见警告和错误。
- 集成运行中使用本机 NavHub 与模拟的 Uptime Kuma、Jellyfin。检查容器重启时先绑定所需网络再启动进程，避免在启动后切换网络造成短暂 DNS 解析失败。测试未改变生产或在线演示。

## 二、交互与性能

- [服务中心](../04-modules/07-services/01-overview.md)使用独立 Docker 网络、两组本机 OIDC 会话和真实 PostgreSQL。Edge 验证网站图标导入、网络切换、重检、维护与恢复、共享与撤回、删除后原图标保留、管理后台入口。普通账号无法读取私有条目或未共享的内网入口，无法修改共享项、查看历史或请求检查。访客请求被拒绝。
- 实际检查本机 NavHub 的 HTTP 存活、就绪与 TCP 端口。容器模拟 502 与约 2.2 秒慢响应，Kuma、Jellyfin 使用本机模拟上游，其他适配器使用解析测试数据。临时 HTTPS 证书验证完整剩余天数和不受信任证书拒绝。没有连接真实第三方账户，也没有等待满 30 天，跨时段统计使用独立库的定时样本。

- [GitHub Pages 演示](https://xjfyt.github.io/NavHub/) 在 Edge 的 1440 × 850 视口通过检查。五个分类的图标均可解码，启动器分为 35 项和 5 项两页。检查了搜索、将首项拖至第三位、翻页、切换快捷栏和动态壁纸、刷新重置以及减少动态效果。没有向 API 或认证路径发送请求。
- [组件库](../04-modules/05-widgets/01-overview.md)的 62 张预览逐一滚动加载，45 个试用详情逐一打开和关闭。用独立工作区验证去重、SHA-256、SVG 下载、一寸证件照尺寸、按大号添加、新闻主源为空时改用备用来源。试用没有写入测试服务。Docker 实例另测思维导图的添加、刷新、重新打开和删除。
- 统计、用户、消息、推送、壁纸、图标、SSO、审计与系统设置均在本地管理员账号下打开。使用模拟数据验证修改角色、推送、危险选项确认时取消操作不会发出写请求，另测来源筛选、媒体加载失败和图标分页。组件、管理页及演示页在所测路径中控制台均无警告和错误。
- 本机 Docker 通过模拟 OIDC 管理员测试，逐一进入 9 个后台页面，切换壁纸，实际拖动首页图标并在刷新后校验顺序，再调用撤销并刷新还原。本机测试账号提权只发生在隔离数据库，未加入应用权限逻辑。
- 安装包使用 ESLint 10.17.0 和 eslint-plugin-jsx-a11y-x。日期类型改用 time 0.3.55，保留旧时间戳反序列化与撤销指纹的时间精度。

- 本轮用 Edge 无头模式和生产构建，视口 1440 × 850，30、150、500 图标各拖动 4 次，12 次均收到排序请求。分别记录 113、113、115 个帧间隔，三个规模的 P95 均为 17 毫秒。拖动期间没有逐图标读取位置或扫描整个文档查找磁贴。测试使用合成数据，不包含网络和数据库时延，也不能代表 120 Hz 显示器的实际表现。
- 第一轮使用相同视口，30、150、500 个图标各 20 次移动，全部到达预期位置。500 个图标时记录的最长帧间隔从 467 ms 降到 18 ms。详见[原始测量口径](../09-archive/plans/2026-12-12-navhub-wetab-plan.md)。采样不含服务器保存时间，未将该数值推断为真机帧率。
- Edge 首轮检查同组拖动和刷新。内置浏览器最终检查 1280 × 720 与 390 × 844。首页在窄屏排列为两排四列，八枚图片都能解码，DeepSeek、Perplexity 标签显示完整。拖动教学和访客横幅已移除。
- 在个人分类完成卡片添加、2.5 米换算 250 厘米、快捷栏固定、图标批量合并和整理记录撤销。接口验证混合移动、冲突拒绝、连续 12 次排序和最近 10 次逆序撤销。
- 百度、GitHub、Rust 官网和 MDN 在本机 Docker 分别获得 1、3、4 和 3 个候选。浏览器输入无协议的 Rust 官网域名，四张图片均已解码，保存并刷新后图标仍能加载。外站结果会随站点和网络变化。
- 7,594,562 字节的壁纸生成 51,460 字节的首屏 JPEG 和 923,714 字节的 1920 × 1182 屏幕版。后者单次本机请求首次约 305 ms、命中约 4 ms。以上是局域回环接口观测，包含首张转换开销，无法代表生产首屏时间。

## 三、复测命令

在仓库根目录执行。数据库测试使用独立本机库，布局测试库名须为 `layout_tests`，精选分类测试库名须以 `navhub_starter_` 开头。服务测试使用独立库 `navhub_services_test`。运行全部忽略项还会向公开站点发起图标请求。

```sh
python3 -B scripts/test_discover_docker.py
./scripts/test-backup-heartbeat.sh
(cd agent && cargo fmt --all --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked && cargo audit --deny warnings)
(cd frontend && npm ci && npm run format:check && npm run lint && npm run lint:eslint && npm test && npm run build && npm run build:demo && npm audit)
(cd frontend && node scripts/widgets.mjs && node scripts/admin-tabs.mjs && npm run test:desktop && npm run test:drag)
(cd backend && cargo audit --deny warnings)
(cd backend && cargo fmt --all --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked)
# 在环境中指定 NAVHUB_LAYOUT_TEST_URL、NAVHUB_STARTER_TEST_URL 和 NAVHUB_SERVICES_TEST_URL 后
(cd backend && cargo test --locked -- --include-ignored)
docker build -t navhub:local-wetab .
./scripts/test-upgrade.sh
NAVHUB_TEST_PG=postgres:17-alpine NAVHUB_TEST_REDIS=redis:8-alpine ./scripts/test-upgrade.sh
python3 scripts/check-docs.py
git diff --check
```

浏览器脚本默认使用本机 Edge。可设置 `BROWSER_CHANNEL=chrome`。详见[演示页构建与验证](../07-deployment/05-pages.md)。

## 四、尚存边界

- 工具链采用 Rust 1.100.1、Node 26.15.0、React 19.3.1、Vite 8.4.2。当前 `typescript-eslint` 要求 TypeScript 低于 6.1，保留 TypeScript 6.0.3。
- 第三方服务不计入本机零告警范围。27 个外部工具地址的直接 HTTP 检查中，DeepSeek、Gamma、稿定设计和 remove.bg 返回限流或拒绝访问，未验证外部登录、生成或付费流程。新闻上游曾暂时不可用，备用来源展示使用合成数据复核。
- 尚未使用生产数据库副本、真实手机和 120 Hz 屏幕验证。无海报视频首次播放、受限跨域视频、仅有外链的未缓存壁纸仍取决于源站可用性。

---
- [升级与回退](../07-deployment/04-upgrade.md)
- [返回文档中心](../README.md)
