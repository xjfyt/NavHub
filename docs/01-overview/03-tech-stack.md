# 技术栈

> **对应代码**
> - `backend/Cargo.toml`、`frontend/package.json`、`Dockerfile`
>
> **维护提示** — 技术栈变更时同步更新本文档。
> **最后验证** — 2026-12-12（文档结构与本地链接）

## 一、后端技术栈

| 技术 | 版本 | 用途 |
|------|------|------|
| Rust | 1.100.1 | 主要编程语言 |
| Axum | 0.8 | Web 框架 |
| SQLx | 0.9 | 数据库访问 |
| Redis | 7 | 缓存、会话存储 |
| PostgreSQL | 15 | 主数据库 |
| Argon2 | - | 密码哈希 |
| Casdoor | - | OIDC 认证 |

## 二、前端技术栈

| 技术 | 版本 | 用途 |
|------|------|------|
| React | 19 | UI 框架 |
| TypeScript | 6 | 类型安全 |
| Vite | 8 | 构建工具 |
| @dnd-kit | - | 拖拽功能 |
| CSS | - | 自定义样式与主题 |

## 三、基础设施

| 组件 | 用途 |
|------|------|
| Docker | 容器化部署 |
| Nginx | 反向代理 |
| S3/MinIO | 文件存储 |
| Cloudflare | CDN 加速 |

## 四、开发工具

| 工具 | 用途 |
|------|------|
| Cargo | Rust 包管理 |
| npm | Node.js 包管理 |
| Git | 版本控制 |
| GitHub Actions | CI/CD |

## 五、架构特点

### 1、单进程部署

Rust 后端同时：
1. 提供 REST API（`/api/*`）
2. 托管前端构建产物（`frontend/dist/` → `/` 所有非 `/api` 路由）
3. 处理 OIDC 回调（`/auth/*`）
4. 托管用户上传（`/uploads/*`）

### 2、数据流

```
Browser ──(1) /auth/login──→ Rust ──(2) 302──→ Casdoor
       ←─(5) Set-Cookie─── ←──(4) token/userinfo── ↑
       ──(3) /auth/callback?code=...─────────────── ↓
Browser ──(6) /api/*──→ Rust ──→ PG / Redis
```

### 3、会话管理

- 会话存放于 Redis，期限由配置决定
- Cookie `nh_sid` 使用 HttpOnly 和 SameSite=Lax，公开地址为 HTTPS 时启用 Secure

---
- 上一篇：[02-architecture.md](./02-architecture.md)
- 下一篇：[02-getting-started/01-build.md](../02-getting-started/01-build.md)
- [返回文档中心](../README.md)
