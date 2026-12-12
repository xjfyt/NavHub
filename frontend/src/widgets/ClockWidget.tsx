import { useEffect, useState, useMemo } from "react";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import {
  CLOCK_ZONES,
  formatClock,
  greetingByHour,
  hourInZone,
} from "./clockFormat";
import type { WidgetProps } from "./types";

interface ClockConfig {
  /** IANA 时区名;留空使用本地时区。 */
  timeZone?: string;
  /** 是否使用 12 小时制(默认 false = 24 小时制)。 */
  hour12?: boolean;
}

const DEFAULTS: ClockConfig = { hour12: false, timeZone: "Asia/Shanghai" };

function useTimeZone(tz?: string) {
  return useMemo(() => {
    if (!tz) return undefined;
    try {
      return new Intl.DateTimeFormat("zh-CN", {
        timeZone: tz,
      }).resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  }, [tz]);
}
const ticks = Array.from({ length: 60 }, (_, i) => (
  <line
    key={i}
    x1="50"
    y1="5"
    x2="50"
    y2={i % 5 === 0 ? 11 : 7}
    transform={`rotate(${6 * i} 50 50)`}
    stroke="currentColor"
    strokeWidth={i % 5 === 0 ? 2.2 : 1}
    opacity={i % 5 === 0 ? 0.95 : 0.4}
  />
));

export const ClockWidget = ({ w }: WidgetProps<ClockConfig> = {}) => {
  const { config } = useWidgetConfig<ClockConfig>(w, DEFAULTS);
  const zone = useTimeZone(config.timeZone);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const [clock, date] = useMemo(
    () => [
      new Intl.DateTimeFormat("en-GB", {
        hourCycle: "h23",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZone: zone,
      }),
      new Intl.DateTimeFormat("zh-CN", {
        month: "long",
        day: "numeric",
        weekday: "short",
        timeZone: zone,
      }),
    ],
    [zone],
  );
  const [hh, mm, ss] = clock.format(now).split(":");
  const hours = Number(hh);
  const city = zone
    ? (CLOCK_ZONES.find((z) => z.tz === zone)?.label ?? zone)
    : "本地";
  return (
    <div className="desk-card desk-clock">
      <div className="clock-face">
        <svg viewBox="0 0 100 100" aria-hidden strokeLinecap="round">
          <circle cx="50" cy="50" r="50" fill="currentColor" opacity=".07" />
          {ticks}
          <g stroke="currentColor">
            <path
              d="M50 50V27"
              transform={`rotate(${30 * hours + Number(mm) / 2} 50 50)`}
              strokeWidth="4.5"
            />
            <path
              d="M50 50V15"
              transform={`rotate(${6 * Number(mm) + Number(ss) / 10} 50 50)`}
              strokeWidth="3"
            />
          </g>
          <path
            d="M50 59V10"
            transform={`rotate(${6 * Number(ss)} 50 50)`}
            stroke="var(--mark)"
            strokeWidth="1.5"
          />
          <circle cx="50" cy="50" r="3" fill="var(--mark)" />
        </svg>
        <div className="clock-stamp">
          <div className="clock-city">
            {city} ·{" "}
            {config.hour12
              ? hours < 12
                ? "上午"
                : "下午"
              : greetingByHour(hours)}
          </div>
          <time dateTime={now.toISOString()}>
            {config.hour12 ? hours % 12 || 12 : hh}:{mm}
            <small>{ss}</small>
          </time>
          <span>{date.format(now)}</span>
        </div>
      </div>
    </div>
  );
};

export const ClockDetail = ({ w }: WidgetProps<ClockConfig> = {}) => {
  const { config } = useWidgetConfig<ClockConfig>(w, DEFAULTS);
  const hour12 = config.hour12 ?? false;
  const primaryTz = useTimeZone(config.timeZone);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const primaryLabel = !primaryTz
    ? "系统时区"
    : (CLOCK_ZONES.find((z) => z.tz === primaryTz)?.label ?? primaryTz);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ textAlign: "center", padding: "16px 0" }}>
        <div
          style={{
            fontSize: "clamp(26px, 8vw, 56px)",
            fontWeight: 700,
            letterSpacing: "-0.03em",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {formatClock(now, { hour12, timeZone: primaryTz, seconds: true })}
        </div>
        <div style={{ marginTop: 6, color: "var(--text-soft)", fontSize: 13 }}>
          {greetingByHour(hourInZone(now, primaryTz))} · {primaryLabel} ·{" "}
          {new Intl.DateTimeFormat("zh-CN", {
            year: "numeric",
            month: "long",
            day: "numeric",
            weekday: "long",
            ...(primaryTz ? { timeZone: primaryTz } : {}),
          }).format(now)}
        </div>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: 10,
        }}
      >
        {CLOCK_ZONES.filter((z) => z.tz !== "").map((z) => (
          <div
            key={z.tz}
            style={{
              padding: 10,
              background: "rgba(255,255,255,0.04)",
              borderRadius: 10,
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: "var(--text-soft)",
                marginBottom: 4,
              }}
            >
              {z.label}
            </div>
            <div style={{ fontSize: 18, fontVariantNumeric: "tabular-nums" }}>
              {formatClock(now, { hour12, timeZone: z.tz, seconds: false })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
