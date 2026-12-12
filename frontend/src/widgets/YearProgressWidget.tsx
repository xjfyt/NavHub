import { useEffect, useState } from "react";
import type { WidgetProps } from "./types";

function getYearStats(now: Date) {
  const year = now.getFullYear();
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  const dayMs = 86_400_000;
  const elapsedDays =
    (Date.UTC(year, now.getMonth(), now.getDate()) - Date.UTC(year, 0, 1)) /
      dayMs +
    1;
  const totalDays = Math.round((end - start) / dayMs);
  const progress = Math.min(
    1,
    Math.max(0, (now.getTime() - start) / (end - start)),
  );
  return {
    year,
    elapsedDays,
    remainingDays: Math.max(0, totalDays - elapsedDays),
    totalDays,
    progress,
  };
}

export const YearProgressWidget = (_props: WidgetProps = {}) => {
  const [stats, setStats] = useState(() => getYearStats(new Date()));

  useEffect(() => {
    const id = window.setInterval(
      () => setStats(getYearStats(new Date())),
      60_000,
    );
    return () => window.clearInterval(id);
  }, []);

  const pct = (stats.progress * 100).toFixed(1);

  return (
    <div className="desk-card desk-year">
      <div className="year-layout">
        <div className="year-copy">
          <span>
            {stats.year} 年 · 第 {stats.elapsedDays} 天
          </span>
          <strong>
            {pct}
            <small>%</small>
          </strong>
          <span>今年还剩 {stats.remainingDays} 天</span>
        </div>
        <div className="year-grid" aria-hidden="true">
          {Array.from({ length: stats.totalDays }, (_, day) => (
            <i
              key={day}
              data-past={day < stats.elapsedDays}
              data-today={day === stats.elapsedDays - 1}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

function getScoped(now: Date) {
  const year = now.getFullYear(),
    month = now.getMonth(),
    date = now.getDate();
  const yStart = new Date(year, 0, 1).getTime();
  const yEnd = new Date(year + 1, 0, 1).getTime();
  const mStart = new Date(year, month, 1).getTime();
  const mEnd = new Date(year, month + 1, 1).getTime();
  const dow = now.getDay(); // 0..6, 0=Sun — treat Monday as start
  const offsetToMon = (dow + 6) % 7;
  const wStart = new Date(year, month, date - offsetToMon).setHours(0, 0, 0, 0);
  const wEnd = new Date(year, month, date - offsetToMon + 7).getTime();
  const dStart = new Date(year, month, date).setHours(0, 0, 0, 0);
  const dEnd = new Date(year, month, date + 1).getTime();
  const t = now.getTime();
  const pct = (a: number, b: number) =>
    Math.max(0, Math.min(1, (t - a) / (b - a)));
  return {
    year: pct(yStart, yEnd),
    month: pct(mStart, mEnd),
    week: pct(wStart, wEnd),
    day: pct(dStart, dEnd),
  };
}

export const YearProgressDetail = (_props: WidgetProps = {}) => {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const s = getScoped(now);
  const rows: Array<{ label: string; p: number; color: string }> = [
    {
      label: "今年",
      p: s.year,
      color: "linear-gradient(90deg, #7bd88f, #6fb1ff)",
    },
    {
      label: "本月",
      p: s.month,
      color: "linear-gradient(90deg, #ff9b7b, #ffb86b)",
    },
    {
      label: "本周",
      p: s.week,
      color: "linear-gradient(90deg, #a78bfa, #60a5fa)",
    },
    {
      label: "今天",
      p: s.day,
      color: "linear-gradient(90deg, #f472b6, #fb7185)",
    },
  ];
  return (
    <div style={{ display: "grid", gap: 18 }}>
      {rows.map((r) => (
        <div key={r.label}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 13,
              marginBottom: 6,
            }}
          >
            <span>{r.label}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {(r.p * 100).toFixed(1)}%
            </span>
          </div>
          <div
            style={{
              height: 10,
              borderRadius: 5,
              background: "rgba(255,255,255,0.08)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${r.p * 100}%`,
                height: "100%",
                background: r.color,
                transition: "width 600ms ease",
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};
