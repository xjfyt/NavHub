import "./cards.css";
import { lifeWidgets, lifeDemo } from "./life";
import { feedWidgets, feedDemo } from "./feeds";
import { toolWidgets } from "./tools";
import { lazy, Suspense } from "react";
import type { WidgetView } from "../types";
import { SearchWidget } from "./SearchWidget";

// Search lives on every page (floating bar) so it must NOT be lazy.
// Everything else only renders when the user has actually placed it on a
// dashboard, so we lazy-import per-component.

const ConverterWidget = lazy(() =>
  import("./ConverterWidget").then((m) => ({ default: m.ConverterWidget })),
);
const ClockWidget = lazy(() =>
  import("./ClockWidget").then((m) => ({ default: m.ClockWidget })),
);
const ClockDetail = lazy(() =>
  import("./ClockWidget").then((m) => ({ default: m.ClockDetail })),
);
const WeatherWidget = lazy(() =>
  import("./WeatherWidget").then((m) => ({ default: m.WeatherWidget })),
);
const WeatherDetail = lazy(() =>
  import("./WeatherWidget").then((m) => ({ default: m.WeatherDetail })),
);
const CountdownWidget = lazy(() =>
  import("./CountdownWidget").then((m) => ({ default: m.CountdownWidget })),
);
const CountdownDetail = lazy(() =>
  import("./CountdownWidget").then((m) => ({ default: m.CountdownDetail })),
);
const TodoWidget = lazy(() =>
  import("./TodoWidget").then((m) => ({ default: m.TodoWidget })),
);
const TodoDetail = lazy(() =>
  import("./TodoWidget").then((m) => ({ default: m.TodoDetail })),
);
const NotesWidget = lazy(() =>
  import("./NotesWidget").then((m) => ({ default: m.NotesWidget })),
);
const NotesDetail = lazy(() =>
  import("./NotesWidget").then((m) => ({ default: m.NotesDetail })),
);
const CalendarWidget = lazy(() =>
  import("./CalendarWidget").then((m) => ({ default: m.CalendarWidget })),
);
const CalendarDetail = lazy(() =>
  import("./CalendarWidget").then((m) => ({ default: m.CalendarDetail })),
);
const RssWidget = lazy(() =>
  import("./RssWidget").then((m) => ({ default: m.RssWidget })),
);
const RssDetail = lazy(() =>
  import("./RssWidget").then((m) => ({ default: m.RssDetail })),
);
const MusicWidget = lazy(() =>
  import("./MusicWidget").then((m) => ({ default: m.MusicWidget })),
);
const MusicDetail = lazy(() =>
  import("./MusicWidget").then((m) => ({ default: m.MusicDetail })),
);
const CalculatorDetail = lazy(() =>
  import("./CalculatorWidget").then((m) => ({ default: m.CalculatorDetail })),
);
const CalculatorWidget = lazy(() =>
  import("./CalculatorWidget").then((m) => ({ default: m.CalculatorWidget })),
);
const IframeWidget = lazy(() =>
  import("./IframeWidget").then((m) => ({ default: m.IframeWidget })),
);
const PomodoroWidget = lazy(() =>
  import("./PomodoroWidget").then((m) => ({ default: m.PomodoroWidget })),
);
const PomodoroDetail = lazy(() =>
  import("./PomodoroWidget").then((m) => ({ default: m.PomodoroDetail })),
);
const YearProgressWidget = lazy(() =>
  import("./YearProgressWidget").then((m) => ({
    default: m.YearProgressWidget,
  })),
);
const YearProgressDetail = lazy(() =>
  import("./YearProgressWidget").then((m) => ({
    default: m.YearProgressDetail,
  })),
);
const HitokotoWidget = lazy(() =>
  import("./HitokotoWidget").then((m) => ({ default: m.HitokotoWidget })),
);
const HitokotoDetail = lazy(() =>
  import("./HitokotoWidget").then((m) => ({ default: m.HitokotoDetail })),
);
const MarkdownWidget = lazy(() =>
  import("./MarkdownWidget").then((m) => ({ default: m.MarkdownWidget })),
);
const MarkdownDetail = lazy(() =>
  import("./MarkdownWidget").then((m) => ({ default: m.MarkdownDetail })),
);
const ServiceWidget = lazy(() => import("./ServiceWidget"));
const HealthWidget = lazy(() =>
  import("./HealthWidget").then((m) => ({ default: m.HealthWidget })),
);
const HealthDetail = lazy(() =>
  import("./HealthWidget").then((m) => ({ default: m.HealthDetail })),
);
const DailyLinksWidget = lazy(() =>
  import("./DailyLinksWidget").then((m) => ({ default: m.DailyLinksWidget })),
);
const DailyLinksDetail = lazy(() =>
  import("./DailyLinksWidget").then((m) => ({ default: m.DailyLinksDetail })),
);

