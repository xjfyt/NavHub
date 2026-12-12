# 行情、赛事、汇率、新闻与应用

> **对应代码**
> - `backend/src/handlers/widgets/feeds.rs` — 数据源、解析和缓存
> - `frontend/src/widgets/feeds.tsx` — 组件注册与演示配置
> - `frontend/src/widgets/FeedCards.tsx`、`feedModels.ts`、`feeds.css` — 展示、换算与交互
>
> **维护提示** — 更换上游、调整候选股或刷新策略时同步更新测试和本页。
> **最后验证** — 2026-12-12

## 一、添加与操作

在可编辑分类中添加小组件，点卡片标题进入详情。磁贴和详情使用同一份配置。只读分类中的临时操作不写回服务器。组件库预览和静态演示使用标有「示例」的样本，不会请求行情或赛事服务。正式版访客需要登录才能获取外部数据。

| 组件 | 操作 | 保存字段 |
|---|---|---|
| 股票 | 在详情搜索代码或名称，从 20 只沪深、港股、美股候选中选择 1 至 8 只。桌面按选择顺序显示前几只，详情列出全部。红涨绿跌，报价时间按当地市场显示 | `stocks.symbols` |
| NBA 赛事 | 桌面左右翻场次。详情列出当天数据源提供的比赛，开赛时间按浏览器时区显示 | `nba` 无需配置 |
| 足球赛事 | 在详情切换英超、西甲、德甲、意甲、法甲。未开赛显示 VS，空赛程单独标明 | `football.league` |
| 汇率 | 输入金额，选择两种币种，点交换图标反向换算。依据同一天的美元基准价计算交叉汇率 | `exchange.from`、`exchange.to`，金额仅在当前视图内使用 |
| 新闻 | 在详情选择 IT 之家或 Hacker News。点击标题打开原文或讨论页 | `news.channel` |
| 精品应用 | 桌面可换一组，详情可按分类、名称或域名查找。复用内置站点清单和本地品牌图标，点图标再打开官网 | `apps.category` |

各字段位于对应组件的 `config` 对象内。旧数据无需迁移。报价与比分可能延迟，汇率标注的是参考价发布日期。第三方站点的可用性和数据更新频率由上游决定。

## 二、请求和缓存

### 1、数据来源

已登录用户通过 `GET /api/widgets/feeds/{source}` 获取公开数据。服务端只接受表中固定名称，不向外部传递用户身份、币种或自选股列表。

| source | 来源 | 正常刷新周期 |
|---|---|---|
| `stocks` | [腾讯行情](https://qt.gtimg.cn/q=usAAPL) | 60 秒 |
| `nba` | [ESPN 篮球](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) | 60 秒 |
| `eng.1`、`esp.1`、`ger.1`、`ita.1`、`fra.1` | [ESPN 足球](https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard) | 60 秒 |
| `exchange` | [Frankfurter](https://frankfurter.dev/) | 1 小时 |
| `top`、`hn` | [IT 之家 RSS](https://www.ithome.com/rss/)、[Hacker News 搜索](https://hn.algolia.com/api) | 5 分钟 |

服务器只连接固定 HTTPS 地址，不跟随重定向。连接超时 3 秒，请求超时 6 秒，响应上限 2 MiB。客户端合并相同请求，每个后端进程也按来源合并并发获取。独立副本的缓存互不共享。

### 2、数据不可用时

响应包含来源 `source`、最近成功获取时间 `fetchedAt`（Unix 秒）、缓存标识 `stale` 与内容 `data`。上游异常时服务端等待 30 秒再尝试，最多回退到 4 小时内的成功数据。卡片标明「缓存」，详情显示获取时间。没有有效快照时返回 `data: null`。新闻会尝试另一来源并标明实际来源，保留原有偏好。仍无数据时卡片提供重试。手动刷新可绕过前端缓存，仍遵守服务端刷新周期。

持续失败时先检查服务器对相应域名的 HTTPS 出站连通性，再核对上游格式和超时。升级时让前后端版本一致，旧服务端没有此接口。

## 三、验证

在仓库根目录运行以下离线测试。

```sh
(cd backend && cargo test --locked handlers::widgets::feeds)
(cd frontend && npm test -- src/widgets/feedModels.test.tsx)
```

实测 10 个固定来源均能解析出数据，其中 IT 之家、Hacker News 和意甲首次并发获取失败，单独重试成功。该结果只代表验证时的网络环境。

---
- [返回文档中心](../../README.md)
