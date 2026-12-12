# 功能状态与待验证项

> **对应代码**
> - `frontend/src/hooks/useNavDnd.ts` — 导航手势
> - `backend/src/handlers/layout/` — 保存与撤销
> - `backend/src/handlers/wallpaper_preview.rs` — 壁纸缓存
>
> **维护提示** — 完成功能、补测环境或确认发布范围时更新
> **最后验证** — 2026-12-12

## 一、当前代码

已实现网格让位、整夹移动与合并、跨组整理、多步撤销、快捷栏、品牌图标、精选桌面、组件选择器、启动器、内置动态壁纸和静态演示。具体边界见[文档中心](../README.md)。版本发布情况见 [GitHub Releases](https://github.com/xjfyt/NavHub/releases)。

[服务中心](../04-modules/07-services/01-overview.md)已接入桌面和管理后台，支持个人与共享入口、网络选择、HTTP(S) 和 TCP 检查、证书剩余时间、维护与历史。已扩展到 17 种应用适配器，并提供[服务器、Docker 和网络监控](../04-modules/07-services/09-monitor.md)，新增 Docker 清单、独立采集器、备份心跳、事件、依赖图、可撤销状态页、工作空间、全局检索和巡检摘要。版本号仅用于[规划阶段](../09-archive/plans/2026-12-12-navhub-workbench.md)，不代表已发布。

## 二、后续验证

| 方向 | 验证方法 |
|---|---|
| 服务接入 | 对照实际部署版本验证受限凭据和长周期可用率，逐台验证生产主机采样、备份中断恢复与实际 Webhook 接收方 |
| 触控与高刷新率 | 在 iOS Safari 与 Android 真机比较长按、边缘滚动、快速折返和掉帧 |
| 对象存储 | 在实际代理和桶策略下测首屏分位耗时，按缓存增长决定容量上限 |
| 版本维护 | 复核 typescript-eslint 支持范围，待支持 TypeScript 7 后再更新编译器 |
| 旧数据 | 在备份副本执行升级、恢复和真实登录，按用户核对个人与推送分类 |

---
- [本地验收](../08-progress/01-local-validation.md)
- [返回文档中心](../README.md)
