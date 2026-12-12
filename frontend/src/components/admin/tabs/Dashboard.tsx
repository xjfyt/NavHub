import { useEffect, useState } from "react";
import { Icon } from "../../Icon";
import { api } from "../../../api";
import {
  humanizeAuditAction,
  humanizeAuditActor,
} from "../../../utils/auditQuery";
import { ROLES } from "../../../constants/design";
import type { AdminDashboardStats } from "../../../types";

const palette = ["#4277ea", "#886ad9", "#1ea8ac", "#94b0d8"];
const percent = (n: number, total: number) =>
  total > 0 ? Math.max(0, Math.min(100, (n / total) * 100)) : 0;
function roleGradient(stats: AdminDashboardStats) {
  const shares = ROLES.map((r) =>
    percent(stats.rolesDistribution[r.id] || 0, stats.totalUsers),
  );
  if (!shares.some(Boolean)) return "var(--admin-border)";
  return (
    "conic-gradient(" +
    shares
      .map((value, i) => {
        const from = shares.slice(0, i).reduce((sum, n) => sum + n, 0);
        return palette[i] + " " + from + "% " + (from + value) + "%";
      })
      .join(",") +
    ")"
  );
}

export const AdminDashboard = ({
  navigate,
}: {
  navigate: (tab: string) => void;
}) => {
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);

  const [updated, stamp] = useState("");
  const [attempt, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const load = () => {
    setFailed(false);
    setBusy(true);
    refresh((n) => n + 1);
  };
  useEffect(() => {
    let active = true;
    api.admin
      .dashboard()
      .then((data) => {
        if (active) {
          setStats(data);
          stamp(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (failed && !stats)
    return (
      <div role="alert">
        总览加载失败{" "}
        <button className="pill-btn" disabled={busy} onClick={load}>
          重试
        </button>
      </div>
    );
  if (!stats) return <div style={{ color: "var(--text-soft)" }}>加载中 …</div>;

  const cards = [
    {
      label: "用户总数",
      value: stats.totalUsers,
      note: "当前在线 " + stats.onlineUsers + " 人",
      icon: "users",
      link: "users",
    },
    {
      label: "导航图标",
      value: stats.totalIcons,
      note: stats.totalGroups + " 个分类 · " + stats.totalFolders + " 个文件夹",
      icon: "grid",
      link: "push",
    },
    {
      label: "壁纸总数",
      value: stats.totalWallpapers,
      note:
        stats.wallpaperImageCount +
        " 张图片 · " +
        stats.wallpaperVideoCount +
        " 个视频",
      icon: "image",
      link: "wallpapers",
    },
    {
      label: "图标素材",
      value: stats.totalIconAssets,
      note: stats.iconAssetSourcesEnabled + " 个来源已启用",
      icon: "grid-3x3",
      link: "iconAssets",
    },
  ];
  const checks = [
    {
      label: "图片预览已生成",
      done: stats.previewReady,
      total: stats.wallpaperImageCount,
      link: "wallpapers",
      note: stats.previewRetry > 0 ? "待重试 " + stats.previewRetry : "",
    },
    {
      label: "壁纸来源已启用",
      done: stats.wallpaperSourcesEnabled,
      total: stats.wallpaperSourcesTotal,
      link: "wallpapers",
    },
    {
      label: "图标来源已启用",
      done: stats.iconAssetSourcesEnabled,
      total: stats.iconAssetSourcesTotal,
      link: "iconAssets",
    },
  ];
  return (
    <>
      <div className="admin-head">
        <div>
          <h2>总览</h2>
          <div className="sub">
            桌面共使用 {stats.totalGroups} 个分类、{stats.totalIcons} 枚图标和{" "}
            {stats.totalWidgets} 个小组件
          </div>
        </div>
        <div className="dashboard-refresh">
          <time>{updated} 更新</time>
          <button className="pill-btn" disabled={busy} onClick={load}>
            <Icon name="refresh" size={14} />
            {busy ? "刷新中" : "刷新"}
          </button>
        </div>
      </div>
      {failed && <p role="alert">刷新失败，以下为上次结果</p>}
      <div className="admin-stats">
        {cards.map(({ label, value, note, icon, link }, i) => (
          <button
            key={label}
            className="metric admin-card"
            onClick={() => navigate(link)}
          >
            <span>{label}</span>
            <strong>{value.toLocaleString()}</strong>
            <small>{note}</small>
            <i style={{ color: palette[i] }}>
              <Icon name={icon} size={22} />
            </i>
          </button>
        ))}
      </div>
      <div className="insights">
        <section className="admin-card">
          <div className="admin-card-head">
            <h3>资源概况</h3>
            <button
              className="section-link"
              onClick={() => navigate("wallpapers")}
            >
              壁纸库
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          <div className="resource-meters">
            {checks.map(({ label, done, total, link, note }, i) => (
              <button key={label} onClick={() => navigate(link)}>
                <span>
                  {label} {note && <em>{note}</em>}
                  <b>{total ? done + " / " + total : "暂无数据"}</b>
                </span>
                <span className="meter">
                  <i
                    style={{
                      width: percent(done, total) + "%",
                      background: palette[i],
                    }}
                  />
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className="admin-card">
          <div className="admin-card-head">
            <h3>角色分布</h3>
            <button onClick={() => navigate("users")} className="section-link">
              用户管理
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          <div className="role-overview">
            <div className="role-donut">
              <i style={{ background: roleGradient(stats) }} />
              <strong>{stats.totalUsers.toLocaleString()}</strong>
              <small>用户</small>
            </div>
            <div>
              {ROLES.map(({ label, id }, i) => (
                <div key={id} className="role-key">
                  <i style={{ background: palette[i] }} />
                  {label}
                  <b>{stats.rolesDistribution[id] || 0}</b>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
      <div className="insights">
        <section className="admin-card">
          <div className="admin-card-head">
            <h3>最近操作</h3>
            <button className="section-link" onClick={() => navigate("audit")}>
              全部日志
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          {stats.recentAudit.length ? (
            <ul className="activity-list">
              {stats.recentAudit.slice(0, 6).map((log) => (
                <li key={log.id}>
                  <Icon name="activity" size={15} />
                  <span>{humanizeAuditAction(log.action)}</span>
                  <small>{humanizeAuditActor(log.actorName)}</small>
                  <time title={new Date(log.ts).toLocaleString()}>
                    {new Date(log.ts).toLocaleString("zh-CN", {
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <div className="admin-no-data">暂无操作记录</div>
          )}
        </section>
        <section className="admin-card">
          <div className="admin-card-head">
            <h3>壁纸来源排行</h3>
            <button
              className="section-link"
              onClick={() => navigate("wallpapers")}
            >
              管理来源
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          {stats.topWallpaperSources.length ? (
            <ol className="activity-list">
              {stats.topWallpaperSources.map((s, i) => (
                <li key={i}>
                  <b>{String(i + 1).padStart(2, "0")}</b>
                  <span>{s.name}</span>
                  <small>{s.count} 张</small>
                </li>
              ))}
            </ol>
          ) : (
            <div className="admin-no-data">
              <Icon name="image" size={30} />
              暂无来源统计
              <button
                className="section-link"
                onClick={() => navigate("wallpapers")}
              >
                管理壁纸库
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );
};
export default AdminDashboard;
