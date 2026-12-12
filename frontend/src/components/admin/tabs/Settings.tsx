import "./tab-tools.css";
import { readSystemSetting, type SystemSettingKey } from "../systemSettings";
import { friendlyUiError } from "../../../widgets/widgetErrors";
import { useAdminLoader } from "../useAdminLoader";
import { useState } from "react";
import { api } from "../../../api";
import { toast } from "sonner";
import { confirmDialog } from "../../Dialogs";

interface SettingRow {
  key: SystemSettingKey;
  t: string;
  d: string;
  /** UX-13: 危险开关——开启时需二次确认,并视觉单列。 */
  danger?: boolean;
  /** 二次确认的额外说明。 */
  dangerHint?: string;
}

export const AdminSettings = () => {
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );
  const [showSource, setShowSource] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<SystemSettingKey | null>(null);
  const { loading, reload } = useAdminLoader(
    api.admin.settings,
    (data) => {
      setSettings(data);
      setError("");
    },
    (e) => setError(friendlyUiError(e, "加载系统设置失败")),
  );

  const doToggle = async (key: SystemSettingKey, val: boolean) => {
    const previous = settings;
    setSaving(key);
    setSettings({ ...settings, [key]: val });
    try {
      await api.admin.patchSettings({ [key]: val });
      const row = [...rows, ...dangerRows].find((item) => item.key === key);
      toast.success(
        `「${row?.t}」已保存为${val ? "开启" : "关闭"}，运行策略不变`,
      );
    } catch (e) {
      setSettings(previous);
      toast.error(friendlyUiError(e, "保存失败"));
    } finally {
      setSaving(null);
    }
  };

  const toggle = async (row: SettingRow, val: boolean) => {
    // UX-13: 危险开关「开启」方向需二次确认;关闭无需。
    if (row.danger && val) {
      const ok = await confirmDialog(
        `即将保存「${row.t}」为开启。当前版本只记录该值。\n${row.dangerHint || row.d}\n\n确定要开启吗？`,
        "危险操作确认",
        { danger: true },
      );
      if (!ok) return;
    }
    await doToggle(row.key, val);
  };

  const rows: SettingRow[] = [
    {
      key: "auto_assign_user_role",
      t: "新用户自动分配普通用户",
      d: "新 SSO 用户默认为普通用户，首次绑定白名单可授予超级管理员角色。",
    },
    {
      key: "enable_drag_sort",
      t: "启用拖拽排序",
      d: "登录用户可在有编辑权限的分类中拖动图标。",
    },
    {
      key: "enable_iframe_preview",
      t: "启用 iframe 预览",
      d: "由各图标的预览选项及目标站点的嵌入策略决定。",
    },
    {
      key: "enable_audit_log",
      t: "启用审计日志",
      d: "审计事件由服务端写入，保留天数由部署配置控制。",
    },
  ];

  const dangerRows: SettingRow[] = [
    {
      key: "public_access",
      t: "公开访问",
      d: "访客只能看到推送给所有人或访客角色的分类。",
      danger: true,
      dangerHint: "请在「推送分类」中管理访客可见内容。",
    },
    {
      key: "developer_mode",
      t: "开发者模式",
      d: "由调试构建或启动时的 NAVHUB_DEV 环境变量决定。",
      danger: true,
      dangerHint: "更改运行模式需要在部署环境中配置并重启。",
    },
  ];

  const renderSource = (s: SettingRow) => (
    <div className="adm-account-meta">
      <code>{s.key}</code> ·{" "}
      {!settings
        ? "尚未读取"
        : typeof settings[s.key] === "boolean"
          ? "当前配置"
          : readSystemSetting(settings, s.key) === undefined
            ? "无保存值"
            : "旧版 system 配置"}
    </div>
  );

  const renderSwitch = (row: SettingRow) => {
    const value = settings ? readSystemSetting(settings, row.key) : undefined;
    return (
      <div
        style={{
          display: "flex",
          gap: 12,
          alignItems: "center",
          flexShrink: 0,
        }}
      >
        <span role="status" style={{ fontSize: 12, color: "var(--text-soft)" }}>
          {saving === row.key
            ? "保存中…"
            : loading
              ? "读取中…"
              : value === undefined
                ? "未设置"
                : value
                  ? "已设为开"
                  : "已设为关"}
        </span>

        <button
          type="button"
          role="switch"
          aria-label={`${row.t}（仅保存配置）`}
          aria-checked={!!value}
          disabled={loading || !settings || saving !== null || !!error}
          onClick={() => toggle(row, !value)}
          style={{
            display: "inline-block",
            width: 34,
            height: 20,
            borderRadius: 10,
            background: value
              ? row.danger
                ? "var(--danger, #e05260)"
                : "var(--ok)"
              : "var(--admin-border-str)",
            cursor: "pointer",
            position: "relative",
          }}
        >
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: "50%",
              background: "var(--text)",
              position: "absolute",
              top: 3,
              left: 3,
              transform: value ? "translateX(14px)" : "none",
              transition: "transform 220ms cubic-bezier(.2,.8,.25,1)",
            }}
          />
        </button>
      </div>
    );
  };

  return (
    <>
      <div className="admin-head" style={{ marginBottom: 30 }}>
        <div>
          <h2 style={{ fontSize: 24, margin: "0 0 6px 0" }}>系统设置</h2>
          <div style={{ fontSize: 13, color: "var(--text-soft)" }}>
            以下开关只保存配置值，不改变当前实例的运行策略。各项说明列出了实际生效条件。
          </div>
        </div>
        <button
          className="pill-btn"
          onClick={reload}
          disabled={loading || saving !== null}
        >
          刷新
        </button>
      </div>
      <div className="adm-tab-tools">
        <label className="adm-tab-note">
          <input
            type="checkbox"
            checked={showSource}
            onChange={(e) => setShowSource(e.target.checked)}
          />{" "}
          显示配置键和来源
        </label>
      </div>
      {!!error && !loading && (
        <div role="alert" style={{ marginBottom: 16 }}>
          {error}
          <button type="button" className="pill-btn" onClick={reload}>
            重试
          </button>
        </div>
      )}
      <div
        style={{
          background: "var(--admin-card-bg)",
          borderRadius: 12,
          padding: "0 24px",
        }}
      >
        {rows.map((s, i) => (
          <div
            key={s.key}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "16px 0",
              borderBottom:
                i === rows.length - 1
                  ? "none"
                  : "1px solid var(--admin-hover-soft)",
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{s.t}</div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginTop: 4,
                }}
              >
                {s.d}
                {showSource && renderSource(s)}
              </div>
            </div>
            {renderSwitch(s)}
          </div>
        ))}
      </div>

      {/* UX-13: 危险设置单独成区,视觉上明显区隔(红色边框 + 标题),开启需二次确认。 */}
      <div
        style={{
          marginTop: 28,
          background: "var(--admin-card-bg)",
          border: "1px solid var(--danger, #e05260)",
          borderRadius: 12,
          padding: "4px 24px 8px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "16px 0 8px",
            color: "var(--danger, #e05260)",
            fontWeight: 600,
            fontSize: 14,
          }}
        >
          敏感配置
          <span
            style={{ fontSize: 12, fontWeight: 400, color: "var(--text-soft)" }}
          >
            保存为开启前需要再次确认
          </span>
        </div>
        {dangerRows.map((s, i) => (
          <div
            key={s.key}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "16px 0",
              borderTop: "1px solid var(--admin-hover-soft)",
              borderBottom: i === dangerRows.length - 1 ? "none" : undefined,
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{s.t}</div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginTop: 4,
                }}
              >
                {s.d}
                {showSource && renderSource(s)}
              </div>
            </div>
            {renderSwitch(s)}
          </div>
        ))}
      </div>
    </>
  );
};

export default AdminSettings;
