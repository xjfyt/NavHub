import { useState } from "react";
import { plot, bytes, type Host } from "./data";
const series = ["rxBps", "txBps"] as const;
export function Traffic({
  host,
  large = false,
}: {
  host: Host;
  large?: boolean;
}) {
  const points = host.recent ?? [];
  const peak = Math.max(
    0,
    ...points.flatMap((p) => [p.rxBps ?? 0, p.txBps ?? 0]),
  );
  const [cursor, move] = useState<number | null>(null);
  const index = Math.min(cursor ?? points.length - 1, points.length - 1);
  const point = points[index];
  const paths = series.map((key) => plot(points, key, peak, host.deadlineSecs));
  const time = (s: number) =>
    new Date(s * 1000).toLocaleTimeString("zh-CN", { hour12: false });
  const x = paths[0][index]?.x ?? paths[1][index]?.x;
  const hasData = paths.some((p) => p.some(Boolean));
  if (!hasData) return <div className="mon-nodata">暂无网络采样</div>;
  return (
    <div className={"mon-plot" + (large ? " mon-wide" : "")}>
      <div className="mon-values">
        <span className="mon-in">↓ {bytes(point.rxBps, true)}</span>
        <span className="mon-out">↑ {bytes(point.txBps, true)}</span>
        <time>{time(point.at)}</time>
      </div>
      <div
        className="mon-canvas"
        role="slider"
        aria-label={host.name + " 网络采样"}
        aria-valuemin={0}
        aria-valuemax={points.length - 1}
        aria-valuenow={index}
        aria-valuetext={
          time(point.at) +
          " 下行 " +
          bytes(point.rxBps, true) +
          " 上行 " +
          bytes(point.txBps, true)
        }
        tabIndex={0}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const at =
            points[0].at +
            ((e.clientX - rect.x) / rect.width) *
              (points.at(-1)!.at - points[0].at);
          move(
            points.reduce(
              (prev, p, i) =>
                Math.abs(p.at - at) < Math.abs(points[prev].at - at) ? i : prev,
              0,
            ),
          );
        }}
        onPointerLeave={() => move(null)}
        onBlur={() => move(null)}
        onKeyDown={(e) => {
          const to = (
            {
              Home: 0,
              End: points.length - 1,
              ArrowLeft: index - 1,
              ArrowRight: index + 1,
            } as Record<string, number>
          )[e.key];
          if (to !== undefined) {
            e.preventDefault();
            move(Math.max(0, Math.min(to, points.length - 1)));
          }
        }}
      >
        <svg viewBox="0 0 320 64" preserveAspectRatio="none" aria-hidden="true">
          {[6, 24, 42, 60].map((y) => (
            <path
              key={y}
              d={"M0 " + y + "h320"}
              stroke="var(--mon-line)"
              strokeDasharray="3 3"
              strokeWidth=".85"
            />
          ))}
          {cursor !== null && x != null && (
            <path d={"M" + x + " 0v64"} stroke="currentColor" opacity=".35" />
          )}
          {paths.map((path, i) => (
            <g key={i} className={i === 0 ? "mon-in" : "mon-out"}>
              <path
                stroke="currentColor"
                strokeWidth={large ? 2.6 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                fill="none"
                d={path
                  .map((p) =>
                    p ? (p.start ? "M" : "L") + p.x + " " + p.y : "",
                  )
                  .join(" ")}
              />
              {path.map((p, j) =>
                p &&
                (j === index ||
                  (p.start && (!path[j + 1] || path[j + 1]?.start))) ? (
                  <circle
                    key={j}
                    r="2.4"
                    cx={p.x}
                    cy={p.y}
                    fill="currentColor"
                  />
                ) : null,
              )}
            </g>
          ))}
        </svg>
      </div>
      {large && (
        <div className="mon-values">
          <span>
            {time(points[0].at)} 至 {time(points.at(-1)!.at)}
          </span>
          <time>峰值 {bytes(peak, true)}</time>
        </div>
      )}
    </div>
  );
}
