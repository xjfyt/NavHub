import { useId, useState, type PointerEvent } from "react";
import type { Sample } from "./api";
import "./LatencyChart.css";

const links = { external: "外网", internal: "内网" };
const scopes = ["external", "internal"] as const;
const labels = {
  up: "可用",
  slow: "响应慢",
  down: "不可用",
  stale: "数据过期",
  unknown: "待检查",
};
const clock = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const date = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
});
const time = (at: number) => clock.format(at * 1000);
const day = (at: number) => date.format(at * 1000);
const valid = (s: Sample) =>
  (s.state === "up" || s.state === "slow") &&
  s.latencyMs != null &&
  Number.isFinite(s.latencyMs) &&
  s.latencyMs >= 0;
const reading = (s: Sample) =>
  valid(s)
    ? s.latencyMs + " ms"
    : s.state === "up" || s.state === "slow"
      ? "无读数"
      : labels[s.state];

function scale(max: number) {
  const base = 10 ** Math.floor(Math.log10(Math.max(2, max)));
  return ([2, 4, 6, 8, 10].find((n) => n * base >= max) ?? 10) * base;
}

type Point = { x: number; y: number };
function paths(samples: Sample[], x: (at: number) => number, max: number) {
  const lines: Point[][] = [];
  let line: Point[] = [];
  for (const s of samples) {
    // A failed check is a gap, never a zero-latency response.
    if (!valid(s)) {
      line = [];
      continue;
    }
    if (!line.length) lines.push(line);
    line.push({ x: x(s.checkedAt), y: 100 - (s.latencyMs! / max) * 100 });
  }
  return lines;
}

export function LatencyChart({ samples }: { samples: Sample[] }) {
  const id = useId();
  const [at, select] = useState<number | null>(null);
  const ordered = samples
    .filter(
      (s) =>
        Number.isFinite(s.checkedAt) &&
        s.checkedAt > 0 &&
        s.checkedAt <= 8640000000000,
    )
    .sort((a, b) => a.checkedAt - b.checkedAt);
  const times = [...new Set(ordered.map((s) => s.checkedAt))];
  const start = times[0],
    end = times[times.length - 1];
  const max = scale(
    Math.max(0, ...ordered.filter(valid).map((s) => s.latencyMs!)),
  );
  const x = (t: number) =>
    start === end ? 50 : (100 * (t - start)) / (end - start);
  const active = at != null && times.includes(at) ? at : null;
  const cursor = active ?? end;
  const index = times.indexOf(cursor);
  const points = ordered.filter((s) => s.checkedAt === cursor);
  function inspect(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - left) / width) * (end - start);
    select(times.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a)));
  }
  const lanes = scopes.flatMap((scope) => {
    const items = ordered.filter((s) => s.scope === scope);
    return items.length
      ? [
          {
            scope,
            latest: items[items.length - 1],
            lines: paths(items, x, max),
          },
        ]
      : [];
  });
  const hasData = lanes.some((l) => l.lines.length);
  const ticks = times.length < 3 ? times : [start, (start + end) / 2, end];
  const calendar = start !== end && day(start) !== day(end);
  return (
    <div className="svc-latency">
      <div className="lat-header">
        <b>响应时间</b>
        {lanes.map(({ scope, latest }) => (
          <span data-link={scope} key={scope}>
            {links[scope]} <strong>{reading(latest)}</strong>
          </span>
        ))}
      </div>
      {!hasData ? (
        <div className="lat-empty">暂无有效响应时间</div>
      ) : (
        <div className="lat-body">
          <div className="lat-axis" aria-hidden="true">
            <span>{max}</span>
            <span>{max / 2}</span>
            <span>0</span>
          </div>
          <div
            className="lat-plot"
            tabIndex={0}
            role="slider"
            aria-label="响应时间历史，毫秒"
            aria-valuemin={0}
            aria-valuemax={times.length - 1}
            aria-valuenow={index}
            aria-valuetext={[
              day(cursor),
              time(cursor),
              ...points.map((s) => links[s.scope] + " " + reading(s)),
            ].join(" ")}
            onKeyDown={(e) => {
              const next = {
                ArrowLeft: index - 1,
                ArrowDown: index - 1,
                ArrowRight: index + 1,
                ArrowUp: index + 1,
                Home: 0,
                End: times.length - 1,
              }[e.key];
              if (e.key === "Escape" && active != null) {
                select(null);
                e.stopPropagation();
              } else if (next !== undefined) {
                e.preventDefault();
                select(times[Math.min(times.length - 1, Math.max(0, next))]);
              }
            }}
            onFocus={() => select((t) => t ?? end)}
            onBlur={() => select(null)}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") select(null);
            }}
            onPointerDown={inspect}
            onPointerMove={inspect}
          >
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                className="lat-grid"
                vectorEffect="non-scaling-stroke"
                d="M0 0H100 M0 50H100 M0 100H100"
              />
              {lanes.map(({ scope, lines }) => (
                <g key={scope} data-link={scope}>
                  <defs>
                    <linearGradient
                      id={id + scope}
                      gradientUnits="userSpaceOnUse"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="100"
                    >
                      <stop stopColor="currentColor" stopOpacity=".22" />
                      <stop
                        offset="1"
                        stopColor="currentColor"
                        stopOpacity=".015"
                      />
                    </linearGradient>
                  </defs>
                  {lines.map((line, i) => {
                    if (line.length < 2) return null;
                    const path =
                      "M" + line.map((p) => p.x + " " + p.y).join("L");
                    return (
                      <g key={i}>
                        <path
                          d={path + "V100H" + line[0].x + "Z"}
                          fill={"url(#" + id + scope + ")"}
                        />
                        <path
                          d={path}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    );
                  })}
                </g>
              ))}
            </svg>
            {active != null && (
              <div
                aria-hidden="true"
                className="lat-guide"
                style={{ left: x(cursor) + "%" }}
              >
                <div data-left={x(cursor) > 50}>
                  <b>
                    {calendar && day(cursor) + " "}
                    {time(cursor)}
                  </b>
                  {points.map((s, i) => (
                    <span key={i} data-link={s.scope}>
                      {links[s.scope]} {reading(s)}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {lanes.map(({ scope, lines, latest }) =>
              lines.map((line, i) => {
                const point =
                  line.find((p) => p.x === x(active ?? latest.checkedAt)) ??
                  (line.length === 1 ? line[0] : null);
                return (
                  point && (
                    <i
                      aria-hidden="true"
                      key={scope + i}
                      data-link={scope}
                      style={{ left: point.x + "%", top: point.y + "%" }}
                    />
                  )
                );
              }),
            )}
            <div className="lat-ticks" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t}>
                  {calendar ? day(t) + " " + time(t).slice(0, 5) : time(t)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
