import { ProjectIcon } from "../ProjectIcon";
import { useEffect, useState } from "react";
import { request } from "../../api";
import { Icon } from "../../components/Icon";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import type { Service, Target } from "../api";
import { dateLabel, states, metrics, type Metric } from "../fleet/model";
import { Traffic } from "./Traffic";
import { active, bytes, health, total, uptime, type Host } from "./data";
import { Containers } from "./Containers";
import { useWorkspace } from "../../hooks/useWorkspace";
import { Board } from "./Board";
import { Quality, Topology } from "./Topology";
import { Trends } from "./Trends";
import { Disks } from "./Disks";
import { Alerts } from "./Alerts";
import { certificates } from "./incidents";
import { Certificates } from "./Certificates";
import { Usage } from "./Usage";
import type { Incident } from "../fleet/model";
import Assets from "../Assets";
import { OpsWall } from "./OpsWall";
import { ProbeMatrix } from "./ProbeMatrix";
import "./monitor.css";
import "./extensions.css";
import "./operations.css";

const load = () =>
  request<{ devices: Host[]; events?: Incident[] }>("/api/admin/fleet");
const tabs = [
  "服务器",
  "Docker",
  "网络",
  "流量",
  "磁盘",
  "趋势",
  "证书",
  "域名与镜像",
  "告警",
  "看板",
] as const;
type Tab = (typeof tabs)[number];
const keys = Object.keys(metrics) as Metric[];
const badge = {
  waiting: "quiet",
  warning: "warn",
  overdue: "bad",
  ok: "ok",
  failed: "bad",
};
function ServerMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <rect x="3" y="3" width="18" height="7" rx="2" />
      <rect x="3" y="14" width="18" height="7" rx="2" />
      <path strokeLinecap="round" d="M7 6.5h1m-1 11h1m7-11h2m-2 11h2" />
    </svg>
  );
}
function Ring({ host: h, metric: k }: { host: Host; metric: Metric }) {
  const value = h[k];
  const color =
    value == null
      ? "quiet"
      : value >= h.threshold
        ? "bad"
        : value >= Math.min(h.threshold * 0.85, 75)
          ? "warn"
          : k;
  const info =
    k === "cpu"
      ? "负载 " + (h.stats?.load1?.toFixed(2) ?? "—")
      : bytes(k === "memory" ? h.stats?.memoryBytes : h.stats?.diskBytes);
  return (
    <div className="mon-ring" data-tone={color}>
      <span>
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r="20"
            fill="none"
            stroke="var(--mon-track)"
            strokeWidth="4"
          />
          {value != null && value > 0 && (
            <circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke="var(--tone)"
              strokeWidth="4"
              pathLength="100"
              strokeDasharray={value + " 100"}
              strokeLinecap="round"
              transform="rotate(-90 24 24)"
            />
          )}
        </svg>
        <b>{value == null ? "—" : Math.round(value) + "%"}</b>
      </span>
      <div>
        <strong>{metrics[k]}</strong>
        <small>{info}</small>
      </div>
    </div>
  );
}
function Header({ host: h }: { host: Host }) {
  return (
    <div className="mon-server">
      <span className="mon-symbol">
        <ServerMark />
      </span>
      <strong title={h.name}>{h.name}</strong>
      <span className="mon-pill" data-tone={badge[h.state]}>
        {h.state === "ok" ? "在线" : states[h.state]}
      </span>
    </div>
  );
}
function HostCard({ host: h, details }: { host: Host; details: () => void }) {
  const s = h.stats,
    docker = s?.docker;
  const running = docker?.filter((c) => c.state === "running").length;
  return (
    <article className="mon-card">
      <Header host={h} />
      <div className="mon-rings">
        {keys.map((k) => (
          <Ring host={h} metric={k} key={k} />
        ))}
      </div>
      <Traffic host={h} />
      <div className="mon-io">
        <div>
          磁盘读取<b>{bytes(s?.readBps, true)}</b>
        </div>
        <div>
          磁盘写入<b>{bytes(s?.writeBps, true)}</b>
        </div>
        <div>
          运行时间<b>{uptime(s?.uptimeSecs)}</b>
        </div>
      </div>
      <button
        type="button"
        className="mon-dock"
        onClick={details}
        disabled={!docker?.length}
      >
        <b>Docker</b>
        <span aria-hidden="true">
          {docker?.slice(0, 32).map((c) => (
            <i
              key={c.name}
              title={c.name + " · " + health(c).label}
              data-tone={health(c).color}
            />
          ))}
        </span>
        {docker ? running + " / " + docker.length + " 运行" : "未上报"}
        <Icon name="chevron-right" size={14} />
      </button>
      <footer>
        最后上报<time>{dateLabel(h.lastSeen)}</time>
      </footer>
    </article>
  );
}
function Checks({
  services,
  targets,
  select,
}: {
  services: Service[];
  targets: Target[];
  select: (id: string) => void;
}) {
  const rows = services
    .flatMap((s) =>
      [s.external, s.internal].flatMap((p) => (p ? [{ s, p }] : [])),
    )
    .sort((a, b) => (b.p.latencyMs ?? 0) - (a.p.latencyMs ?? 0));
  if (!rows.length) return <p className="mon-empty">暂无服务检查数据</p>;
  const max = Math.max(1, ...rows.map(({ p }) => p.latencyMs ?? 0));
  return (
    <section className="mon-card mon-checks">
      <div className="mon-row">
        <strong>服务响应时间</strong>
        <small>
          {import.meta.env.MODE === "demo"
            ? "最近一次模拟检查"
            : "最近一次检查 · 从 NavHub 发起"}
        </small>
      </div>
      <div>
        {rows.map(({ s, p }) => (
          <button
            type="button"
            key={s.id + p.scope}
            onClick={() => select(s.id)}
            title={s.name + " · " + dateLabel(p.checkedAt) + " " + p.reason}
            data-tone={
              s.maintenance
                ? "quiet"
                : p.state === "up"
                  ? "ok"
                  : p.state === "slow"
                    ? "warn"
                    : p.state === "down"
                      ? "bad"
                      : "quiet"
            }
          >
            <span>
              <ProjectIcon service={s} targets={targets} scope={p.scope} />
              {s.name}
            </span>
            <small>{p.scope === "external" ? "外网" : "内网"}</small>
            <i>
              <b style={{ width: (100 * (p.latencyMs ?? 0)) / max + "%" }} />
            </i>
            <strong>
              {s.maintenance
                ? "维护中"
                : p.state === "down"
                  ? "不可用"
                  : p.state === "stale"
                    ? "已过期"
                    : p.latencyMs == null
                      ? "—"
                      : p.latencyMs + " ms"}
            </strong>
          </button>
        ))}
      </div>
    </section>
  );
}

