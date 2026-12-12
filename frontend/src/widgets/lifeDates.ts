import { holidayName } from "./calendarMath";

export function localDate(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function dayNumber(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
  const ms = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(s)
    ? ms / 86400000
    : NaN;
}
export function offsetDate(s: string, n: number) {
  return new Date((dayNumber(s) + n) * 86400000).toISOString().slice(0, 10);
}
export function nextBirthday(s: string, today: string) {
  const year = Number(today.slice(0, 4));
  function inYear(y: number) {
    const target = y + s.slice(4);
    return Number.isFinite(dayNumber(target)) ? target : y + "-02-28";
  }
  const next = inYear(year);
  return next < today ? inYear(year + 1) : next;
}

export function currentStreak(days: string[], today: string) {
  const set = new Set(days);
  let d = set.has(today) ? today : offsetDate(today, -1);
  let count = 0;
  while (set.has(d)) {
    count++;
    d = offsetDate(d, -1);
  }
  return count;
}

const lunar = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
  month: "long",
  day: "numeric",
  timeZone: "Asia/Shanghai",
});
const names = "一二三四五六七八九十";
const traditional: Record<string, string> = {
  正月1: "春节",
  正月15: "元宵节",
  二月2: "龙抬头",
  五月5: "端午节",
  七月7: "七夕",
  八月15: "中秋节",
  九月9: "重阳节",
  腊月8: "腊八节",
};
function lunarFields(s: string) {
  if (lunar.resolvedOptions().calendar !== "chinese")
    return { month: "", day: 0 };
  const parts = lunar.formatToParts(new Date(s + "T04:00:00Z"));
  return {
    month: parts.find((p) => p.type === "month")?.value ?? "",
    day: Number(parts.find((p) => p.type === "day")?.value),
  };
}
const dates = new Map<
  string,
  { label: string; day: string; holiday?: string }
>();
export function lunarInfo(s: string) {
  const cached = dates.get(s);
  if (cached) return cached;
  if (!Number.isFinite(dayNumber(s)))
    return { label: "", day: "", holiday: undefined };
  const { month, day } = lunarFields(s);
  if (!day) return { label: "", day: "", holiday: undefined };
  const short =
    day === 20
      ? "二十"
      : day === 30
        ? "三十"
        : (day <= 10 ? "初" : day < 20 ? "十" : "廿") + names[(day - 1) % 10];
  const holiday =
    month === "腊月" && day >= 29 && lunarFields(offsetDate(s, 1)).day === 1
      ? "除夕"
      : traditional[month + day];
  const result = {
    label: month + short,
    day: day === 1 ? month : short,
    holiday,
  };
  if (dates.size > 1200) dates.clear();
  dates.set(s, result);
  return result;
}
export function upcoming(today: string, filter: string, limit: number) {
  const events: Array<{
    date: string;
    name: string;
    lunar: boolean;
    days: number;
  }> = [];
  for (let days = 0; days <= 385 && events.length < limit; days++) {
    const date = offsetDate(today, days);
    const solar = holidayName(
      Number(date.slice(5, 7)) - 1,
      Number(date.slice(8)),
    );
    if (filter !== "lunar" && solar)
      events.push({ date, name: solar, lunar: false, days });
    if (filter !== "solar") {
      const festival = lunarInfo(date).holiday;
      if (festival) events.push({ date, name: festival, lunar: true, days });
    }
  }
  return events.slice(0, limit);
}
