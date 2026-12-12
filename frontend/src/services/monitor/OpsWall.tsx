import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Modal, ModalClose } from "../../components/Modal";
import { useWorkspace } from "../../hooks/useWorkspace";
import type { Service } from "../api";
import { dateLabel, states, eventLabels, type Incident } from "../fleet/model";
import { active, bytes, total, type Host } from "./data";
import { positions, level, loss } from "./paths";
import { WorldLinks, latency } from "./Topology";
import { Traffic } from "./Traffic";

function Geography({ hosts }: { hosts: Host[] }) {
  const { workspace } = useWorkspace();
  const markers = positions(hosts, workspace.preferences.tweaks.monitorPlans);
  const probes = hosts
    .filter(active)
    .flatMap((h) => (h.stats?.probes ?? []).map((p) => ({ h, p })))
    .sort(
      (a, b) =>
        loss(b.p) - loss(a.p) || (b.p.latencyMs ?? 0) - (a.p.latencyMs ?? 0),
    );
  return (
    <div className="ops-split">
      <div>
        <h3>
          节点分布{" "}
          <small>
            {markers.length} / {hosts.length} 已定位
          </small>
        </h3>
        <div className="route-world">
          <div className="route-layer">
            <WorldLinks markers={markers} all={hosts} />
            {markers.map(({ h, x, y }) => (
              <i
                className="route-pin"
                data-tone={active(h) ? "ok" : "quiet"}
                key={h.id}
                title={h.name}
                style={{ left: x / 7.2 + "%", top: y / 3.6 + "%" }}
              >
                {markers.length <= 8 &&
                  !markers.some(
                    (m) =>
                      m.h.id !== h.id &&
                      Math.abs(m.x - x) < 125 &&
                      Math.abs(m.y - y) < 42,
                  ) && (
                    <span
                      style={{
                        left: x < 65 ? "0" : undefined,
                        right: x > 655 ? "0" : undefined,
                        bottom: y > 305 ? "17px" : undefined,
                        top: y <= 305 ? "17px" : undefined,
                        transform:
                          x >= 65 && x <= 655 ? "translateX(-50%)" : undefined,
                      }}
                    >
                      {h.name}
                    </span>
                  )}
              </i>
            ))}
          </div>
        </div>
        {!markers.length && <small>可在网络页为主机设置位置。</small>}
      </div>
      <div>
        <h3>
          拨测质量 <small>按失败率、时延降序</small>
        </h3>
        {probes.map(({ h, p }) => (
          <div
            key={h.id + p.kind + p.name}
            className="ops-reading"
            data-tone={level(p)}
          >
            <span>
              {h.name}
              <small>
                {p.kind.toUpperCase()} · {p.name}
              </small>
            </span>
            <b>{latency(p)}</b>
            <span>
              {loss(p).toFixed(1)}%
              <small>{p.kind === "icmp" ? "丢包" : "失败"}</small>
            </span>
          </div>
        ))}
        {!probes.length && <small>暂无在线节点拨测</small>}
      </div>
    </div>
  );
}

function Resources({ hosts }: { hosts: Host[] }) {
  return (
    <div className="ops-resources">
      {hosts.map((h) => (
        <article className="mon-card" key={h.id}>
          <div className="mon-row">
            <strong>{h.name}</strong>
            <span
              className="mon-pill"
              data-tone={
                h.state === "ok"
                  ? "ok"
                  : h.state === "waiting"
                    ? "quiet"
                    : h.state === "warning"
                      ? "warn"
                      : "bad"
              }
            >
              {states[h.state]}
            </span>
          </div>
          <div className="ops-metrics">
            {(["cpu", "memory", "disk"] as const).map((k, i) => {
              const value = active(h) ? h[k] : null;
              return (
                <div
                  key={k}
                  data-tone={value != null && value >= h.threshold ? "bad" : k}
                >
                  <small>{["CPU", "内存", "磁盘"][i]}</small>{" "}
                  <b>{value == null ? "—" : value.toFixed(1) + "%"}</b>
                  <i>
                    <b style={{ width: (value ?? 0) + "%" }} />
                  </i>
                </div>
              );
            })}
          </div>
          <Traffic host={h} large />
          <footer>
            最后上报 <time>{dateLabel(h.lastSeen)}</time>
          </footer>
        </article>
      ))}
      {!hosts.length && <small>暂无主机</small>}
    </div>
  );
}
function ServiceHealth({
  services,
  events,
}: {
  services: Service[];
  events: Incident[];
}) {
  const rows = services.flatMap((s) =>
    [s.external, s.internal].flatMap((p) => (p ? [{ s, p }] : [])),
  );
  const rank = { down: 4, slow: 3, stale: 2, unknown: 1, up: 0 };
  rows.sort(
    (a, b) =>
      Number(a.s.maintenance) - Number(b.s.maintenance) ||
      rank[b.p.state] - rank[a.p.state] ||
      (b.p.latencyMs ?? 0) - (a.p.latencyMs ?? 0),
  );
  return (
    <div className="ops-split">
      <div>
        <h3>
          服务检查 <small>最近一次结果 · 异常优先</small>
        </h3>
        {rows.map(({ s, p }) => (
          <div
            className="ops-reading"
            key={s.id + p.scope}
            data-tone={
              s.maintenance
                ? "quiet"
                : {
                    up: "ok",
                    slow: "warn",
                    stale: "quiet",
                    unknown: "quiet",
                    down: "bad",
                  }[p.state]
            }
          >
            <span>
              {s.name}
              <small>
                {p.scope === "external" ? "外网" : "内网"} ·{" "}
                {dateLabel(p.checkedAt)}
              </small>
            </span>
            <span>
              {s.maintenance ||
              p.latencyMs == null ||
              !["up", "slow"].includes(p.state)
                ? "—"
                : p.latencyMs + " ms"}
            </span>
            <b>
              {s.maintenance
                ? "维护中"
                : {
                    up: "正常",
                    slow: "缓慢",
                    stale: "过期",
                    unknown: "未知",
                    down: "不可用",
                  }[p.state]}
            </b>
          </div>
        ))}
        {!rows.length && <small>暂无服务检查</small>}
      </div>
      <div>
        <h3>设备事件</h3>
        {events.map((e) => (
          <div
            className="ops-reading"
            key={e.id}
            data-tone={e.endedAt ? "ok" : e.muted ? "quiet" : "warn"}
          >
            <span>
              {e.name}
              <small>
                {eventLabels[e.state]} · {dateLabel(e.startedAt)}
              </small>
            </span>
            <b>{e.endedAt ? "已结束" : e.muted ? "静默中" : "进行中"}</b>
          </div>
        ))}
        {!events.length && <small>暂无设备事件</small>}
      </div>
    </div>
  );
}

