# 运行与部署

> **对应代码**
> - `dev.sh` — 开发服务
> - `frontend/vite.config.ts` — 代理和打包
> - `Dockerfile` — 一体化镜像
>
> **维护提示** — 本地端口、依赖或部署方式调整时更新
> **最后验证** — 2026-12-12（构建与容器运行）

## 一、开发模式

按[开发指南](01-build.md)准备依赖与配置，仓库根目录运行 `./dev.sh`。前端访问 [5173](http://localhost:5173)，后端使用 [8088](http://127.0.0.1:8088/api/healthz)。登录和上传通过同源路径转发。开发使用独立数据库、Redis、SSO 回调和对象存储。

需要分开运行时，在两个终端分别从仓库根目录执行。

```sh
(cd backend && NAVHUB_DEV=1 cargo run --locked)
(cd frontend && npm run dev)
```

## 二、生产模式

- [首次部署](../../README.md)说明如何配置和构建整个服务。
- [一体化镜像](../07-deployment/01-docker.md)说明 Compose 和外部数据库接入。
- [旧版升级](../07-deployment/04-upgrade.md)说明迁移、停写、验证与回退。
- [数据位置](03-data-directory.md)说明哪些文件和服务需要持久化。

---
- [返回文档中心](../README.md)
