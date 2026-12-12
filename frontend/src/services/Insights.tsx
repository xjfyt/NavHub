import { ProjectIcon } from "./ProjectIcon";
import { useState } from "react";
import type { Directory, Network } from "./api";
import { review, downloadFile } from "./workbench";
import { resolveEndpoint } from "./network";
import { Icon } from "../components/Icon";
import "./Insights.css";

type Findings = ReturnType<typeof review>["findings"];
const levels = {
  all: "全部",
  critical: "紧急",
  warning: "提醒",
  pending: "待确认",
};
type Filter = keyof typeof levels;

function Issues({
  findings,
  directory,
  select,
}: {
  findings: Findings;
  directory: Directory;
  select: (id: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const byId = new Map(directory.items.map((s) => [s.id, s]));
  const counts = { all: findings.length, critical: 0, warning: 0, pending: 0 };
  for (const f of findings) counts[f.level]++;
  // A background refresh may have resolved the last issue of the selected kind.
  const active = counts[filter] ? filter : "all";
  const choices = (Object.keys(levels) as Filter[]).filter((k) => counts[k]);
  return (
    <div>
      <div className="audit-heading">
        <h4>巡检发现</h4>
        {choices.length > 2 && (
          <div role="group" aria-label="按级别筛选" className="audit-filters">
            {choices.map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={k === active}
                onClick={() => setFilter(k)}
              >
                {levels[k]} <span>{counts[k]}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {findings
        .filter((f) => active === "all" || f.level === active)
        .map((f) => (
          <button
            type="button"
            className="audit-item"
            data-severity={f.level}
            key={f.id + f.issue}
            onClick={() => select(f.id)}
          >
            <span className="audit-level">{levels[f.level]}</span>
            <span>
              <strong>
                <ProjectIcon
                  service={byId.get(f.id)}
                  targets={directory.targets}
                />
                {f.name}
              </strong>
              {f.issue}
            </span>
            <span className="audit-advice">{f.next}</span>
            <Icon name="chevron-right" size={16} />
          </button>
        ))}
    </div>
  );
}

export function Insights({
  directory,
  network,
  title,
  select,
}: {
  directory: Directory;
  network: Network;
  title: string;
  select: (id: string) => void;
}) {
  const { items, localHosts } = directory;
  const { findings, healthy, monitored, untracked, maintenance, median } =
    review(items, network, localHosts);
  const headline = !items.length
    ? "空间暂无服务"
    : !monitored
      ? "暂无有效检查"
      : findings.length
        ? "有 " + new Set(findings.map((f) => f.id)).size + " 项服务需要查看"
        : "当前检查正常";
  const stats = [
    ["主入口可用", healthy + " / " + monitored, "activity"],
    ["延迟中位数", median === null ? "—" : median + " ms", "clock"],
    ["维护中", String(maintenance), "tool"],
    ["未绑定目标", String(untracked), "link"],
  ];
  const report = () =>
    downloadFile(
      "navhub-review.txt",
      [
        title + " · " + new Date().toLocaleString(),
        headline,
        ...stats.map(([k, v]) => k + "  " + v),
        ...findings.map((f) => [f.name, f.issue, f.next].join("  ")),
      ].join("\n"),
    );
  return (
    <section className="wb-review audit-review">
      <div className="audit-summary">
        <div className="wb-line">
          <div className="audit-status" role="status">
            <span
              className="audit-symbol"
              data-severity={
                findings[0]?.level ?? (monitored ? "ok" : "pending")
              }
            >
              <Icon
                name={
                  findings.length ? "bell" : monitored ? "check" : "activity"
                }
                size={21}
              />
            </span>
            <div>
              <div className="audit-scope">
                {title} · {items.length} 项服务
              </div>
              <h3>{headline}</h3>
            </div>
          </div>
          <button type="button" className="wb-button" onClick={report}>
            <Icon name="download" size={15} />
            导出摘要
          </button>
        </div>
        <dl className="audit-stats">
          {stats.map(([label, val, icon]) => (
            <div key={label}>
              <dt>
                <Icon name={icon} size={15} />
                {label}
              </dt>
              <dd>{val}</dd>
            </div>
          ))}
        </dl>
      </div>
      {findings.length ? (
        <Issues
          directory={directory}
          key={title}
          findings={findings}
          select={select}
        />
      ) : items.length ? (
        <div>
          <div className="audit-heading">
            <h4>服务明细</h4>
          </div>
          <div className="audit-services">
            {items.map((s) => {
              const sample =
                resolveEndpoint(s, network, localHosts).sample ??
                s.internal ??
                s.external;
              const status = s.maintenance
                ? "维护中"
                : !sample
                  ? "未绑定目标"
                  : "可用";
              return (
                <button
                  key={s.id}
                  type="button"
                  className="audit-item"
                  onClick={() => select(s.id)}
                >
                  <strong>
                    <ProjectIcon service={s} targets={directory.targets} />
                    {s.name}
                  </strong>
                  {sample && !s.maintenance && (
                    <span>
                      {sample.scope === "external" ? "外网" : "内网"}
                      {s.canEdit &&
                        sample.latencyMs != null &&
                        " · " + sample.latencyMs + " ms"}
                    </span>
                  )}
                  <span
                    className="audit-mark"
                    data-severity={sample && !s.maintenance ? "ok" : "pending"}
                  >
                    {status}
                  </span>
                  <Icon name="chevron-right" size={16} />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="audit-empty">
          <Icon name="folder" size={34} stroke={1.45} />
          添加服务并绑定检查目标后，可在这里查看入口状态。
        </div>
      )}
      <details className="audit-method">
        <summary>统计口径</summary>
        <p>
          摘要由浏览器按当前样本生成。分别核对内外网入口，主入口优先采用当前网络的检查结果，缺少时使用已绑定的另一项。延迟仅统计可读的成功样本。导出包含所选空间的全部发现。
        </p>
      </details>
    </section>
  );
}
