import "./responsive.css";
import "./transitions.css";
import "./console.css";
import {
  lazy,
  Suspense,
  useState,
  useDeferredValue,
  useLayoutEffect,
  useRef,
} from "react";
import { Icon } from "../Icon";
import { useWorkspace } from "../../hooks/useWorkspace";
import { AdminUserAvatar, ErrorBoundary } from "./shared";

// Each admin tab is its own chunk so navigating into the panel doesn't pull
// in a 60KB monolith for users who only need one screen.
const ServiceCenter = lazy(() => import("../../services/ServiceCenter"));
const AdminDashboard = lazy(() => import("./tabs/Dashboard"));
const AdminUsers = lazy(() => import("./tabs/Users"));
const AdminMessages = lazy(() => import("./tabs/Messages"));
const AdminPush = lazy(() => import("./tabs/Push"));
const AdminAudit = lazy(() => import("./tabs/Audit"));
const AdminSettings = lazy(() => import("./tabs/Settings"));
const AdminSSO = lazy(() => import("./tabs/SSO"));
const AdminWallpaperLibrary = lazy(() =>
  import("./WallpaperLibrary").then((m) => ({
    default: m.AdminWallpaperLibrary,
  })),
);
const AdminIconAssetLibrary = lazy(() =>
  import("./IconAssetLibrary").then((m) => ({
    default: m.AdminIconAssetLibrary,
  })),
);

const TabFallback = () => (
  <div style={{ padding: 40, textAlign: "center", color: "var(--text-soft)" }}>
    加载中 …
  </div>
);

export const AdminShell = ({
  onClose,
  initialTab,
}: {
  onClose: () => void;
  initialTab?: string;
}) => {
  const [tab, setTab] = useState(initialTab || "dashboard");
  const visibleTab = useDeferredValue(tab);
  const main = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [visibleTab]);
  const { me, workspace } = useWorkspace();
  const isSuper = me?.role === "superadmin";
  const accountName = me?.displayName || me?.username || "";

  const tabs = [
    { id: "dashboard", name: "总览", icon: "grid" },
    { id: "services", name: "服务中心", icon: "activity" },
    { id: "users", name: "用户管理", icon: "users" },
    { id: "messages", name: "消息推送", icon: "bell" },
    { id: "push", name: "推送分类", icon: "send" },
    { id: "wallpapers", name: "壁纸库", icon: "image" },
    { id: "iconAssets", name: "图标库", icon: "grid-3x3" },
    ...(isSuper
      ? [{ id: "sso", name: "SSO 接入", icon: "key", super: true }]
      : []),
    { id: "audit", name: "审计日志", icon: "activity" },
    { id: "settings", name: "系统设置", icon: "settings" },
  ];

  return (
    <div className="admin-root">
      <aside className="admin-side">
        <h1>
          <img
            src={import.meta.env.BASE_URL + "icon.svg"}
            alt=""
            width="38"
            height="38"
          />
          <span>
            {window.appName || "NavHub"}
            <small>管理中心</small>
          </span>
        </h1>
        <nav className="admin-tabs" aria-label="后台导航">
          <span
            aria-hidden="true"
            className="admin-selection"
            style={{
              transform:
                "translateY(" +
                Math.max(
                  0,
                  tabs.findIndex((t) => t.id === tab),
                ) *
                  100 +
                "%)",
            }}
          />
          {tabs.map((t) => (
            <button
              type="button"
              aria-current={tab === t.id ? "page" : undefined}
              key={t.id}
              className={"admin-nav " + (tab === t.id ? "active" : "")}
              onClick={() => setTab(t.id)}
            >
              <Icon name={t.icon} size={17} />
              <span>{t.name}</span>
              {t.super && (
                <span className="super-chip" title="超级管理员专属">
                  <Icon name="shield" size={14} />
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="admin-account">
          <AdminUserAvatar
            avatarUrl={me?.avatarUrl ?? null}
            name={accountName}
          />
          <div>
            {accountName}
            <small>{isSuper ? "超级管理员" : "管理员"}</small>
          </div>
        </div>
        <button
          type="button"
          className="admin-nav admin-return"
          onClick={onClose}
        >
          <Icon name="arrow-left" size={16} />
          返回导航
        </button>
      </aside>
      <div className="admin-main" ref={main} aria-busy={visibleTab !== tab}>
        <Suspense fallback={<TabFallback />}>
          <ErrorBoundary key={visibleTab}>
            <section
              className="admin-page"
              aria-label={tabs.find((t) => t.id === visibleTab)?.name}
            >
              {visibleTab === "dashboard" && (
                <AdminDashboard navigate={setTab} />
              )}
              {visibleTab === "services" && (
                <ServiceCenter admin key={me?.id} />
              )}
              {visibleTab === "users" && <AdminUsers />}
              {visibleTab === "messages" && <AdminMessages />}
              {visibleTab === "push" && <AdminPush groups={workspace.groups} />}
              {visibleTab === "wallpapers" && <AdminWallpaperLibrary />}
              {visibleTab === "iconAssets" && <AdminIconAssetLibrary />}
              {visibleTab === "sso" && isSuper && <AdminSSO />}
              {visibleTab === "audit" && <AdminAudit />}
              {visibleTab === "settings" && <AdminSettings />}
            </section>
          </ErrorBoundary>
        </Suspense>
      </div>
    </div>
  );
};
