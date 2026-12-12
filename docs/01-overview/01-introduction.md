# 项目简介

> **对应代码**
> - `backend/Cargo.toml`、`frontend/package.json`、`README.md`
>
> **维护提示** — 版本号变更、产品定位调整时同步更新本文档。
> **最后验证** — 2026-12-12（文档结构与本地链接）

## 一、NavHub 是什么

NavHub 是一款**开源、自托管的导航与服务工作台**，适合部署在家庭实验室、内网或 VPS 上。有权限的成员登录后可从[服务中心](../04-modules/07-services/01-overview.md)切换内外网入口、共享服务状态并查看可用率。

[图文上手](../02-getting-started/04-first-workspace.md) · [打开演示](https://xjfyt.github.io/NavHub/)

![NavHub 默认导航桌面](../assets/navhub-home.png)

- 提供多种图标样式（方形、长条、大格、圆形），支持自定义颜色、字体、对齐
- 内置全面接入 Iconify 集合的图标库，支持多数据源管理、前端模糊搜索
- 支持文件夹功能（2×2 / 3×3 网格预览，拖拽排序与合并）
- 提供小组件系统（时钟、天气、搜索等，三档固定尺寸自适应）
- 内置壁纸库（Bing / Wikimedia / NASA / Unsplash / Wallhaven / Pexels / Pixabay 多来源）
- 支持分类导航（多分类侧栏，拖拽跨分类移动）
- 支持 SSO 单点登录（Casdoor / Authentik 等 OIDC 兼容）
- 支持多用户多租户数据隔离，超级管理员后台
- 支持 S3 存储（图片上传及系统托管基于 S3 兼容的对象存储）

## 二、版本与分支

| 项目 | 值 |
|------|-----|
| 版本与验证 | [发布记录](https://github.com/xjfyt/NavHub/releases) · [本地验收](../08-progress/01-local-validation.md) |
| 活跃分支 | `main` |
| 技术栈 | Rust + React |

## 三、核心能力一览

| 能力 | 说明 |
|------|------|
| **图标管理** | 多种样式、Iconify 集合、拖拽排序 |
| **分类系统** | 多分类侧栏、跨分类移动、推送分类 |
| **小组件** | 时钟、天气、搜索等，自适应尺寸 |
| **壁纸库** | 多来源、随机轮换、响应式网格适配 |
| **用户系统** | 多租户、角色权限、SSO 单点登录 |
| **存储系统** | S3 兼容对象存储、CDN 加速 |
| **服务中心** | 内外网入口、可用率、服务依赖与受限共享 |
| **管理员监控** | 服务器资源、Docker、网络、证书、备份和告警 |
| **部署方式** | Docker 容器化、一键部署 |

## 四、技术架构

- **后端**：Rust (Axum + SQLx + Redis)
- **前端**：React 19 + TypeScript + Vite + @dnd-kit
- **数据库**：PostgreSQL 15
- **缓存**：Redis 7
- **认证**：Casdoor OIDC（所有人）+ 账号密码（仅超级管理员）
- **存储**：PostgreSQL（主数据）+ Redis（session、state、缓存）+ S3（文件存储）

---
- 下一篇：[02-architecture.md](./02-architecture.md)
- [返回文档中心](../README.md)