/** Wraps a widget tile so its chunk can stream in without crashing the dashboard. */
function tile(node: React.ReactNode) {
  return (
    <Suspense fallback={<div className="widget-tile-fallback" aria-hidden />}>
      {node}
    </Suspense>
  );
}

/** Detail modals already render inside a modal shell; let it look loading. */
function detail(node: React.ReactNode) {
  return (
    <Suspense
      fallback={
        <div
          style={{
            padding: 32,
            textAlign: "center",
            color: "var(--text-soft)",
          }}
        >
          加载中 …
        </div>
      }
    >
      {node}
    </Suspense>
  );
}

export { SearchWidget } from "./SearchWidget";

/**
 * 三档固定尺寸（参考 WebTab）：
 * - small  小  → 横向胶囊  (旧尺寸 6×3)
 * - medium 中  → 方形      (旧尺寸 6×6)
 * - large  大  → 横向长条  (旧尺寸 12×5)
 */
export type WidgetSizeId = "small" | "medium" | "large";

export const WIDGET_SIZE_DIMENSIONS: Record<
  WidgetSizeId,
  { wSpan: number; wRow: number }
> = {
  small: { wSpan: 6, wRow: 3 },
  medium: { wSpan: 6, wRow: 6 },
  large: { wSpan: 12, wRow: 5 },
};

export const WIDGET_SIZE_ORDER: WidgetSizeId[] = ["small", "medium", "large"];

export const WIDGET_SIZE_LABEL: Record<WidgetSizeId, string> = {
  small: "小",
  medium: "中",
  large: "大",
};

/** 把任意存储的 wSpan/wRow 归约到三档之一（用于兼容旧数据） */
export function snapWidgetSize(
  wSpan?: number | null,
  wRow?: number | null,
): WidgetSizeId {
  const w = wSpan ?? 0;
  const r = wRow ?? 0;
  if (w <= 0 || r <= 0) return "medium";
  if (w === 6 && r === 3) return "small";
  if (w === 6 && r === 6) return "medium";
  if (w === 12 && r === 5) return "large";
  const area = w * r;
  const aspect = w / r;
  if (aspect >= 1.7) {
    return area >= 28 ? "large" : "small";
  }
  return area >= 12 ? "medium" : "small";
}

export function widgetDimensionsOf(key: WidgetSizeId) {
  return WIDGET_SIZE_DIMENSIONS[key];
}

export interface WidgetTypeInfo {
  id: string;
  name: string;
  description: string;
  icon?: string;
  /** @deprecated 旧字段，保留以兼容；新组件用 defaultSize */
  span?: number;
  /** @deprecated */
  row?: number;
  /** 默认尺寸；catalog 选择 + 新建时使用 */
  defaultSize?: WidgetSizeId;
  render: (w?: WidgetView) => React.ReactNode;
  /** 是否支持通过 WidgetEditModal 编辑（齿轮按钮是否显示） */
  editable?: boolean;
  /** Preview detail can be used without a saved instance or live APIs. */
  trial?: boolean;
  /**
   * 展开详情视图。若提供，磁贴点击后在 WidgetDetailModal 中显示。
   * 若不提供，则不显示展开按钮（适合本身即为完整交互的组件，如计算器、嵌入网页）。
   */
  renderDetail?: (w?: WidgetView) => React.ReactNode;
  /** 详情 Modal 的宽度/高度覆盖；默认 720px/80vh。 */
  detailWidth?: string;
  detailMaxHeight?: string;
  /**
   * 全宽悬浮条模式：不渲染卡片外壳，横跨全部列，不可拖动。
   * 适合搜索框这类嵌入式工具组件。
   */
  floatingBar?: boolean;
}

