import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { WidgetView } from "../types";
import FeedCards from "./FeedCards";
import { feedDemo, feedWidgets } from "./feeds";
import {
  convert,
  watchlist,
  matchStatus,
  displayTime,
  type Match,
} from "./feedModels";
import { PREVIEW_WIDGET_ID } from "./types";

vi.mock("../hooks/useWorkspace", () => ({
  useWorkspace: () => ({ isGuest: false, updateWidgetLocal: vi.fn() }),
}));
const rates = { USD: 1, CNY: 7, JPY: 140 };
it("汇率使用同一美元基准，跨币种和反向换算可逆", () => {
  expect(convert("3", "CNY", "JPY", rates)).toBe(60);
  expect(convert("60", "JPY", "CNY", rates)).toBe(3);
  expect(convert("0", "USD", "CNY", rates)).toBe(0);
  expect(convert("2", "CNY", "CNY", rates)).toBe(2);
});
it("缺失汇率或无效输入不填造数值", () => {
  for (const input of ["-1", "NaN", "Infinity", "", " ", "1e400"]) {
    expect(convert(input, "USD", "JPY", rates)).toBeNull();
  }
  expect(convert("1", "EUR", "CNY", rates)).toBeNull();
});
it("自选股限定有效代码且保留顺序", () => {
  expect(watchlist(["MSFT", "foo", "__proto__", "AAPL", "MSFT", 42])).toEqual([
    "MSFT",
    "AAPL",
  ]);
  expect(watchlist(null)).toEqual(feedDemo.stocks.symbols);
  expect(
    watchlist([
      "MSFT",
      "NVDA",
      "TSLA",
      "AAPL",
      "META",
      "BABA",
      "GOOGL",
      "AMD",
      "sh600519",
    ]),
  ).toHaveLength(8);
});
it("比赛状态区分未开始、加时、中场、延期和完赛", () => {
  const game = { state: "in", period: 5, clock: "01:20" } as Match;
  expect(matchStatus(game, true)).toBe("加时 1 · 01:20");
  expect(matchStatus({ ...game, phase: "STATUS_HALFTIME" }, false)).toBe(
    "中场",
  );
  expect(matchStatus({ ...game, phase: "STATUS_POSTPONED" }, false)).toBe(
    "延期",
  );
  expect(matchStatus({ ...game, state: "pre" }, false)).toBe("未开始");
  expect(matchStatus({ ...game, state: "post" }, true)).toBe("已结束");
  expect(displayTime("bad")).toBe("");
});

const base: WidgetView = {
  id: PREVIEW_WIDGET_ID,
  groupId: "a",
  widget: "",
  wSpan: 6,
  wRow: 6,
  config: {},
  sortOrder: 0,
  gridX: null,
  gridY: null,
  readOnly: true,
};
it.each(Object.keys(feedWidgets))(
  "%s 支持独立预览和详情，外部数据有示例标识",
  (kind) => {
    const w = { ...base, widget: kind, config: feedDemo[kind] };
    for (const detail of [false, true]) {
      const html = renderToStaticMarkup(
        <FeedCards kind={kind} w={w} detail={detail} />,
      );
      expect(html).toContain(`data-feed="${kind}"`);
      expect(html).not.toContain("正在获取数据");
      if (kind === "apps") expect(html).toContain("brands/");
      else expect(html).toContain("示例");
    }
  },
);
it("服务器模式下真实卡片在请求前不会显示样本报价", () => {
  if (import.meta.env.MODE === "demo") return;
  const html = renderToStaticMarkup(
    <FeedCards kind="stocks" w={{ ...base, id: "saved", widget: "stocks" }} />,
  );
  expect(html).not.toContain("218.47");
  expect(html).toContain("正在获取数据");
});
