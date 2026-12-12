import { useEffect, useState } from "react";
import { localDate, lunarInfo } from "./lifeDates";
import { Icon } from "../components/Icon";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import {
  addMonths,
  buildMonthGrid,
  holidayName,
  MONTH_NAMES_CN,
  WEEKDAY_NAMES_CN,
  type TodayRef,
} from "./calendarMath";
import type { WidgetProps } from "./types";

interface CalendarConfig {
  /** WIDGET-9: 当前查看的年份/月份(0-based);为空则用当前真实月份。
   *  存进 config 后磁贴与详情共享同一个月份,翻页保持同步。 */
  viewYear?: number;
  viewMonth?: number;
}

const DEFAULTS: CalendarConfig = {};

function todayRef(): TodayRef {
  const t = new Date();
  return { year: t.getFullYear(), month: t.getMonth(), day: t.getDate() };
}

/** 解析配置中的年月,缺省回落到当前真实月份。 */
function resolveView(
  config: CalendarConfig,
  td: TodayRef,
): { year: number; month: number } {
  const year =
    typeof config.viewYear === "number" && Number.isFinite(config.viewYear)
      ? config.viewYear
      : td.year;
  const month =
    typeof config.viewMonth === "number" &&
    config.viewMonth >= 0 &&
    config.viewMonth <= 11
      ? config.viewMonth
      : td.month;
  return { year, month };
}