export const WIDGET_REGISTRY: Record<string, WidgetTypeInfo> = {
  clock: {
    id: "clock",
    icon: "clock",
    name: "时钟",
    description: "显示指定时区的日期和时间，展开可对照世界时钟。",
    defaultSize: "small",
    editable: true,
    render: (w) => tile(<ClockWidget w={w} />),
    renderDetail: (w) => detail(<ClockDetail w={w} />),
  },
  weather: {
    id: "weather",
    icon: "cloud",
    name: "天气",
    description: "查看当前天气与逐时预报，可切换摄氏度和华氏度。",
    defaultSize: "large",
    editable: true,
    render: (w) => tile(<WeatherWidget w={w} />),
    renderDetail: (w) => detail(<WeatherDetail w={w} />),
  },
  countdown: {
    id: "countdown",
    icon: "calendar",
    name: "倒计时",
    description: "倒数重要日期，也可记录从某一天开始经过的天数。",
    defaultSize: "small",
    editable: true,
    render: (w) => tile(<CountdownWidget w={w} />),
    renderDetail: (w) => detail(<CountdownDetail w={w} />),
  },
  todo: {
    id: "todo",
    icon: "check-square",
    name: "待办",
    description: "快速添加和勾选任务，展开查看进度或清理已完成项。",
    defaultSize: "medium",
    render: (w) => tile(<TodoWidget w={w} />),
    renderDetail: (w) => detail(<TodoDetail w={w} />),
  },
  notes: {
    id: "notes",
    icon: "edit",
    name: "便签",
    description: "极简便笺，随时随地记录灵感与思路。",
    defaultSize: "medium",
    render: (w) => tile(<NotesWidget w={w} />),
    renderDetail: (w) => detail(<NotesDetail w={w} />),
  },
  calendar: {
    id: "calendar",
    icon: "calendar",
    name: "日历",
    description: "小号显示本周，中号和大号可翻月查看公历与农历节日。",
    defaultSize: "medium",
    render: (w) => tile(<CalendarWidget w={w} />),
    renderDetail: (w) => detail(<CalendarDetail w={w} />),
  },
  rss: {
    id: "rss",
    icon: "activity",
    name: "热搜",
    description: "热搜资讯，轻松获知全网动态。",
    defaultSize: "medium",
    editable: true,
    render: (w) => tile(<RssWidget w={w} />),
    renderDetail: (w) => detail(<RssDetail w={w} />),
  },
  music: {
    id: "music",
    icon: "music",
    name: "音乐",
    description: "沉浸式音乐播放器组件，极简美观。",
    defaultSize: "medium",
    editable: true,
    render: (w) => tile(<MusicWidget w={w} />),
    renderDetail: (w) => detail(<MusicDetail w={w} />),
  },
  converter: {
    id: "converter",
    icon: "hash",
    name: "单位换算",
    description: "在长度、质量、温度和存储单位之间换算，支持离线使用。",
    defaultSize: "medium",
    render: () => tile(<ConverterWidget />),
  },
  calc: {
    id: "calc",
    trial: true,
    icon: "hash",
    name: "计算器",
    description: "四则运算、进制换算、日期间隔、房贷与个税估算。",
    defaultSize: "medium",
    render: (w) => tile(<CalculatorWidget w={w} />),
    renderDetail: () => detail(<CalculatorDetail />),
  },
  iframe: {
    id: "iframe",
    icon: "globe",
    name: "嵌入网页",
    description: "无缝嵌入其他网页面板或仪表盘。",
    defaultSize: "large",
    editable: true,
    render: (w) => tile(<IframeWidget w={w} />),
  },
  pomodoro: {
    id: "pomodoro",
    icon: "clock",
    name: "番茄钟",
    description: "经典番茄工作法计时器，专注 25 分钟、休息 5 分钟。",
    defaultSize: "small",
    editable: true,
    render: (w) => tile(<PomodoroWidget w={w} />),
    renderDetail: (w) => detail(<PomodoroDetail w={w} />),
  },
  "year-progress": {
    id: "year-progress",
    icon: "activity",
    name: "年进度",
    description: "直观展示本年度已过进度，让时间感更具象。",
    defaultSize: "small",
    render: (w) => tile(<YearProgressWidget w={w} />),
    renderDetail: (w) => detail(<YearProgressDetail w={w} />),
  },
  hitokoto: {
    id: "hitokoto",
    icon: "sparkle",
    name: "一言",
    description: "随机一句话，抚慰碎片时间；支持动漫 / 文学 / 诗词等多种来源。",
    defaultSize: "medium",
    editable: true,
    render: (w) => tile(<HitokotoWidget w={w} />),
    renderDetail: (w) => detail(<HitokotoDetail w={w} />),
  },
  search: {
    id: "search",
    icon: "search",
    name: "搜索",
    description: "在页面顶部搜索网页，可切换百度、Google、Bing 等引擎。",
    defaultSize: "small",
    editable: true,
    floatingBar: true,
    render: (w) => <SearchWidget w={w} />,
  },
  "service-pulse": {
    id: "service-pulse",
    icon: "activity",
    name: "服务概览",
    description: "查看 Homelab 服务可用数、延迟和巡检异常。",
    defaultSize: "medium",
    trial: true,
    render: (w) => tile(<ServiceWidget w={w} />),
    renderDetail: (w) => detail(<ServiceWidget w={w} expanded />),
  },
  health: {
    id: "health",
    icon: "activity",
    name: "系统状态",
    description: "本实例存活与就绪探测，一眼看到服务是否正常。",
    defaultSize: "small",
    render: (w) => tile(<HealthWidget w={w} />),
    renderDetail: (w) => detail(<HealthDetail w={w} />),
  },
  "daily-links": {
    id: "daily-links",
    icon: "sparkle",
    name: "今日站点",
    description: "每天从你的导航里抽几个站点，当书签日报。",
    defaultSize: "medium",
    render: (w) => tile(<DailyLinksWidget w={w} />),
    renderDetail: (w) => detail(<DailyLinksDetail w={w} />),
  },
  markdown: {
    id: "markdown",
    icon: "edit",
    name: "Markdown 笔记",
    description:
      "多条笔记本，所见即所得编辑；支持颜色标记、搜索、表格和任务列表。",
    defaultSize: "medium",
    detailWidth: "min(1100px, 94vw)",
    detailMaxHeight: "82vh",
    render: (w) => tile(<MarkdownWidget w={w} />),
    renderDetail: (w) => detail(<MarkdownDetail w={w} />),
  },
  ...lifeWidgets,
  ...feedWidgets,
  ...toolWidgets,
};

