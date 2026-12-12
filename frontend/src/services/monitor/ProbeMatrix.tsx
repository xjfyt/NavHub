import { useState } from "react";
import { useWorkspace } from "../../hooks/useWorkspace";
import { dateLabel } from "../fleet/model";
import { active, type Host } from "./data";
import { comparisons, level, loss } from "./paths";
import { latency } from "./Topology";
import { readPlan } from "./billing";

export function ProbeMatrix({ hosts }: { hosts: Host[] }) {
  const { workspace } = useWorkspace();
  const [target, setTarget] = useState("");
  const groups = comparisons(hosts);
  const group = groups.find(([k]) => k === target) ?? groups[0];
  if (!group) return null;
  const [key, rows] = group;
  const live = rows.filter(({ h }) => active(h));
  const max = Math.max(1, ...live.map(({ p }) => p.latencyMs ?? 0));
  return (
    <article className="mon-card route-card ops-matrix">
      <div className="mon-row">
        <strong>多地域拨测</strong>
        <small>
          {live.length} 个实时来源 ·{" "}
          {rows[0].p.kind === "icmp" ? "丢包" : "失败"}率按各自采样窗口统计
        </small>
        <select
          value={key}
          aria-label="拨测目标"
          onChange={(e) => setTarget(e.target.value)}
        >
          {groups.map(([k, g]) => (
            <option key={k} value={k}>
              {g[0].p.name} · {g[0].p.kind.toUpperCase()} ({g.length})
            </option>
          ))}
        </select>
      </div>
      {rows.map(({ h, p }) => {
        const region = readPlan(
          workspace.preferences.tweaks.monitorPlans?.[h.id],
        ).region;
        return (
          <div
            key={h.id}
            className="ops-lane"
            data-tone={active(h) ? level(p) : "quiet"}
          >
            <span>
              {h.name}
              <small>{region || dateLabel(h.lastSeen)}</small>
            </span>
            <i>
              <b
                style={{
                  width:
                    (active(h) ? (100 * (p.latencyMs ?? 0)) / max : 0) + "%",
                }}
              />
            </i>
            <b>{active(h) ? latency(p) : "非实时"}</b>
            <span>
              {active(h) ? loss(p).toFixed(1) + "%" : "—"}
              <small>
                {active(h) ? p.received + "/" + p.sent : dateLabel(h.lastSeen)}
              </small>
            </span>
          </div>
        );
      })}
      {rows.length === 1 && (
        <small>
          在其他节点启用同名、同协议且指向相同地址的拨测，即可对比。
        </small>
      )}
    </article>
  );
}