interface Props {
  services: Service[];
  targets: Target[];
  onCheck: (s: Service) => Promise<void>;
  refreshServices: () => void;
  onDevices: () => void;
  onService: (id: string) => void;
}
export default function Monitor({
  services,
  targets,
  onCheck,
  refreshServices,
  onDevices: showDevices,
  onService,
}: Props) {
  const [now, stamp] = useState(() => Date.now() / 1000);
  const [events, record] = useState<Incident[]>([]);
  const { workspace } = useWorkspace();
  const [hosts, receive] = useState<Host[] | null>(null);
  const [error, fail] = useState(false);
  const { reload, loading } = useAdminLoader(
    load,
    (d) => {
      stamp(Date.now() / 1000);
      record(d.events ?? []);
      receive(d.devices);
      fail(false);
    },
    () => {
      fail(true);
      receive(null);
    },
  );
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) reload();
    };
    const id = window.setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);
  const [tab, choose] = useState<Tab>(
    workspace.preferences.tweaks.monitorBoard?.home === true
      ? "看板"
      : "服务器",
  );
  const [wall, setWall] = useState(false);
  const [input, filter] = useState("");
  const [id, focus] = useState("");
  const list = (hosts ?? []).filter((h) => h.kind === "host");
  const online = list.filter(active);
  const overdue = list.filter((h) => h.state === "overdue").length;
  const sampled = online.filter((h) => h.stats?.docker);
  const docker = sampled.flatMap((h) => h.stats!.docker!);
  const query = input.trim().toLowerCase();
  const visible = list.filter((h) =>
    tab === "Docker"
      ? !id || h.id === id
      : h.name.toLowerCase().includes(query),
  );
  const pick = (t: Tab, host = "") => {
    choose(t);
    filter("");
    focus(host);
  };
  const onDevices =
    import.meta.env.MODE === "demo" ? () => pick("趋势") : showDevices;
  const certs = tab === "证书" ? certificates(services, targets, now) : [];
  const checks =
    tab === "告警"
      ? services
          .filter((s) => !s.maintenance)
          .flatMap((s) => [s.external, s.internal])
          .filter(Boolean)
      : [];
  const summary =
    tab === "证书"
      ? [
          ["HTTPS 入口", String(certs.length), "shield"],
          [
            "紧急续期",
            String(certs.filter((c) => c.tone === "bad").length),
            "bell",
          ],
          [
            "待续期",
            String(certs.filter((c) => c.tone === "warn").length),
            "clock",
          ],
          [
            "待确认",
            String(certs.filter((c) => c.tone === "quiet").length),
            "activity",
          ],
        ]
      : tab === "告警"
        ? [
            [
              "异常入口",
              String(checks.filter((c) => c?.state === "down").length),
              "activity",
            ],
            ["主机逾期", String(overdue), "clock"],
            [
              "异常容器",
              String(docker.filter((c) => health(c).color === "bad").length),
              "grid",
            ],
            [
              "备份异常",
              String(
                hosts?.filter(
                  (h) =>
                    h.kind === "backup" &&
                    (h.state === "failed" || h.state === "overdue"),
                ).length ?? "—",
              ),
              "cloud",
            ],
          ]
        : [
            [
              "在线主机",
              hosts ? online.length + " / " + list.length : "—",
              "cloud",
            ],
            [
              "运行容器",
              sampled.length
                ? docker.filter((c) => c.state === "running").length +
                  " / " +
                  docker.length
                : "—",
              "grid",
            ],
            ["下行合计", bytes(total(list, "rxBps"), true), "download"],
            ["上行合计", bytes(total(list, "txBps"), true), "download"],
          ];
  return (
    <section className="mon-root" aria-label="基础设施监控">
      <div className="mon-banner">
        <svg
          className="mon-wave"
          preserveAspectRatio="none"
          viewBox="0 0 850 100"
          aria-hidden="true"
        >
          {Array.from({ length: 20 }, (_, i) => (
            <path
              key={i}
              d={
                "M0 " +
                (110 + i * 2) +
                "C230 " +
                (58 - i * 2) +
                " 240 " +
                (210 - i * 5) +
                " 443 " +
                (91 - i * 3) +
                " S680 " +
                (200 - i * 10) +
                " 860 " +
                (4 + i * 5)
              }
            />
          ))}
        </svg>
        {summary.map(([label, value, icon]) => (
          <div key={label}>
            <span>
              <Icon
                name={icon}
                size={15}
                className={label === "上行合计" ? "mon-upload" : undefined}
              />
              {label}
            </span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="mon-controls">
        <div>
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => pick(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "Docker" && (
          <select
            aria-label="选择主机"
            value={id}
            onChange={(e) => focus(e.target.value)}
          >
            <option value="">全部主机</option>
            {list.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        )}
        {!["看板", "趋势", "告警", "证书", "域名与镜像"].includes(tab) && (
          <label>
            <Icon name="search" size={15} />
            <input
              type="search"
              aria-label="监控搜索"
              placeholder={
                tab === "Docker"
                  ? "搜索容器或主机"
                  : tab === "网络"
                    ? "搜索主机或服务"
                    : "搜索主机"
              }
              value={input}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
        )}
        <button
          type="button"
          title="刷新监控"
          aria-label="刷新监控"
          disabled={loading}
          onClick={() => {
            reload();
            refreshServices();
          }}
        >
          <Icon name="refresh" size={15} />
        </button>
        <button type="button" onClick={() => setWall(true)} disabled={!hosts}>
          <Icon name="activity" size={15} /> 运维大屏
        </button>
        <button type="button" onClick={onDevices}>
          <Icon name="settings" size={15} />
          {import.meta.env.MODE === "demo" ? "设备趋势" : "管理设备"}
        </button>
      </div>
      {overdue > 0 && tab !== "证书" && (
        <div className="mon-stale" role="status">
          <Icon name="clock" size={14} />
          {overdue} 台主机心跳逾期，保留最后一次采样，已从实时合计中排除。
        </div>
      )}
      {wall && (
        <OpsWall
          hosts={list}
          events={error ? [] : events}
          services={services}
          now={now}
          error={error}
          close={() => setWall(false)}
        />
      )}
      {tab === "域名与镜像" ? (
        <Assets />
      ) : error ? (
        <p role="alert">读取监控失败，请重新刷新。</p>
      ) : !hosts ? (
        <p className="mon-empty">读取监控中…</p>
      ) : tab === "证书" ? (
        <Certificates
          onCheck={onCheck}
          rows={certs}
          targets={targets}
          onService={onService}
        />
      ) : tab === "告警" ? (
        <Alerts
          updated={hosts}
          services={services}
          targets={targets}
          onDevices={onDevices}
          onService={onService}
        />
      ) : tab === "趋势" && hosts.length ? (
        <Trends devices={hosts} />
      ) : !list.length ? (
        <div className="mon-empty">
          <ServerMark />
          <h3>接入第一台主机</h3>
          <p>
            在设备与事件中添加主机，运行采集器后即可查看资源、流量和容器状态。
          </p>
          <button type="button" onClick={onDevices}>
            接入设备
          </button>
        </div>
      ) : tab === "看板" ? (
        <Board
          hosts={list}
          events={events}
          onDevices={onDevices}
          onPick={(id) => pick("Docker", id)}
          checks={
            <Checks targets={targets} services={services} select={onService} />
          }
        />
      ) : tab === "磁盘" ? (
        <Disks hosts={visible} />
      ) : tab === "流量" ? (
        <Usage hosts={visible} />
      ) : tab === "Docker" ? (
        <Containers hosts={visible} query={query} />
      ) : visible.length ? (
        <>
          {tab === "网络" && (
            <>
              <Topology hosts={visible} all={list} />
              <ProbeMatrix hosts={visible} />
            </>
          )}
          <div className={tab === "网络" ? "mon-grid mon-network" : "mon-grid"}>
            {visible.map((h) =>
              tab === "网络" ? (
                <article key={h.id} className="mon-card">
                  <Header host={h} />
                  <Traffic host={h} large />
                  <Quality host={h} />
                </article>
              ) : (
                <HostCard
                  key={h.id}
                  host={h}
                  details={() => pick("Docker", h.id)}
                />
              ),
            )}
          </div>
        </>
      ) : (
        <p className="mon-empty">没有匹配的主机</p>
      )}
      {(tab === "服务器" || tab === "网络") && (
        <Checks
          targets={targets}
          services={services.filter((s) =>
            s.name.toLowerCase().includes(query),
          )}
          select={onService}
        />
      )}
    </section>
  );
}
