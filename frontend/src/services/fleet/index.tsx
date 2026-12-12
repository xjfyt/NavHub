import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiError, request } from "../../api";
import { Modal, ModalClose } from "../../components/Modal";
import { confirmDialog } from "../../components/Dialogs";
import { Icon } from "../../components/Icon";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import { friendlyUiError } from "../../widgets/widgetErrors";
import {
  chart,
  states,
  eventLabels,
  metrics,
  dateLabel,
  needsAttention,
  type Kind,
  type Device,
  type Summary,
  type Point,
  type Metric,
} from "./model";
import "./fleet.css";

const root = "/api/admin/fleet";
const load = () => request<Summary>(root);
const issue = (url: string, body?: object) =>
  request<{ id: string; token: string }>(url, {
    method: "POST",
    body: JSON.stringify(body),
  });
const keys = Object.keys(metrics) as Metric[];

function ResourceHistory({ device, now }: { device: Device; now: number }) {
  const [points, setPoints] = useState<Point[]>([]);
  const [error, fail] = useState(false);
  const [metric, select] = useState<Metric>("cpu");
  const url =
    root + "/" + device.id + "/history?until=" + (device.lastSeen ?? 0);
  const query = useCallback(() => request<Point[]>(url), [url]);
  const { reload, loading } = useAdminLoader(
    query,
    (p) => {
      setPoints(p);
      fail(false);
    },
    () => fail(true),
  );
  const data = chart(points, metric, now);
  return (
    <>
      <div className="fleet-metrics">
        {keys.map((m) => {
          const value = device[m];
          return (
            <button
              key={m}
              aria-pressed={m === metric}
              onClick={() => select(m)}
            >
              <span>{metrics[m]}</span>
              <strong
                className={
                  value != null && value >= device.threshold ? "fleet-bad" : ""
                }
              >
                {value == null ? "—" : value.toFixed(1) + "%"}
              </strong>
              <span className="fleet-track">
                <i style={{ width: (value ?? 0) + "%" }} />
              </span>
            </button>
          );
        })}
      </div>
      <div className="fleet-row">
        <b>{metrics[metric]} · 24 小时</b>
        <span>每 15 分钟平均值</span>
      </div>
      {error ? (
        <button onClick={reload}>读取失败，重试</button>
      ) : !data.length ? (
        <p>{loading ? "加载中…" : "暂无采样"}</p>
      ) : (
        <>
          <svg
            className="fleet-chart"
            viewBox="0 0 600 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={metrics[metric] + " 24 小时趋势"}
          >
            {[6, 50, 94].map((y) => (
              <path
                key={y}
                d={"M0 " + y + "h600"}
                stroke="var(--admin-border)"
              />
            ))}
            <path
              d={"M0 " + (94 - device.threshold * 0.88) + "h600"}
              stroke="var(--admin-danger)"
              strokeDasharray="4 5"
            />
            <path
              d={data.map((p) => p.line + p.x + " " + p.y).join(" ")}
              stroke="var(--accent)"
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
              fill="none"
            />
            {data.map((p) => (
              <circle key={p.at} cx={p.x} cy={p.y} r={2.6} fill="var(--accent)">
                <title>
                  {dateLabel(p.at)} · {p.value.toFixed(1)}%
                </title>
              </circle>
            ))}
          </svg>
          <div className="fleet-row">
            <span>24 小时前</span>
            <span>阈值 {device.threshold}%</span>
            <span>现在</span>
          </div>
        </>
      )}
    </>
  );
}

