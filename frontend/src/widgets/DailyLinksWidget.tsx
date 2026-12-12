import { useMemo } from "react";
import { useWorkspace } from "../hooks/useWorkspace";
import { WidgetEmpty } from "./WidgetEmpty";
import type { WidgetProps } from "./types";

function daySeed(): number {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function pick<T>(arr: T[], n: number, seed: number): T[] {
  if (arr.length <= n) return arr.slice();
  // Sample without replacement, even for a power-of-two bookmark count.
  const pool = arr.slice();
  let x = seed || 1;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const j = i + Math.floor((x / 4294967296) * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

export const DailyLinksWidget = ({ w: _w }: WidgetProps = {}) => {
  const { workspace, isGuest } = useWorkspace();
  const icons = workspace.icons.filter((i) => i.url && !i.isFolder);
  const picks = useMemo(() => pick(icons, 4, daySeed()), [icons]);
  if (picks.length === 0) {
    return (
      <div className="widget w-daily">
        <div className="widget-header">
          <span className="widget-title">今日站点</span>
        </div>
        <WidgetEmpty
          title="还没有网站"
          hint={
            isGuest
              ? "登录后添加几个网站，这里会每天换一批推荐"
              : "添加几个网站后，这里会每天换一批推荐"
          }
          cta={isGuest ? undefined : "添加网站"}
          action="addIcon"
        />
      </div>
    );
  }
  return (
    <div className="widget w-daily">
      <div className="widget-header">
        <span className="widget-title">今日站点</span>
        <span className="muted" style={{ fontSize: 10 }}>
          每日换一批
        </span>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {picks.map((ic) => (
          <a
            key={ic.id}
            className="daily-row"
            href={ic.url || "#"}
            target="_blank"
            rel="noopener noreferrer"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <span
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                background: "rgba(255,255,255,0.12)",
                overflow: "hidden",
                flexShrink: 0,
              }}
            >
              {ic.imageUrl ? (
                <img src={ic.imageUrl} alt="" width={22} height={22} />
              ) : (
                (ic.letter || ic.name.slice(0, 1)).toUpperCase()
              )}
            </span>
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {ic.name}
            </span>
          </a>
        ))}
      </div>
    </div>
  );
};

export const DailyLinksDetail = ({ w }: WidgetProps = {}) => {
  void w;
  return <DailyLinksWidget />;
};
