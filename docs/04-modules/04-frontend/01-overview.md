# 前端结构

> **对应代码**
> - `frontend/src/components/Shell.tsx` — 桌面、弹窗和管理入口
> - `frontend/src/hooks/useWorkspace.tsx` — 用户数据、偏好与操作队列
> - `frontend/src/api.ts` — 同源请求及错误处理
>
> **维护提示** — 路由、数据流、缓存或构建依赖调整时同步更新
> **最后验证** — 2026-12-12（生产构建、类型检查和浏览器）

## 一、运行入口

前端采用 React 19、TypeScript 6、Vite 8、CSS 和 dnd-kit。开发时 Vite 监听 5173，将 API、登录和文件路径转发到本机 8088。发布时 Rust 直接服务 `frontend/dist`，组件详情、管理页和编辑器等模块按需加载。

## 二、数据流

工作区由用户可见的分类、图标、组件和偏好组成。数据和操作分开订阅，连续拖动在本地更新预览，提交完成后组合服务端结果与剩余待写入项。缓存用于首屏显示，权限与最终内容以服务端响应为准。

| 需求 | 代码位置 | 说明 |
|---|---|---|
| 导航网格 | `NavView.tsx`、`useNavDnd.ts` | [拖动与批量整理](../06-grid/01-overview.md) |
| 添加站点 | `AddIconModal.tsx`、`useSiteIcons.ts` | [自动图标](../03-api/02-site-icons.md) |
| 精选分类 | `DesktopTools.tsx` | [默认导航与品牌来源](03-starter-groups.md) |
| 卡片 | `widgets/index.tsx`、`WidgetCatalogModal.tsx` | [小组件](../05-widgets/01-overview.md) |
| 背景 | `Background.tsx`、`useWallpaperShuffle.ts` | [预览与切换](04-wallpapers.md) |
| 运维入口 | `components/admin/` | [管理后台](05-admin.md) |

---
- [界面兼容](02-migration.md)
- [返回文档中心](../../README.md)
