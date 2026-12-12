import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { request } from "../../api";
import { Icon } from "../../components/Icon";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import type { Service, Target } from "../api";
import { ProjectIcon } from "../ProjectIcon";
import { dateLabel } from "../fleet/model";
import { labels, phase, type Alert } from "./incidents";
import { Timeline } from "./Timeline";
import "./incidents.css";

const phases = {
  open: "待确认",
  seen: "已确认",
  muted: "已静默",
  closed: "已结束",
  all: "全部",
};
const load = () => request<Alert[]>("/api/admin/monitor/alerts");
const source = { host: "主机", backup: "备份", service: "服务" };
export function Alerts({
  updated,
  onDevices,
  onService,
  services,
  targets,
}: {
  updated: unknown;
  onDevices: () => void;
  onService: (id: string) => void;
  services: Service[];
  targets: Target[];
}) {
  const [showTimeline, toggle] = useState(false);
  const [rows, set] = useState<Alert[]>();
  const [error, fail] = useState(false);
  const [filter, choose] = useState<keyof typeof phases>("all");
  const [saving, save] = useState("");
  const { reload } = useAdminLoader(
    load,
    (data) => {
      set(data);
      fail(false);
    },
    () => fail(true),
  );
  // Reuse the foreground-only refresh cadence of the parent dashboard.
  const last = useRef(updated);
  useEffect(() => {
    if (updated !== last.current) {
      last.current = updated;
      reload();
    }
  }, [updated, reload]);
  async function acknowledge(id: string) {
    save(id);
    try {
      await request<void>(
        "/api/admin/monitor/alerts/" + encodeURIComponent(id) + "/ack",
        { method: "POST" },
      );
    } catch {
      toast.error("无法确认告警，请检查最新状态");
    } finally {
      save("");
      reload();
    }
  }
  if (error)
    return (
      <div className="mon-empty" role="alert">
        告警读取失败{" "}
        <button type="button" onClick={reload}>
          重试
        </button>
      </div>
    );
  if (!rows) return <div className="mon-empty">正在读取告警…</div>;
  const selected = rows.filter((r) => filter === "all" || phase(r) === filter);
  return (
    <section className="mon-card ops-panel" aria-label="统一告警">
      <div className="mon-row">
        <strong>统一告警</strong>
        <button
          type="button"
          className="ops-action"
          aria-pressed={showTimeline}
          disabled={!rows.length}
          onClick={() => toggle(!showTimeline)}
        >
          {showTimeline ? "返回列表" : "故障时间线"}
        </button>
        <small>进行中及近 30 天已结束的事件 · 最多 200 条</small>
      </div>
      {showTimeline && rows.length ? (
        <Timeline rows={rows} />
      ) : (
        <>
          <div className="ops-filters">
            {(Object.keys(phases) as (keyof typeof phases)[]).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={filter === k}
                onClick={() => choose(k)}
              >
                {phases[k]}{" "}
                <b>
                  {k === "all"
                    ? rows.length
                    : rows.filter((r) => phase(r) === k).length}
                </b>
              </button>
            ))}
          </div>
          {selected.map((r) => {
            const stage = phase(r);
            const tone =
              stage === "closed"
                ? "ok"
                : stage === "muted"
                  ? "quiet"
                  : r.urgent
                    ? "bad"
                    : "warn";
            const service = services.find((s) => s.id === r.sourceId);
            const hint = [...r.containers, ...r.drives].join("、");
            return (
              <div
                className="ops-entry ops-incident"
                key={r.id}
                data-tone={tone}
              >
                <button
                  type="button"
                  className="ops-name"
                  onClick={() =>
                    r.source === "service" ? onService(r.sourceId) : onDevices()
                  }
                >
                  <ProjectIcon
                    service={service}
                    name={r.name}
                    targets={targets}
                    size={34}
                    fallback={
                      <Icon
                        name={r.source === "service" ? "activity" : "cloud"}
                        size={23}
                      />
                    }
                  />
                  <span>
                    <b>{r.name}</b>
                    <small>{source[r.source]}</small>
                  </span>
                </button>
                <div>
                  <b>{labels[r.kind]}</b>
                  <small title={hint}>
                    {hint ||
                      (stage === "closed"
                        ? "事件已结束"
                        : r.urgent
                          ? "紧急"
                          : "提醒")}
                  </small>
                </div>
                <div>
                  <b>{dateLabel(r.startedAt)}</b>
                  <small>
                    {r.endedAt
                      ? "结束于 " + dateLabel(r.endedAt)
                      : r.acknowledgedAt
                        ? "确认于 " + dateLabel(r.acknowledgedAt)
                        : "发生时间"}
                  </small>
                </div>
                <span className="mon-pill">{phases[stage]}</span>
                {stage === "open" ? (
                  <button
                    type="button"
                    className="ops-action"
                    aria-label={"确认告警 " + r.name + " " + labels[r.kind]}
                    disabled={!!saving}
                    onClick={() => acknowledge(r.id)}
                  >
                    确认
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
          {!selected.length && (
            <p className="ops-placeholder">
              暂无{filter === "all" ? "" : phases[filter]}告警
            </p>
          )}
        </>
      )}
    </section>
  );
}