function Enrollment({
  initialKind,
  busy,
  onCreate,
  onClose,
}: {
  busy: boolean;
  initialKind: Kind;
  onCreate: (data: object, kind: Kind) => void;
  onClose: () => void;
}) {
  const [kind, choose] = useState<Kind>(initialKind);
  return (
    <Modal
      title="添加监控"
      overlayClassName="fleet-overlay"
      className="fleet-panel fleet-form"
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <h3>添加监控</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          onCreate(
            {
              kind,
              name: form.get("name"),
              deadlineSecs: Number(form.get("minutes")) * 60,
              threshold: Number(form.get("threshold") ?? 90),
            },
            kind,
          );
        }}
      >
        <label>
          类型
          <select value={kind} onChange={(e) => choose(e.target.value as Kind)}>
            <option value="host">主机资源</option>
            <option value="backup">备份心跳</option>
          </select>
        </label>
        <label>
          监控名称
          <input
            name="name"
            data-initial-focus
            required
            maxLength={64}
            placeholder={kind === "host" ? "家庭服务器" : "数据库每日备份"}
          />
        </label>
        <label>
          心跳超时（分钟）
          <input
            key={kind}
            type="number"
            name="minutes"
            min="1"
            max="44640"
            required
            defaultValue={kind === "host" ? 3 : 1500}
          />
        </label>
        {kind === "host" && (
          <label>
            资源预警阈值（%）
            <input
              type="number"
              name="threshold"
              min="1"
              max="100"
              required
              defaultValue="90"
            />
          </label>
        )}
        <footer>
          <ModalClose disabled={busy}>取消</ModalClose>
          <button className="fleet-main" disabled={busy}>
            生成令牌
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function Credentials({
  token,
  kind,
  onClose,
}: {
  token: string;
  kind: Kind;
  onClose: () => void;
}) {
  const [visible, toggle] = useState(false);
  return (
    <Modal
      title="接入令牌"
      overlayClassName="fleet-overlay"
      className="fleet-panel fleet-form"
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <h3>接入令牌</h3>
      <p>令牌只显示一次。请保存在仅运行账号可读的文件中，丢失后可轮换。</p>
      <label>
        设备令牌
        <input
          readOnly
          type={visible ? "text" : "password"}
          autoComplete="off"
          value={token}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <div className="fleet-actions">
        <button onClick={() => toggle(!visible)}>
          {visible ? "隐藏" : "显示"}
        </button>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(token);
              toast.success("已复制令牌");
            } catch {
              toast.error("请手动复制令牌");
            }
          }}
        >
          复制令牌
        </button>
      </div>
      <p>在目标设备安装 navhub-agent，设置地址和令牌文件路径。</p>
      <pre>
        {"export NAVHUB_URL=" +
          window.location.origin +
          "\nexport NAVHUB_AGENT_TOKEN_FILE=/etc/navhub/token\nnavhub-agent " +
          (kind === "host" ? "run" : "backup-ok")}
      </pre>
      {kind === "backup" && (
        <p>只在备份成功后调用 backup-ok，失败时调用 backup-failed。</p>
      )}
      <footer>
        <ModalClose className="fleet-main">已保存</ModalClose>
      </footer>
    </Modal>
  );
}

