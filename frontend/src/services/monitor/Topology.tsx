import { useState } from "react";
import { useWorkspace } from "../../hooks/useWorkspace";
import { dateLabel } from "../fleet/model";
import { active, type Host, type Probe } from "./data";
import { arc, level, loss, positions } from "./paths";
import { readPlan } from "./billing";

const latency = (p: Probe) =>
  p.latencyMs == null
    ? "未连通"
    : p.latencyMs < 0.1
      ? "< 0.1 ms"
      : p.latencyMs.toFixed(1) + " ms";
function PathRow({ host, probe: p }: { host: Host; probe: Probe }) {
  const points = (host.recent ?? []).slice(-30);
  const measurement = p.kind === "icmp" ? "丢包" : "失败";
  return (
    <div className="route-probe" data-tone={level(p)}>
      <div>
        <b>{p.name}</b>
        <small>
          {p.kind.toUpperCase()} · {p.received}/{p.sent}
        </small>
      </div>
      <span aria-label="最近上报">
        {points.map((point, i) => {
          const v = point.probes?.find(
            (q) => q.name === p.name && q.kind === p.kind,
          );
          return (
            <i
              key={i}
              data-tone={v ? level(v) : "quiet"}
              title={
                dateLabel(point.at) +
                " · " +
                (v
                  ? latency(v) +
                    " · " +
                    measurement +
                    " " +
                    loss(v).toFixed(1) +
                    "%"
                  : "无记录")
              }
            />
          );
        })}
      </span>
      <div>
        <b>{latency(p)}</b>
        <small>
          {measurement} {loss(p).toFixed(1)}%
        </small>
      </div>
    </div>
  );
}
export function Quality({ host }: { host: Host }) {
  const probes = host.stats?.probes;
  if (!probes?.length) return null;
  return (
    <div className="route-probes">
      {probes.map((p) => (
        <PathRow key={p.name} host={host} probe={p} />
      ))}
    </div>
  );
}
export function Topology({ hosts }: { hosts: Host[] }) {
  const { workspace, updateTweaks } = useWorkspace();
  const plans = workspace.preferences.tweaks.monitorPlans ?? {};
  const [choice, select] = useState("");
  const [editing, edit] = useState("");
  const [scale, zoom] = useState(1);
  const markers = positions(hosts, plans);
  const current =
    hosts.find((h) => h.id === choice) ?? markers[0]?.h ?? hosts[0];
  if (!current) return null;
  const origin = markers.find((m) => m.h.id === current.id);
  const factor = origin ? scale : 1;
  const offset = (n: number) =>
    Math.min(0, Math.max(100 - 100 * factor, 50 - n * factor));
  const left = offset((origin?.x ?? 0) / 7.2),
    top = offset((origin?.y ?? 0) / 3.6);
  const plan = readPlan(plans[current.id]);
  const save = (lat?: number, lon?: number) => {
    updateTweaks({
      monitorPlans: { ...plans, [current.id]: { ...plan, lat, lon } },
    });
    edit("");
  };
  const pick = (id: string) => {
    select(id);
    edit("");
  };
  return (
    <article className="mon-card route-card">
      <div className="mon-row">
        <strong>节点分布</strong>
        <small>
          {markers.length} / {hosts.length} 已定位
        </small>
        <select
          aria-label="来源节点"
          value={current.id}
          onChange={(e) => pick(e.target.value)}
        >
          {hosts.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      </div>
      <div className="route-body">
        <div className="route-world">
          <div
            className="route-layer"
            style={{
              width: factor * 100 + "%",
              height: factor * 100 + "%",
              left: left + "%",
              top: top + "%",
            }}
          >
            <svg viewBox="0 0 720 360" aria-hidden="true">
              {origin &&
                current.stats?.probes?.map((p) => {
                  const matches = markers.filter((m) => m.h.name === p.name);
                  if (matches.length !== 1 || matches[0] === origin)
                    return null;
                  return (
                    <path
                      key={p.name}
                      data-tone={active(current) ? level(p) : "quiet"}
                      d={arc(origin.coords, matches[0].coords)}
                      stroke="var(--tone)"
                      fill="none"
                      strokeWidth={2.5 / factor}
                      strokeDasharray={
                        p.received === 0
                          ? 6 / factor + " " + 5 / factor
                          : undefined
                      }
                    />
                  );
                })}
            </svg>
            {markers.map(({ h, x, y }) => (
              <button
                type="button"
                className="route-pin"
                key={h.id}
                tabIndex={
                  left + (factor * x) / 7.2 < 0 ||
                  left + (factor * x) / 7.2 > 100 ||
                  top + (factor * y) / 3.6 < 0 ||
                  top + (factor * y) / 3.6 > 100
                    ? -1
                    : 0
                }
                style={{ left: x / 7.2 + "%", top: y / 3.6 + "%" }}
                title={h.name}
                aria-label={"定位 " + h.name}
                aria-pressed={current === h}
                data-tone={active(h) ? "ok" : "quiet"}
                onClick={() => pick(h.id)}
              />
            ))}
          </div>
          {origin && (
            <div className="route-scale">
              <button
                type="button"
                aria-label="缩小地图"
                disabled={factor === 1}
                onClick={() => zoom(factor / 2)}
              >
                −
              </button>
              <button
                type="button"
                aria-label="全球视图"
                onClick={() => zoom(1)}
              >
                {factor}×
              </button>
              <button
                type="button"
                aria-label="放大地图"
                disabled={factor === 8}
                onClick={() => zoom(factor * 2)}
              >
                ＋
              </button>
            </div>
          )}
        </div>
        <div className="route-side">
          <div className="mon-row">
            <strong>{current.name}</strong>
            <button
              type="button"
              onClick={() => edit(editing === current.id ? "" : current.id)}
            >
              {editing === current.id ? "取消" : "设置位置"}
            </button>
          </div>
          {editing === current.id ? (
            <form
              key={current.id}
              className="meter-form"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                save(Number(data.get("lat")), Number(data.get("lon")));
              }}
            >
              <label>
                纬度
                <input
                  name="lat"
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  required
                  defaultValue={origin?.coords.lat}
                />
              </label>
              <label>
                经度
                <input
                  name="lon"
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  required
                  defaultValue={origin?.coords.lon}
                />
              </label>
              <div>
                <button type="button" onClick={() => save()}>
                  恢复上报位置
                </button>
                <button type="submit">保存位置</button>
              </div>
            </form>
          ) : (
            <>
              <small>
                {origin
                  ? origin.coords.lat.toFixed(2) +
                    "°, " +
                    origin.coords.lon.toFixed(2) +
                    "°"
                  : "未配置坐标"}{" "}
                · {dateLabel(current.lastSeen)}
                {!active(current) && " · 非实时"}
              </small>
              {current.stats?.probes?.length ? (
                <Quality host={current} />
              ) : (
                <p>
                  采集器尚未上报链路数据。启用 TCP 或 ICMP
                  目标后可查看时延和连通情况。
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
