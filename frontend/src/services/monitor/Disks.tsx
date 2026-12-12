import { useEffect, useState } from "react";
import { dateLabel } from "../fleet/model";
import { active, bytes, type Host } from "./data";
import "./disks.css";

export type Drive = {
  name: string;
  protocol: "ata" | "scsi" | "nvme" | "unknown";
  sampledAt: number;
  passed?: boolean;
  temperature?: number;
  hours?: number;
  wear?: number;
  criticalWarning?: number;
  mediaErrors?: number;
  spare?: number;
  spareThreshold?: number;
};
type Tone = "ok" | "quiet" | "bad" | "warn";
const protocols = { ata: "ATA", scsi: "SCSI", nvme: "NVMe", unknown: "SMART" };

function status(
  d: Drive,
  online: boolean,
  now: number,
): { tone: Tone; label: string } {
  if (!online || d.sampledAt > now + 60 || now - d.sampledAt > 900)
    return { tone: "quiet", label: "已过期" };
  if (d.passed === false || d.criticalWarning)
    return { tone: "bad", label: "异常" };
  if (d.passed !== true) return { tone: "quiet", label: "未知" };
  if (
    (d.wear ?? 0) >= 100 ||
    (d.mediaErrors ?? 0) > 0 ||
    (d.spare != null && d.spareThreshold != null && d.spare < d.spareThreshold)
  )
    return { tone: "warn", label: "需关注" };
  return { tone: "ok", label: "通过" };
}

function DriveRow({
  d,
  online,
  now,
}: {
  d: Drive;
  online: boolean;
  now: number;
}) {
  const { tone, label } = status(d, online, now);
  const warning = d.criticalWarning;
  return (
    <section className="drive-row" data-tone={tone}>
      <div className="mon-row">
        <span className="drive-chip">{protocols[d.protocol]}</span>
        <strong title={d.name}>{d.name}</strong>
        <span className="mon-pill">{label}</span>
      </div>
      <dl>
        <div>
          <dt>温度</dt>
          <dd>{d.temperature != null ? d.temperature + " °C" : "—"}</dd>
        </div>
        <div>
          <dt>通电时长</dt>
          <dd>
            {d.hours != null ? d.hours.toLocaleString("zh-CN") + " h" : "—"}
          </dd>
        </div>
        {d.protocol === "nvme" && (
          <div>
            <dt>介质错误</dt>
            <dd>{d.mediaErrors?.toLocaleString("zh-CN") ?? "—"}</dd>
          </div>
        )}
      </dl>
      {d.wear != null && (
        <div className="drive-meter">
          <span>耐久度已用</span>
          <meter
            min="0"
            max="100"
            value={Math.min(100, d.wear)}
            aria-label="耐久度已用"
          />
          <b>{d.wear}%</b>
        </div>
      )}
      {d.spare != null && (
        <div className="drive-meter">
          <span>
            备用空间
            {d.spareThreshold != null
              ? " · 阈值 " + d.spareThreshold + "%"
              : ""}
          </span>
          <meter min="0" max="100" value={d.spare} aria-label="备用空间" />
          <b>{d.spare}%</b>
        </div>
      )}
      <div className="drive-result">
        <small>
          SMART {d.passed == null ? "未知" : d.passed ? "通过" : "未通过"}
          {warning != null && warning > 0
            ? " · 严重警告 0x" + warning.toString(16).padStart(2, "0")
            : ""}
        </small>
        <small>{dateLabel(d.sampledAt)}</small>
      </div>
    </section>
  );
}

export function Disks({ hosts }: { hosts: Host[] }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      15000,
    );
    return () => window.clearInterval(timer);
  }, []);
  if (!hosts.length) return <p className="mon-empty">没有匹配的主机</p>;
  const rows = hosts.flatMap((h) =>
    (h.stats?.drives ?? []).map((d) => status(d, active(h), now).tone),
  );
  return (
    <>
      <div className="drive-summary">
        <strong>磁盘健康</strong>
        {rows.length ? (
          <>
            <span>{rows.length} 块磁盘</span>
            {(["bad", "warn", "quiet", "ok"] as const).map((tone) => {
              const total = rows.filter((t) => t === tone).length;
              return (
                total > 0 && (
                  <span className="mon-pill" key={tone} data-tone={tone}>
                    {total}{" "}
                    {
                      {
                        bad: "异常",
                        warn: "需关注",
                        quiet: "未知或过期",
                        ok: "通过",
                      }[tone]
                    }
                  </span>
                )
              );
            })}
          </>
        ) : (
          <span>暂无 SMART 快照。主机上报的卷使用率只反映空间占用。</span>
        )}
      </div>
      <div className="mon-grid drive-grid">
        {hosts.map((h) => (
          <article className="mon-card" key={h.id}>
            <div className="mon-row">
              <svg
                className="drive-mark"
                width="27"
                height="27"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <rect x="3" y="2.5" width="18" height="19" rx="4" />
                <circle cx="12" cy="10" r="4.4" />
                <path d="M12 10l5 5m-10 3h4m4 0h2" strokeLinecap="round" />
              </svg>
              <strong title={h.name}>{h.name}</strong>
              <small>
                {!active(h) ? "非实时 · " : ""}
                {dateLabel(h.lastSeen)}
              </small>
            </div>
            {h.stats?.drives?.length ? (
              h.stats.drives.map((d) => (
                <DriveRow key={d.name} d={d} online={active(h)} now={now} />
              ))
            ) : (
              <div className="drive-empty">
                <b>磁盘健康未知</b>
                <span>未收到有效 SMART 快照</span>
              </div>
            )}
            <footer>
              <span>监控卷使用率</span>
              <b>
                {h.disk == null ? "—" : h.disk + "%"} · 总容量{" "}
                {bytes(h.stats?.diskBytes)}
              </b>
            </footer>
          </article>
        ))}
      </div>
    </>
  );
}
