import { canUseServices } from "../services/access";
import { ProjectIcon } from "../services/ProjectIcon";
import type { Directory } from "../services/api";
import { useWorkspace } from "../hooks/useWorkspace";
import { useDirectory } from "../services/useDirectory";
import { review, savedNetwork } from "../services/workbench";
import { isPreview, type WidgetProps } from "./types";
import "./serviceWidget.css";

type Counts = ReturnType<typeof review>;
const sample: Counts = {
  healthy: 7,
  monitored: 8,
  maintenance: 1,
  untracked: 0,
  median: 26,
  findings: [
    {
      id: "sample",
      name: "家庭相册",
      level: "critical",
      issue: "外网不可用",
      next: "内网检查正常，先核对外网入口和代理配置。",
    },
  ],
};
type Props = WidgetProps & { expanded?: boolean };

export default function ServiceWidget({ w, expanded }: Props) {
  const { me } = useWorkspace();
  if (isPreview(w) || import.meta.env.MODE === "demo")
    return <Pulse data={sample} expanded={expanded} example />;
  if (!me || me.role === "guest")
    return <div className="svc-pulse">登录后查看服务</div>;
  if (!canUseServices(me))
    return <div className="svc-pulse">暂无服务访问权限</div>;
  return <Live key={me.id} uid={me.id} expanded={expanded} />;
}

function Live({ uid, expanded }: { uid: string; expanded?: boolean }) {
  const { directory, error } = useDirectory();
  if (error || !directory)
    return (
      <div className="svc-pulse">
        {error ? "暂时无法读取服务" : "正在读取服务…"}
      </div>
    );
  return (
    <Pulse
      directory={directory}
      data={review(directory.items, savedNetwork(uid), directory.localHosts)}
      expanded={expanded}
    />
  );
}

function Pulse({
  data,
  directory,
  expanded,
  example,
}: {
  data: Counts;
  directory?: Directory;
  expanded?: boolean;
  example?: boolean;
}) {
  const { healthy, monitored, median, maintenance, untracked, findings } = data;
  const byId = new Map(expanded ? directory?.items.map((s) => [s.id, s]) : []);
  const issues = new Set(findings.map((f) => f.id)).size;
  return (
    <div className="svc-pulse" data-expanded={expanded}>
      <div className="svc-pulse-top">
        <span>服务可用{example ? " · 示例" : ""}</span>
        <span>{median === null ? "—" : median + " ms"}</span>
      </div>
      <div className="svc-pulse-count">
        <strong>{healthy}</strong> / {monitored}
      </div>
      <progress value={healthy} max={monitored || 1} aria-label="可用服务" />
      <div className="svc-pulse-info">
        {issues
          ? issues + " 项服务需查看"
          : monitored
            ? "当前检查正常"
            : "暂无有效检查"}
        <span>
          {maintenance} 维护中 · {untracked} 未监控
        </span>
      </div>
      {expanded && (
        <div className="svc-pulse-detail">
          <small>全部服务 · 当前网络优先 · 延迟取成功样本中位数</small>
          {findings.map((f) => (
            <div key={f.id + f.issue}>
              <b>
                <ProjectIcon
                  service={byId.get(f.id)}
                  targets={directory?.targets}
                />
                {f.name} · {f.issue}
              </b>
              <br />
              {f.next}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
