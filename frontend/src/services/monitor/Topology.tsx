import { useState, useRef } from "react";
import { useWorkspace } from "../../hooks/useWorkspace";
import { dateLabel } from "../fleet/model";
import { active, type Host, type Probe } from "./data";
import {
  probeKey,
  connections,
  level,
  loss,
  positions,
  type Markers,
} from "./paths";
import { readPlan } from "./billing";

export const latency = (p: Probe) =>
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
        <PathRow key={probeKey(p)} host={host} probe={p} />
      ))}
    </div>
  );
}
export function WorldLinks({
  markers,
  all,
  selected,
}: {
  markers: Markers;
  all: Host[];
  selected?: Host;
}) {
  const { workspace } = useWorkspace();
  const lines = connections(
    markers,
    all,
    workspace.preferences.tweaks.monitorPlans,
  );
  return (
    <svg viewBox="0 0 720 360" aria-hidden="true">
      {lines.map(({ source, p, d }) => {
        const live = active(source);
        const focus = !selected || source === selected;
        return (
          <g
            key={source.id + ":" + probeKey(p)}
            data-tone={live ? level(p) : "quiet"}
            opacity={focus ? 1 : 0.4}
            stroke="var(--tone)"
            fill="none"
          >
            <path
              vectorEffect="non-scaling-stroke"
              d={d}
              opacity=".65"
              strokeWidth="1.6"
              strokeDasharray={!live || !p.received ? "5 5" : undefined}
            />
            {live && focus && p.received > 0 && (
              <path
                className="ops-beam"
                vectorEffect="non-scaling-stroke"
                d={d}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray="4 74"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
export function Topology({
  hosts,
  all = hosts,
}: {
  hosts: Host[];
  all?: Host[];
}) {
  const form = useRef<HTMLFormElement>(null);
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
  const save = (
    lat?: number,
    lon?: number,
    destinations = plan.destinations,
  ) => {
    updateTweaks({
      monitorPlans: {
        ...plans,
        [current.id]: { ...plan, lat, lon, destinations },
      },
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
            <WorldLinks markers={markers} all={all} selected={current} />
            {editing === current.id && (
              <div
                className="ops-pick"
                aria-hidden="true"
                onPointerDown={(event) => {
                  if (event.button !== 0 || !form.current) return;
                  const r = event.currentTarget.getBoundingClientRect();
                  const { elements } = form.current;
                  (elements.namedItem("lat") as HTMLInputElement).value = (
                    90 -
                    (180 * (event.clientY - r.top)) / r.height
                  ).toFixed(3);
                  (elements.namedItem("lon") as HTMLInputElement).value = (
                    (360 * (event.clientX - r.left)) / r.width -
                    180
                  ).toFixed(3);
                }}
              />
            )}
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
              ref={form}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const destinations = { ...plan.destinations };
                (current.stats?.probes ?? []).forEach((p) => {
                  const key = probeKey(p);
                  const value = data.get(key);
                  if (value) destinations[key] = String(value);
                  else delete destinations[key];
                });
                save(
                  Number(data.get("lat")),
                  Number(data.get("lon")),
                  destinations,
                );
              }}
            >
              <small className="ops-span">
                点击地图取坐标，或手动输入经纬度。
              </small>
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
              {(current.stats?.probes ?? []).map((p) => {
                const key = probeKey(p);
                const value = plan.destinations?.[key];
                return (
                  <label className="ops-span" key={key}>
                    {p.name} · {p.kind.toUpperCase()} 指向
                    <select name={key} defaultValue={value}>
                      <option value="">自动匹配唯一同名节点</option>
                      <option value="-">外部目标，不连线</option>
                      {value &&
                        value !== "-" &&
                        !all.some((h) => h.id === value) && (
                          <option value={value}>节点已移除</option>
                        )}
                      {all
                        .filter((h) => h !== current)
                        .map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name}
                          </option>
                        ))}
                    </select>
                  </label>
                );
              })}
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
