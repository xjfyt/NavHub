import { useState } from "react";
import { dateLabel } from "../fleet/model";
import { labels, timeline, type Alert } from "./incidents";

const steps = { startedAt: "发生", acknowledgedAt: "确认", endedAt: "结束" };
const sources = { service: "服务", host: "主机", backup: "备份" };
export function Timeline({ rows }: { rows: Alert[] }) {
  const [id, select] = useState("");
  const [minutes, span] = useState(15);
  const anchor = rows.find((a) => a.id === id) ?? rows[0];
  if (!anchor) return null;
  const events = timeline(rows, anchor, minutes);
  return (
    <section aria-label="关联故障时间线">
      <div className="mon-row ops-window">
        <select
          aria-label="参考告警"
          value={anchor.id}
          onChange={(e) => select(e.target.value)}
        >
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {dateLabel(r.startedAt)} · {r.name} · {labels[r.kind]}
            </option>
          ))}
        </select>
        <select
          aria-label="时间范围"
          value={minutes}
          onChange={(e) => span(Number(e.target.value))}
        >
          {[5, 15, 60, 180].map((t) => (
            <option key={t} value={t}>
              前后 {t} 分钟
            </option>
          ))}
        </select>
        <small>以所选告警发生时刻为准，同期事件仅供排查。</small>
      </div>
      <ol className="ops-timeline">
        {events.map(({ at, step, r, sameSource }) => (
          <li
            key={r.id + step}
            data-tone={
              step === "endedAt"
                ? "ok"
                : step === "acknowledgedAt"
                  ? "quiet"
                  : r.urgent
                    ? "bad"
                    : "warn"
            }
            data-anchor={r.id === anchor.id}
          >
            <time>
              {dateLabel(at)}:
              {String(new Date(at * 1000).getSeconds()).padStart(2, "0")}
            </time>
            <b>{steps[step]}</b>
            <span>
              {r.name} · {labels[r.kind]}
              <small>{[...r.containers, ...r.drives].join("、")}</small>
            </span>
            <small>
              {sources[r.source]} ·{" "}
              {r.id === anchor.id
                ? "参考事件"
                : sameSource
                  ? "同一来源"
                  : "同期事件"}
            </small>
          </li>
        ))}
      </ol>
    </section>
  );
}