function useToday() {
  const [day, setDay] = useState(todayRef);
  useEffect(() => {
    const nextMidnight = new Date(day.year, day.month, day.day + 1);
    const timer = window.setTimeout(
      () => setDay(todayRef()),
      Math.max(0, nextMidnight.getTime() - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [day]);
  return day;
}

function calendarView(year: number, month: number, td: TodayRef) {
  return buildMonthGrid(year, month, td).map((cell) => {
    const lunar = !cell.out
      ? lunarInfo(localDate(new Date(year, month, cell.d)))
      : undefined;
    return {
      ...cell,
      lunar: lunar?.day,
      holiday:
        [cell.holiday, lunar?.holiday].filter(Boolean).join(" · ") || null,
    };
  });
}
export const CalendarWidget = ({ w }: WidgetProps<CalendarConfig> = {}) => {
  const { config, update } = useWidgetConfig<CalendarConfig>(w, DEFAULTS);
  const td = useToday();
  const { year, month } = resolveView(config, td);
  const cells = calendarView(year, month, td);
  const weekday = new Date(td.year, td.month, td.day).getDay();
  const current = calendarView(td.year, td.month, td);
  const lunarToday = lunarInfo(localDate(new Date(td.year, td.month, td.day)));
  const start = current.findIndex((c) => c.today) - weekday;
  const go = (delta: number) => {
    const next = addMonths(year, month, delta);
    update({ viewYear: next.year, viewMonth: next.month });
  };
  function grid(days: typeof cells) {
    return (
      <div className="date-grid">
        {WEEKDAY_NAMES_CN.map((day) => (
          <small key={day}>{day}</small>
        ))}
        {days.map((c, i) => (
          <span
            key={i}
            aria-current={c.today ? "date" : undefined}
            data-out={c.out}
            title={c.holiday ?? undefined}
          >
            {c.d}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="desk-card desk-calendar">
      <div className="date-frame">
        <div className="date-summary">
          <span>{td.month + 1} 月</span>
          <strong>{td.day}</strong>
          <span>
            {lunarToday.holiday ??
              holidayName(td.month, td.day) ??
              "星期" + WEEKDAY_NAMES_CN[weekday]}
          </span>
          <small>{lunarToday.label}</small>
        </div>
        <div className="date-week">{grid(current.slice(start, start + 7))}</div>
        <div className="date-month">
          <div className="date-header">
            <strong>
              {year} 年 {month + 1} 月
            </strong>
            <button aria-label="上个月" onClick={() => go(-1)}>
              <Icon name="chevron-left" size={14} />
            </button>
            <button
              aria-label="回到今天"
              onClick={() =>
                update({ viewYear: undefined, viewMonth: undefined })
              }
            >
              今
            </button>
            <button aria-label="下个月" onClick={() => go(1)}>
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          {grid(cells)}
          <small className="date-lunar">今日 · {lunarToday.label}</small>
        </div>
      </div>
    </div>
  );
};

export const CalendarDetail = ({ w }: WidgetProps<CalendarConfig> = {}) => {
  const { config, update } = useWidgetConfig<CalendarConfig>(w, DEFAULTS);
  const td = useToday();
  const { year, month } = resolveView(config, td);
  const cells = calendarView(year, month, td);
  const todayInfo = lunarInfo(localDate(new Date(td.year, td.month, td.day)));
  const todayHoliday = todayInfo.holiday ?? holidayName(td.month, td.day);

  const go = (delta: number) => {
    const next = addMonths(year, month, delta);
    update({ viewYear: next.year, viewMonth: next.month });
  };
  const goToday = () => update({ viewYear: undefined, viewMonth: undefined });

  // 本月节日清单(供详情底部展示)。
  const monthHolidays = cells
    .filter((c) => !c.out && c.holiday)
    .map((c) => ({ d: c.d, name: c.holiday as string }));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div>
          <div style={{ fontSize: 22, fontWeight: 600 }}>
            {year} · {MONTH_NAMES_CN[month]}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
            今天：
            {new Date(td.year, td.month, td.day).toLocaleDateString("zh-CN", {
              year: "numeric",
              month: "long",
              day: "numeric",
              weekday: "long",
            })}
            {" · " + todayInfo.label}
            {todayHoliday ? ` · ${todayHoliday}` : ""}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            className="wcc-btn-cancel"
            style={{ padding: "6px 10px" }}
            aria-label="上个月"
            onClick={() => go(-1)}
          >
            <Icon name="chevron-left" size={12} />
          </button>
          <button
            className="wcc-btn-cancel"
            style={{ padding: "6px 10px" }}
            onClick={goToday}
          >
            今天
          </button>
          <button
            className="wcc-btn-cancel"
            style={{ padding: "6px 10px" }}
            aria-label="下个月"
            onClick={() => go(1)}
          >
            <Icon name="chevron-right" size={12} />
          </button>
        </div>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(7, 1fr)",
          gap: 6,
        }}
      >
        {WEEKDAY_NAMES_CN.map((d) => (
          <div
            key={d}
            className="muted"
            style={{ textAlign: "center", fontSize: 11, padding: 6 }}
          >
            {d}
          </div>
        ))}
        {cells.map((c, i) => (
          <div
            key={i}
            title={c.holiday ?? undefined}
            aria-label={
              c.holiday
                ? `${c.d}日 ${c.holiday}${c.today ? " 今天" : ""}`
                : undefined
            }
            style={{
              position: "relative",
              textAlign: "center",
              padding: "10px 0 8px",
              fontSize: 14,
              borderRadius: 8,
              opacity: c.out ? 0.3 : 1,
              background: c.today ? "var(--accent)" : "rgba(255,255,255,0.03)",
              color: c.today ? "#000" : "inherit",
              fontWeight: c.today ? 700 : 400,
            }}
          >
            {c.d}
            {!c.out ? (
              <div
                style={{
                  marginTop: 4,
                  fontSize: 10,
                  fontWeight: 500,
                  lineHeight: 1.2,
                  color: c.today
                    ? "#000"
                    : c.holiday
                      ? "var(--accent)"
                      : "var(--text-soft)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  padding: "0 2px",
                }}
              >
                {c.holiday ?? c.lunar}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {monthHolidays.length > 0 && (
        <div>
          <div className="muted" style={{ fontSize: 11, marginBottom: 8 }}>
            本月节日
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {monthHolidays.map((h) => (
              <span
                key={`${h.d}-${h.name}`}
                style={{
                  fontSize: 12,
                  padding: "4px 10px",
                  background: "rgba(255,255,255,0.05)",
                  borderRadius: 999,
                }}
              >
                {MONTH_NAMES_CN[month]}
                {h.d}日 · {h.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
