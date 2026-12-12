import { useState } from "react";
import type { Service, Target } from "../api";
import { ProjectIcon } from "../ProjectIcon";
import { Icon } from "../../components/Icon";
import { dateLabel } from "../fleet/model";
import type { certificates } from "./incidents";
import "./incidents.css";

const filters = {
  all: "全部入口",
  bad: "紧急",
  warn: "待续期",
  ok: "有效",
  quiet: "待确认",
};
export function Certificates({
  rows,
  targets,
  onService,
  onCheck,
}: {
  rows: ReturnType<typeof certificates>;
  targets: Target[];
  onService: (id: string) => void;
  onCheck: (s: Service) => Promise<void>;
}) {
  const [filter, choose] = useState<keyof typeof filters>("all");
  const [checking, check] = useState("");

  const selected = rows.filter((r) => filter === "all" || r.tone === filter);
  if (!rows.length)
    return (
      <div className="mon-empty">
        <Icon name="shield" size={30} />
        <h3>暂无 HTTPS 证书记录</h3>将服务入口绑定到使用 HTTPS
        的检查目标后，这里会显示证书有效期。
      </div>
    );
  return (
    <section className="mon-card ops-panel" aria-label="证书有效期">
      <div className="mon-row">
        <strong>证书有效期</strong>
        <small>按入口统计 · 剩余 14 天和 3 天时提醒</small>
      </div>
      <div className="ops-filters">
        {(Object.keys(filters) as (keyof typeof filters)[]).map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={filter === k}
            onClick={() => choose(k)}
          >
            {filters[k]}{" "}
            <b>
              {k === "all"
                ? rows.length
                : rows.filter((r) => r.tone === k).length}
            </b>
          </button>
        ))}
      </div>
      {selected.map(({ s, scope, sample, target, days, end, tone, status }) => (
        <div className="ops-entry ops-cert" key={s.id + scope} data-tone={tone}>
          <button
            type="button"
            className="ops-name"
            onClick={() => onService(s.id)}
          >
            <ProjectIcon
              service={s}
              targets={targets}
              scope={scope}
              size={34}
              fallback={<Icon name="shield" size={24} />}
            />
            <span>
              <b>{s.name}</b>
              <small>
                {scope === "external" ? "外网" : "内网"} ·{" "}
                {target?.label ?? "目标已移除"}
              </small>
            </span>
          </button>
          <div className="ops-window">
            <b>{status}</b>
            <div title="剩余有效期 · 最长显示 90 天">
              <i
                style={{
                  width:
                    tone === "quiet"
                      ? "0%"
                      : Math.min(100, Math.max(1, ((days ?? 0) * 100) / 90)) +
                        "%",
                }}
              />
            </div>
          </div>
          <div>
            <b>
              {end != null
                ? new Date(end * 1000).toLocaleString("zh-CN", {
                    hour12: false,
                  })
                : "—"}
            </b>
            <small>到期时间 · 本地时区</small>
          </div>
          <div>
            <b>{sample?.checkedAt ? dateLabel(sample.checkedAt) : "—"}</b>
            <small>上次检查</small>
          </div>
          <button
            className="ops-action"
            type="button"
            disabled={!!checking || s.maintenance || !target}
            onClick={async () => {
              check(s.id);
              try {
                await onCheck(s);
              } finally {
                check("");
              }
            }}
          >
            重新检查
          </button>
        </div>
      ))}
      {!selected.length && (
        <p className="ops-placeholder">没有符合条件的证书</p>
      )}
    </section>
  );
}