export default function Fleet() {
  const [data, set] = useState<Summary | null>(null);
  const [selected, select] = useState("");
  const [adding, add] = useState<Kind | null>(null);
  const [credentials, show] = useState<{ token: string; kind: Kind } | null>(
    null,
  );
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [now, tick] = useState(() => Date.now() / 1000);
  const { reload, loading } = useAdminLoader(
    load,
    (summary) => {
      set(summary);
      tick(Date.now() / 1000);
      fail("");
    },
    (e) => {
      set(null);
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        show(null);
        add(null);
      }
      fail(friendlyUiError(e, "无法读取设备状态"));
    },
  );
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) reload();
    };
    const interval = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);
  async function mutate(change: () => Promise<void>) {
    if (busy) return;
    lock(true);
    try {
      await change();
      reload();
    } catch (e) {
      toast.error(friendlyUiError(e, "操作失败，请重试"));
    } finally {
      lock(false);
    }
  }
  const devices = data?.devices ?? [];
  const current = devices.find((d) => d.id === selected) ?? devices[0];
  const muted = !!current?.mutedUntil && current.mutedUntil > now;
  const url = root + "/" + current?.id;
  return (
    <div className="fleet">
      <div className="fleet-bounds">
        <div className="fleet-body">
          <div className="fleet-row">
            <h2>设备与事件</h2>
            <div className="fleet-actions">
              <button disabled={loading} onClick={reload} aria-label="刷新设备">
                <Icon name="refresh" size={16} />
              </button>
              <button className="fleet-main" onClick={() => add("host")}>
                <Icon name="plus" size={16} />
                添加监控
              </button>
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
          {!data && loading && <p>正在加载…</p>}
          {data && !current && (
            <section className="fleet-start">
              <button
                className="fleet-start-card"
                onClick={() => add("host")}
                type="button"
              >
                <span className="fleet-art" aria-hidden="true">
                  <span className="fleet-art-stack">
                    <i />
                    <i />
                    <i />
                  </span>
                </span>
                <strong>主机资源</strong>
                <span>
                  通过 Agent 采集 CPU、内存和磁盘用量，查看 24
                  小时趋势与阈值告警。
                </span>
                <b>
                  接入主机 <Icon name="arrow-right" size={16} />
                </b>
              </button>
              <button
                className="fleet-start-card"
                onClick={() => add("backup")}
                type="button"
              >
                <span className="fleet-art" aria-hidden="true">
                  <span className="fleet-art-stack">
                    <i />
                    <i />
                    <i />
                  </span>
                </span>
                <strong>备份心跳</strong>
                <span>
                  跟踪定时任务的执行结果。备份失败、心跳逾期或恢复时，接收站内通知。
                </span>
                <b>
                  关联备份任务 <Icon name="arrow-right" size={16} />
                </b>
              </button>
            </section>
          )}
          {current && (
            <>
              <div className="fleet-summary">
                <b>{devices.length} 项监控</b>
                <span>{devices.filter(needsAttention).length} 项需关注</span>
                <span>
                  {devices.filter((d) => d.state === "waiting").length} 项待接入
                </span>
              </div>
              <div className="fleet-split">
                <section
                  className="fleet-panel fleet-list"
                  aria-label="监控列表"
                >
                  {devices.map((d) => (
                    <button
                      key={d.id}
                      aria-pressed={current.id === d.id}
                      className="fleet-row"
                      onClick={() => select(d.id)}
                    >
                      <span>
                        <b>{d.name}</b>
                        <small>
                          {d.kind === "host" ? "主机" : "备份"} ·{" "}
                          {dateLabel(d.lastSeen)}
                        </small>
                      </span>
                      <span data-status={d.state}>{states[d.state]}</span>
                    </button>
                  ))}
                </section>
                <section className="fleet-panel" aria-label="设备详情">
                  <div className="fleet-row">
                    <h3>{current.name}</h3>
                    <b data-status={current.state}>{states[current.state]}</b>
                  </div>
                  <p>
                    最近上报 {dateLabel(current.lastSeen)} · 超时{" "}
                    {current.deadlineSecs / 60} 分钟
                    {muted && " · 静默至 " + dateLabel(current.mutedUntil)}
                  </p>
                  {current.kind === "host" && (
                    <ResourceHistory
                      key={current.id}
                      device={current}
                      now={now}
                    />
                  )}
                  <footer>
                    <button
                      disabled={busy}
                      onClick={() =>
                        mutate(() =>
                          request<void>(url, {
                            method: "PATCH",
                            body: JSON.stringify({ minutes: muted ? 0 : 60 }),
                          }),
                        )
                      }
                    >
                      {muted ? "取消静默" : "静默 1 小时"}
                    </button>
                    <button
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            "旧令牌将立即失效，需要在设备上替换。",
                            "轮换令牌",
                            { danger: true },
                          )
                        )
                          await mutate(async () => {
                            show({
                              ...(await issue(url + "/rotate")),
                              kind: current.kind,
                            });
                          });
                      }}
                    >
                      轮换令牌
                    </button>
                    <button
                      className="fleet-bad"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          await confirmDialog(
                            "移除「" +
                              current.name +
                              "」将撤销令牌并清除采样和事件。",
                            "移除监控",
                            { danger: true },
                          )
                        )
                          await mutate(() =>
                            request<void>(url, { method: "DELETE" }),
                          );
                      }}
                    >
                      移除监控
                    </button>
                  </footer>
                </section>
              </div>
              <section className="fleet-panel">
                <div className="fleet-row">
                  <h3>最近事件</h3>
                  <span>最多 50 条</span>
                </div>
                {!data?.events.length ? (
                  <p>暂无事件</p>
                ) : (
                  data.events.map((event) => (
                    <button
                      key={event.id}
                      className="fleet-event"
                      onClick={() => select(event.deviceId)}
                    >
                      <b>{event.name}</b>
                      <span>
                        {eventLabels[event.state]}
                        {event.drives?.length
                          ? " · " + event.drives.join("、")
                          : ""}
                        {event.containers?.length
                          ? " · " + event.containers.join("、")
                          : ""}
                        {event.muted ? " · 已静默" : ""}
                      </span>
                      <span>
                        {dateLabel(event.startedAt)}
                        {event.endedAt ? " 至 " + dateLabel(event.endedAt) : ""}
                      </span>
                      <span data-status={event.endedAt ? "ok" : "failed"}>
                        {event.endedAt ? "已恢复" : "处理中"}
                      </span>
                    </button>
                  ))
                )}
              </section>
            </>
          )}
        </div>
      </div>
      {adding && (
        <Enrollment
          initialKind={adding}
          busy={busy}
          onClose={() => {
            if (!busy) add(null);
          }}
          onCreate={(body, kind) =>
            mutate(async () => {
              const key = await issue(root, body);
              select(key.id);
              add(null);
              show({ token: key.token, kind });
            })
          }
        />
      )}
      {credentials && (
        <Credentials {...credentials} onClose={() => show(null)} />
      )}
    </div>
  );
}
