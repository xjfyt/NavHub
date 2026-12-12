# WeTab 交互对照

> **对应代码**
> - `frontend/src/hooks/useNavDnd.ts` — 手势与拖动状态
> - `frontend/src/components/WidgetCatalogModal.tsx` — 小组件库
> - `frontend/src/hooks/useSiteIcons.ts` — 图标候选
>
> **维护提示** — 调整对标范围、交互时序或测量口径时更新
> **最后验证** — 2026-12-12（网页版访客体验与本地桌面）

## 一、参考范围

[WeTab 网页版](https://web.wetab.link/)用于观察图标占位、导航密度及小组件入口。[扩展介绍](https://hello.wetablink.com/zh/)用于核对功能范围。拖动中的连续反馈也参考 [Apple 拖放设计指南](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop)和 [Android Launcher3 的 Workspace](https://android.googlesource.com/platform/packages/apps/Launcher3/%2B/67636269dd/src/com/android/launcher3/Workspace.java)。未取得 WeTab 内部算法和私有接口。

## 二、落地与差异

| 场景 | NavHub 采用的行为 | 核对入口 |
|---|---|---|
| 连续拖动 | 视觉图标与落点分离，邻居让位，折返从动画当前位置接续 | [网格与手势](../../04-modules/06-grid/01-overview.md) |
| 文件夹 | 区分穿过、中心停留、展开与移出，批量合并平铺子项 | [整理记录](../../04-modules/06-grid/01-overview.md) |
| 智能图标 | 本地品牌优先，远端候选由服务端验证和缓存 | [图标策略](../../04-modules/03-api/02-site-icons.md) |
| 组件 | 按用途筛选，尺寸可预览，常用操作可在卡片内完成 | [小组件](../../04-modules/05-widgets/01-overview.md) |

本次核对了网页端「添加小组件 → 全部」中的 54 个名称。[目录测试](../../../frontend/src/widgets/catalog.test.ts)检查这 54 项能否分别搜到独立条目。原有便签、年进度等保留旧标识，同时支持笔记、今年余额等别名。

覆盖的是目录入口，服务内容与第三方订阅不同。AI 卡片提供提示词编辑和外部服务入口，模板可生成单页封面，小游戏采用星光记忆，行情从内置候选中选择。具体范围见[本地工具与外部服务](../../04-modules/05-widgets/04-tools.md)、[生活组件](../../04-modules/05-widgets/02-life.md)和[数据组件](../../04-modules/05-widgets/03-feeds.md)。

时间参数由 NavHub 自己定义。浏览器插件专有能力、触屏长按舒适度和高刷新率表现仍需单独评估。基线与采样方式见[历史记录](../../09-archive/plans/2026-12-12-navhub-wetab-plan.md)。

---
- [返回文档中心](../../README.md)