export function OpsWall({
  hosts,
  events,
  services,
  now,
  error,
  close,
}: {
  hosts: Host[];
  events: Incident[];
  services: Service[];
  now: number;
  error: boolean;
  close: () => void;
}) {
  const [index, set] = useState(0);
  const [play, toggle] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [full, fullscreen] = useState(false);
  const [fallback, denied] = useState(false);
  const pages = Math.max(1, Math.ceil(hosts.length / 4));
  const last = pages + 1;
  const page = Math.min(index, last);
  useEffect(() => {
    if (!play) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) set((i) => (i >= last ? 0 : i + 1));
    }, 15000);
    return () => window.clearInterval(timer);
  }, [play, last]);
  useEffect(() => {
    const sync = () =>
      fullscreen(!!document.fullscreenElement?.classList.contains("ops-wall"));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const online = hosts.filter(active);
  const containers = online.flatMap((h) => h.stats?.docker ?? []);
  const metrics = [
    ["在线主机", online.length + " / " + hosts.length],
    [
      "运行容器",
      online.some((h) => h.stats?.docker)
        ? containers.filter((c) => c.state === "running").length +
          " / " +
          containers.length
        : "—",
    ],
    ["下行合计", bytes(total(hosts, "rxBps"), true)],
    ["上行合计", bytes(total(hosts, "txBps"), true)],
  ];
  return createPortal(
    <Modal
      title="运维大屏"
      className="mon-root ops-wall"
      renderOverlay={false}
      onClose={close}
    >
      <header>
        <div>
          <strong>NavHub · 运维大屏</strong>
          <small>
            {import.meta.env.MODE === "demo" ? "模拟数据" : "设备刷新"} ·{" "}
            {new Date(now * 1000).toLocaleTimeString("zh-CN")}
          </small>
        </div>
        {["网络全景", "主机资源", "服务与事件"].map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={i === (page === 0 ? 0 : page === last ? 2 : 1)}
            onClick={() => {
              toggle(false);
              set(i === 2 ? last : i);
            }}
          >
            {name}
          </button>
        ))}
        <button type="button" onClick={() => toggle(!play)}>
          {play ? "暂停轮播" : "开始轮播"}
        </button>
        {document.fullscreenEnabled && !fallback && (
          <button
            type="button"
            onClick={async (e) => {
              try {
                if (full) await document.exitFullscreen();
                else
                  await e.currentTarget
                    .closest(".ops-wall")
                    ?.requestFullscreen();
              } catch {
                denied(true);
              }
            }}
          >
            {full ? "退出全屏" : "全屏"}
          </button>
        )}
        {fallback && <small>浏览器未允许全屏</small>}
        <ModalClose aria-label="关闭运维大屏">关闭</ModalClose>
      </header>
      {error ? (
        <p role="alert">设备数据暂时不可用，正在等待下一次刷新。</p>
      ) : (
        <>
          <div className="ops-stats">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{value}</b>
              </div>
            ))}
          </div>
          <div className="ops-scene" key={page}>
            {page === 0 ? (
              <Geography hosts={hosts} />
            ) : page === last ? (
              <ServiceHealth services={services} events={events} />
            ) : (
              <>
                {pages > 1 && (
                  <div className="mon-row">
                    <button
                      type="button"
                      onClick={() => {
                        toggle(false);
                        set(page === 1 ? pages : page - 1);
                      }}
                    >
                      上一组
                    </button>
                    {page} / {pages}
                    <button
                      type="button"
                      onClick={() => {
                        toggle(false);
                        set(page === pages ? 1 : page + 1);
                      }}
                    >
                      下一组
                    </button>
                  </div>
                )}
                <Resources hosts={hosts.slice((page - 1) * 4, page * 4)} />
              </>
            )}
          </div>
        </>
      )}
    </Modal>,
    document.body,
  );
}
