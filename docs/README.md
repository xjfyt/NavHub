# NavHub 文档中心

> **对应代码**
> - `backend/src/routes.rs` — API 与鉴权边界
> - `frontend/src/components/Shell.tsx` — 桌面和管理入口
>
> **维护提示** — 变更主要模块、上手步骤或归档位置时同步更新
> **最后验证** — 2026-12-12

## 一、按任务阅读

v0.3.1 · [用 Codex 管理 NavHub](02-getting-started/05-api-keys.md) · [一键部署](07-deployment/06-install.md) · [桌面和移动客户端](07-deployment/07-clients.md) · [桌面场景](04-modules/04-frontend/07-scenes.md) · [浏览器扩展](04-modules/04-frontend/08-extension.md) · [运维大屏](04-modules/07-services/16-operations.md) · [自动化](04-modules/07-services/17-integrations.md) · [资产与搜索](04-modules/07-services/18-resources.md) · [验收](08-progress/02-v031.md)


| 任务 | 入口 |
|---|---|
| 第一次使用 | **[图文教程 · 从桌面到第一台受监控的主机](02-getting-started/04-first-workspace.md)** · [服务中心访问名单](02-getting-started/04-first-workspace.md#三限制服务中心访问) |
| 自动配置 | [个人 API Key、技能安装与示例](02-getting-started/05-api-keys.md) · [技能源码](../skills/navhub/SKILL.md) |
| 试用 | [在线演示](https://xjfyt.github.io/NavHub/) · [构建与发布演示](07-deployment/05-pages.md) · [启动器和 Dock](04-modules/04-frontend/06-launchpad.md) |
| 初次了解 | [项目介绍](01-overview/01-introduction.md) · [系统架构](01-overview/02-architecture.md) · [技术栈](01-overview/03-tech-stack.md) |
| 本地开发 | [构建](02-getting-started/01-build.md) · [运行](02-getting-started/02-run-and-deploy.md) · [数据目录](02-getting-started/03-data-directory.md) |
| 新安装 | [Docker](07-deployment/01-docker.md) · [配置](03-config/01-config-file.md) · [精选分类与图标来源](04-modules/04-frontend/03-starter-groups.md) |
| 从旧版升级 | [升级与回退](07-deployment/04-upgrade.md) · [备份与恢复](07-deployment/02-backup-restore.md) · [验收记录](08-progress/01-local-validation.md) |
| 调整桌面 | [移动、合并和撤销](04-modules/06-grid/01-overview.md) · [站点图标](04-modules/03-api/02-site-icons.md) · [小组件](04-modules/05-widgets/01-overview.md) |
| 服务中心 | [管理与共享](04-modules/07-services/01-overview.md) · [健康检查和只读集成](04-modules/07-services/02-targets.md) · [分阶段计划](09-archive/plans/2026-12-12-navhub-services.md) |
| 运维与告警 | [项目图标](04-modules/07-services/12-brands.md) · [磁盘健康](04-modules/07-services/13-disks.md) · [趋势与备份](04-modules/07-services/14-trends.md) · [证书与告警](04-modules/07-services/15-alerts.md) |
| 主机监控 | [监控面板](04-modules/07-services/09-monitor.md) · [Linux 与 Docker 采集](04-modules/07-services/08-collector.md) · [多主机清点](04-modules/07-services/07-inventory.md) · [Docker 事件](04-modules/07-services/10-docker-events.md) · [OrbStack 验收](04-modules/07-services/11-orbstack.md) |
| Homelab | [空间与巡检](04-modules/07-services/06-spaces.md) · [集成与发现](04-modules/07-services/03-connectors.md) · [设备与事件](04-modules/07-services/04-fleet.md) · [拓扑与发布](04-modules/07-services/05-portal.md) · [工作台计划](09-archive/plans/2026-12-12-navhub-workbench.md) |
| 运维排查 | [壁纸首屏](04-modules/04-frontend/04-wallpapers.md) · [后台管理](04-modules/04-frontend/05-admin.md) · [CDN](07-deployment/03-cdn-cloudflare.md) · [排障](05-maintenance/03-troubleshooting.md) |

[生活与时钟](04-modules/05-widgets/02-life.md) · [行情、赛事与新闻](04-modules/05-widgets/03-feeds.md) · [本机工具与在线服务](04-modules/05-widgets/04-tools.md) · [计算器](04-modules/05-widgets/05-calculator.md)

## 二、开发参考

- [身份认证](04-modules/01-auth/01-overview.md) · [权限](04-modules/01-auth/02-permissions.md) · [接口](04-modules/03-api/01-overview.md)
- [数据访问](04-modules/02-database/01-overview.md) · [表结构](04-modules/02-database/02-schema.md)
- [前端结构](04-modules/04-frontend/01-overview.md) · [界面兼容](04-modules/04-frontend/02-migration.md) · [设计变量](03-config/02-design-tokens.md) · [国际化](03-config/03-i18n.md)
- [编码规范](05-maintenance/01-coding-standards.md) · [新增模块](05-maintenance/02-add-new-module.md) · [文档规则](00-doc-rules.md)
- [功能状态](05-maintenance/04-roadmap.md) · [WeTab 对照记录](07-inspired/projects/wetab.md) · [历史归档](09-archive/00-overview.md)

---
- [返回项目首页](../README.md)
