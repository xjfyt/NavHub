import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { WidgetView } from "../types";
import { ClockWidget } from "./ClockWidget";
import { CalendarWidget } from "./CalendarWidget";
import { TodoWidget, TodoDetail } from "./TodoWidget";
import { WeatherWidget } from "./WeatherWidget";
import { ConverterWidget } from "./ConverterWidget";
import { PREVIEW_WIDGET_ID } from "./types";

vi.mock("../hooks/useWorkspace", () => ({
  useWorkspace: () => ({ isGuest: false, updateWidgetLocal: vi.fn() }),
}));

const legacy: WidgetView = {
  id: "old",
  groupId: "g1",
  widget: "clock",
  wSpan: 6,
  wRow: null,
  sortOrder: 1,
  gridX: null,
  gridY: null,
  readOnly: false,
  config: {},
};

afterEach(() => {
  vi.useRealTimers();
});

it("旧时钟在目标时区显示本地年月日并兼容无效时区", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-12-31T17:05:07Z"));
  const markup = renderToStaticMarkup(
    <ClockWidget
      w={{ ...legacy, config: { hour12: true, timeZone: "Asia/Shanghai" } }}
    />,
  );
  expect(markup).toContain("北京 · 上午");
  expect(markup).toContain("1:05");
  expect(markup).toContain("1月1日");
  expect(
    renderToStaticMarkup(
      <ClockWidget w={{ ...legacy, config: { timeZone: "legacy-zone" } }} />,
    ),
  ).toContain("本地");
});

it("日历恢复已保存年月，允许回到今天", () => {
  const markup = renderToStaticMarkup(
    <CalendarWidget
      w={{
        ...legacy,
        widget: "calendar",
        config: { viewYear: 2024, viewMonth: 1 },
      }}
    />,
  );
  expect(markup).toContain("2024 年 2 月");
  expect(markup).toContain('aria-label="回到今天"');
  expect(markup).toContain("情人节");
});

it("旧待办可以在磁贴和展开视图读取，保留勾选和纯文本", () => {
  const w = {
    ...legacy,
    widget: "todo",
    config: { items: [{ id: "a", t: "审阅 <Draft>", done: true }] },
  };
  for (const node of [
    <TodoWidget key="tile" w={w} />,
    <TodoDetail key="detail" w={w} />,
  ]) {
    const markup = renderToStaticMarkup(node);
    expect(markup).toContain('aria-checked="true"');
    expect(markup).toContain("审阅 &lt;Draft&gt;");
  }
});

it("天气库示例与未加载的实际天气清晰分离", () => {
  const w = { ...legacy, widget: "weather" };
  const preview = renderToStaticMarkup(
    <WeatherWidget w={{ ...w, id: PREVIEW_WIDGET_ID, readOnly: true }} />,
  );
  expect(preview).toContain("24°");
  expect(preview).toContain("切换温度单位");
  expect(renderToStaticMarkup(<WeatherWidget w={w} />)).not.toContain("24°");
});

it("单位换算默认显示 1 米对应 100 厘米", () => {
  const markup = renderToStaticMarkup(<ConverterWidget />);
  expect(markup).toContain('value="100"');
  expect(markup).toContain('aria-label="交换单位"');
});