export const WIDGET_KINDS = Object.values(WIDGET_REGISTRY);

/** 目录预览用的示例 config，让 preview 看起来真实 */
export const DEMO_CONFIG: Record<string, Record<string, unknown>> = {
  ...lifeDemo,
  ...feedDemo,
  clock: { timeZone: "Asia/Shanghai", hour12: false },
  weather: { city: "北京" },
  countdown: {
    title: "与 Tina 相识",
    targetDate: "2020-05-20",
    mode: "up",
  },
  todo: {
    items: [
      { id: "d1", t: "审阅合并请求 #482", done: false },
      { id: "d2", t: "写周报", done: true },
      { id: "d3", t: "准备下午的 demo", done: false },
      { id: "d4", t: "预约牙医", done: false },
    ],
  },
  notes: {
    text: "本周目标\n · 发布 v1.2\n · 和设计同步图标方案\n · 整理账号权限",
  },
  rss: { source: "weibo" },
  music: {
    playlist: [{ id: 0, title: "晴天", artist: "周杰伦", picUrl: "" }],
  },
  iframe: { url: "https://example.com" },
  pomodoro: { workMin: 25, breakMin: 5 },
  hitokoto: { type: "" },
  search: { placeholder: "" },
  markdown: {
    notes: [
      {
        id: "n1",
        title: "本周目标",
        color: "#f59e0b",
        content:
          "# 本周目标\n\n- 发布 v1.2 版本\n- 和设计同步图标方案\n- 整理账号权限",
        updatedAt: Date.now() - 1000 * 60 * 60 * 2,
      },
      {
        id: "n2",
        title: "读书笔记",
        color: "#10b981",
        content:
          "# 深度工作\n\n专注力是这个时代最稀缺的资源，也是最有价值的技能之一。",
        updatedAt: Date.now() - 1000 * 60 * 60 * 24,
      },
      {
        id: "n3",
        title: "灵感收集",
        color: "#ef4444",
        content: "# 灵感\n\n把 notes widget 改造成带分类的卡片式，右侧预览。",
        updatedAt: Date.now() - 1000 * 60 * 60 * 48,
      },
    ],
    activeId: "n1",
  },
};
