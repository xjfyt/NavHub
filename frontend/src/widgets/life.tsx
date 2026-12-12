import { lazy, Suspense } from "react";
import type { WidgetTypeInfo as WidgetKind } from "./index";

const Life = lazy(() => import("./LifePanel"));
const entries = [
  [
    "birthdays",
    "生日",
    "gift",
    "按最近一次生日排序，记录亲友的名字和出生日期。",
    "medium",
  ],
  [
    "festivals",
    "节日",
    "calendar",
    "公历与农历节日倒数，可按历法查看。",
    "medium",
  ],
  [
    "anniversary",
    "纪念日",
    "heart",
    "为重要日子选择风景，记录一起走过的天数。",
    "medium",
  ],
  [
    "habits",
    "习惯养成",
    "check-square",
    "每日打卡，回看近一周和连续完成天数。",
    "medium",
  ],
  [
    "woodfish",
    "赛博木鱼",
    "music",
    "轻敲木鱼，听一声清响，记录累计次数。",
    "medium",
  ],
  [
    "movie-calendar",
    "电影日历",
    "video",
    "每日一部电影和原创观影笔记，可以翻看往日推荐。",
    "medium",
  ],
  [
    "today-history",
    "历史上的今日",
    "book",
    "回看同一天出生的作家、科学家和艺术家。",
    "medium",
  ],
  [
    "mini-game",
    "星光记忆",
    "gamepad",
    "按顺序点亮星光，挑战更长的记忆序列。",
    "medium",
  ],
  [
    "fullscreen-clock",
    "全屏时钟",
    "maximize",
    "翻页与数码两种表盘，可隐藏秒钟或进入全屏。",
    "small",
  ],
  [
    "world-clock",
    "世界时钟",
    "globe",
    "同时显示多地的当地时间，支持自选城市和排序。",
    "medium",
  ],
] as const;
export const lifeWidgets: Record<string, WidgetKind> = Object.fromEntries(
  entries.map(([id, name, icon, description, defaultSize]) => {
    const item: WidgetKind = {
      id,
      name,
      icon,
      description,
      defaultSize,
      render: (w) => (
        <Suspense fallback={<div className="widget-tile-fallback" />}>
          <Life kind={id} w={w} />
        </Suspense>
      ),
      trial: true,
      renderDetail: (w) => (
        <Suspense fallback={null}>
          <Life kind={id} w={w} detail />
        </Suspense>
      ),
    };
    return [id, item];
  }),
);
function demoDays(...offsets: number[]) {
  const date = new Date();
  const anchor = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return offsets.map((n) =>
    new Date(anchor - n * 86400000).toISOString().slice(0, 10),
  );
}
export const lifeDemo: Record<string, Record<string, unknown>> = {
  birthdays: {
    items: [
      { name: "小林", date: "1996-01-08" },
      { name: "陈晨", date: "2001-04-23" },
      { name: "阿遥", date: "1993-11-01" },
    ],
  },
  anniversary: { name: "第一次旅行", date: "2023-05-20", scene: "sea" },
  habits: {
    items: [
      { name: "读书 20 分钟", days: demoDays(0, 1, 2, 4, 5) },
      { name: "散步", days: demoDays(1, 2, 3, 4) },
      { name: "练习英语", days: demoDays(0, 2, 6) },
    ],
  },
  festivals: { calendar: "all" },
  woodfish: { count: 108, sound: false },
  "mini-game": { best: 6 },
  "movie-calendar": {},
  "today-history": {},
  "fullscreen-clock": { style: "flip", seconds: true },
  "world-clock": {
    zones: ["Asia/Shanghai", "Europe/London", "America/New_York"],
  },
};
