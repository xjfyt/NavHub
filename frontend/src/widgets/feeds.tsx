import { lazy, Suspense } from "react";
import type { WidgetTypeInfo } from "./index";

const Card = lazy(() => import("./FeedCards"));
export const feedDemo: Record<string, Record<string, unknown>> = {
  stocks: { symbols: ["AAPL", "MSFT", "NVDA"] },
  nba: {},
  football: { league: "eng.1" },
  exchange: { from: "USD", to: "CNY" },
  news: { channel: "top" },
  apps: { category: "all" },
};
function widget(
  id: string,
  name: string,
  icon: string,
  description: string,
  defaultSize: WidgetTypeInfo["defaultSize"] = "medium",
): WidgetTypeInfo {
  return {
    id,
    name,
    icon,
    description,
    defaultSize,
    render: (w) => (
      <Suspense fallback={<div className="widget-tile-fallback" aria-hidden />}>
        <Card kind={id} w={w} />
      </Suspense>
    ),
    trial: true,
    renderDetail: (w) => (
      <Suspense fallback={<div className="muted">加载中…</div>}>
        <Card kind={id} w={w} detail />
      </Suspense>
    ),
  };
}

export const feedWidgets: Record<string, WidgetTypeInfo> = {
  stocks: widget(
    "stocks",
    "股票",
    "activity",
    "从沪深、港股和美股中添加自选股，查看参考价格与涨跌幅。",
  ),
  nba: widget(
    "nba",
    "NBA 赛事",
    "calendar",
    "查看篮球赛程、比分、节次和比赛状态。",
    "large",
  ),
  football: widget(
    "football",
    "足球赛事",
    "globe",
    "切换欧洲五大联赛，查看赛程和比分。",
    "large",
  ),
  exchange: widget(
    "exchange",
    "汇率",
    "wallet",
    "按参考汇率换算金额，支持交换币种和查看发布日期。",
  ),
  news: widget(
    "news",
    "新闻",
    "book",
    "阅读 IT 之家和 Hacker News 的科技头条。",
  ),
  apps: widget(
    "apps",
    "精品应用",
    "grid-3x3",
    "按分类探索常用应用与在线工具，搜索并打开官网。",
  ),
};
