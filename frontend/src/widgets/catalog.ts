import { tools } from "./tools";
import type { WidgetTypeInfo } from "./index";
const group = (section: string) =>
  tools.filter((t) => t[2] === section).map((t) => t[0]);
export const sections: Record<string, string[]> = {
  全部: [],
  精选: [
    "weather",
    "pomodoro",
    "calendar",
    "todo",
    "ai",
    "exchange",
    "news",
    "world-clock",
    "habits",
    "movie-calendar",
    "markdown",
    "translate",
  ],
  效率工具: [
    "pomodoro",
    "todo",
    "notes",
    "calendar",
    "habits",
    "markdown",
    "search",
    "iframe",
    ...group("效率工具"),
  ],
  实时资讯: [
    "stocks",
    "nba",
    "football",
    "news",
    "rss",
    "weather",
    "exchange",
    "apps",
    "daily-links",
    "health",
    "service-pulse",
  ],
  生活日历: [
    "clock",
    "birthdays",
    "festivals",
    "anniversary",
    "countdown",
    "year-progress",
    "today-history",
    "world-clock",
    "fullscreen-clock",
  ],
  "AI 创作": group("AI 创作"),
  即时工具: ["calc", "converter", ...group("即时工具")],
  设计工具: group("设计工具"),
  文档工具: group("文档工具"),
  休闲娱乐: ["woodfish", "hitokoto", "movie-calendar", "mini-game", "music"],
};
const aliases: Record<string, string> = {
  notes: "笔记 便笺",
  pomodoro: "番茄时钟",
  calc: "换算器 计算",
  converter: "单位转换",
  "year-progress": "今年余额",
  hitokoto: "每日一言",
  "mini-game": "休闲小游戏",
  ai: "WeTab AI",
  paper: "论文猫",
};
const normalize = (s: string) => s.replace(/\s/g, "").toLowerCase();
export function filterCatalog(
  kinds: WidgetTypeInfo[],
  section: string,
  search: string,
) {
  const query = normalize(search);
  const list = sections[section];

  const score = (k: WidgetTypeInfo) => {
    if (!query) return 0;
    if (normalize(k.name) === query || k.id === query) return 0;
    if (aliases[k.id] && normalize(aliases[k.id]).includes(query)) return 1;
    if (normalize(k.name).includes(query) || k.id.includes(query)) return 2;
    return normalize(k.description).includes(query) ? 3 : 4;
  };
  return kinds
    .filter((k) => (!list.length || list.includes(k.id)) && score(k) < 4)
    .sort((a, b) => score(a) - score(b));
}
