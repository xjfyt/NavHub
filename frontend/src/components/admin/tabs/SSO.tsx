import { confirmDialog } from "../../Dialogs";
import { validWebLink } from "./tabFilters";
import "./tab-tools.css";
import { useAdminLoader } from "../useAdminLoader";
import { useState } from "react";
import { Icon } from "../../Icon";
import { api } from "../../../api";
import { toast } from "sonner";
import {
  friendlyUiError,
  isUnauthorizedError,
} from "../../../widgets/widgetErrors";

export const AdminSSO = () => {
  const [config, setConfig] = useState<{
    enabled: boolean;
    issuer: string;
    clientId: string;
    clientSecretSet: boolean;
    redirectUri: string;
    scopes: string[];
  } | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [formData, setFormData] = useState<{
    enabled?: boolean;
    issuer?: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    scopes?: string;
  }>({});
  const [saving, setSaving] = useState(false);
  const [passwordEnabled, setPasswordEnabled] = useState<boolean | null>(null);
  const { loading: statusLoading, reload: reloadStatus } = useAdminLoader(
    api.status,
    (status) => setPasswordEnabled(status.passwordEnabled),
    () => setPasswordEnabled(null),
  );
  const [showId, setShowId] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const { loading, reload: load } = useAdminLoader(
    api.admin.sso,
    (data) => {
      setConfig(data);
      setLoadError(null);
    },
    (error) => setLoadError(error),
  );

  if (loading && !config) {
    return (
      <div
        style={{ padding: 40, textAlign: "center", color: "var(--text-soft)" }}
      >
        加载中 …
      </div>
    );
  }
  if (!config) {
    return (
      <div style={{ padding: 48, textAlign: "center" }}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>
          无法加载 SSO 配置
        </div>
        <div className="muted" style={{ fontSize: 13, marginBottom: 16 }}>
          {isUnauthorizedError(loadError)
            ? "当前会话没有权限或已过期。管理页仍打开，可返回其它标签或重新登录。"
            : friendlyUiError(loadError, "请稍后重试")}
        </div>
        <button
          className="nh-btn-ghost"
          type="button"
          onClick={() => void load()}
        >
          重试
        </button>
      </div>
    );
  }

  const handleEdit = () => {
    // UX-15: 进入编辑时不把已存的 Client Secret 回填到明文输入框,
    // 留空 + masked placeholder 提示「已配置」;只有用户重新输入才会更新。
    setFormData({
      ...config,
      clientSecret: "",
      scopes: config.scopes?.join(" ") || "",
    });
    setShowId(false);
    setEditMode(true);
  };

  const handleSave = async () => {
    if (saving) return;
    const issuer = formData.issuer?.trim() ?? "";
    const redirectUri = formData.redirectUri?.trim() ?? "";
    const clientId = formData.clientId?.trim() ?? "";
    const scopes = [
      ...new Set((formData.scopes || "").split(/\s+/).filter(Boolean)),
    ];
    if ((config.enabled || issuer) && !validWebLink(issuer)) {
      toast.error("请输入有效的颁发者地址");
      return;
    }
    if ((config.enabled || redirectUri) && !validWebLink(redirectUri)) {
      toast.error("请输入有效的回调地址");
      return;
    }
    if (config.enabled && !clientId) {
      toast.error("客户端 ID 不能为空");
      return;
    }
    if (
      config.enabled &&
      !(await confirmDialog(
        "当前单点登录已开启。保存后新登录请求将使用这些设置，请确认回调地址和身份源配置一致。",
        "保存 SSO 配置",
      ))
    )
      return;
    setSaving(true);
    try {
      // UX-15: clientSecret 留空表示「不修改」,只有用户输入了新值才提交,
      // 避免把空串覆盖掉已配置的密钥。
      const payload: Partial<{
        issuer: string;
        clientId: string;
        clientSecret: string;
        redirectUri: string;
        scopes: string[];
      }> = {
        issuer,
        clientId,
        redirectUri,
        scopes,
      };
      if (formData.clientSecret && formData.clientSecret.trim()) {
        payload.clientSecret = formData.clientSecret.trim();
      }
      await api.admin.patchSso(payload);
      setFormData({});
      setEditMode(false);
      toast.success("SSO 配置已保存");
      load();
    } catch (e) {
      toast.error(friendlyUiError(e, "保存失败"));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async () => {
    const enabling = !config.enabled;
    if (
      enabling &&
      (!validWebLink(config.issuer) ||
        !validWebLink(config.redirectUri) ||
        !config.clientId.trim())
    ) {
      toast.error("请先补全颁发者、客户端 ID 和回调地址");
      return;
    }
    const impact = passwordEnabled
      ? "关闭后只能通过已配置的本地账号登录。"
      : "本地密码登录未开启或状态未知，关闭后可能无法重新登录。";
    if (
      !(await confirmDialog(
        enabling
          ? `启用后，用户将通过 ${config.issuer} 进行单点登录。`
          : impact,
        enabling ? "启用单点登录" : "关闭单点登录",
        { danger: !enabling },
      ))
    )
      return;
    setSaving(true);
    try {
      await api.admin.patchSso({ enabled: enabling });
      toast.success(enabling ? "已开启单点登录" : "已关闭单点登录");
      load();
    } catch (error) {
      toast.error(friendlyUiError(error, "更新 SSO 状态失败"));
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = {
    background: "var(--admin-border-soft)",
    border: "1px solid var(--admin-border-str)",
    color: "var(--text)",
    padding: "4px 8px",
    borderRadius: "6px",
    fontSize: "13px",
    width: "min(68%,420px)",
  };

  return (
    <>
      <div
        className="admin-head"
        style={{
          display: "flex",
          justifyContent: "space-between",
          marginBottom: 30,
        }}
      >
        <div>
          <h2 style={{ fontSize: 24, margin: "0 0 6px 0" }}>SSO 接入配置</h2>
          <div style={{ fontSize: 13, color: "var(--text-soft)" }}>
            Casdoor / OIDC 身份源配置 (实时生效)
          </div>
        </div>
        {editMode ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="pill-btn"
              disabled={saving}
              onClick={() => {
                setEditMode(false);
                setFormData({});
              }}
            >
              取消
            </button>
            <button
              className="pill-btn primary"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? "保存中…" : "保存"}
            </button>
          </div>
        ) : (
          <button
            className="pill-btn"
            disabled={loading || saving || !!loadError}
            onClick={handleEdit}
          >
            <Icon name="edit" size={12} /> 编辑配置
          </button>
        )}
      </div>
      {!!loadError && (
        <div role="alert" className="adm-tab-failure">
          刷新失败，当前显示上次读取的配置。{" "}
          <button className="pill-btn" onClick={load}>
            重试
          </button>
        </div>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
          gap: 16,
        }}
      >
        <div
          className="widget glass-strong"
          style={{ padding: 24, borderRadius: 16 }}
        >
          <h3
            style={{
              fontSize: 16,
              margin: "0 0 20px 0",
              borderBottom: "1px solid var(--admin-border-str)",
              paddingBottom: 10,
            }}
          >
            OIDC 核心连接
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                padding: "4px 0",
                alignItems: "center",
              }}
            >
              <span style={{ color: "var(--text-soft)" }}>颁发者</span>
              {editMode ? (
                <input
                  disabled={saving}
                  aria-label="颁发者"
                  style={inputStyle}
                  value={formData.issuer}
                  onChange={(e) =>
                    setFormData({ ...formData, issuer: e.target.value })
                  }
                />
              ) : (
                <span
                  className="mono"
                  style={{
                    color: "var(--text)",
                    wordBreak: "break-all",
                    textAlign: "right",
                  }}
                >
                  {config.issuer || "—"}
                </span>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                padding: "4px 0",
                alignItems: "center",
              }}
            >
              <span style={{ color: "var(--text-soft)" }}>客户端 ID</span>
              {editMode ? (
                <input
                  disabled={saving}
                  aria-label="客户端 ID"
                  style={inputStyle}
                  value={formData.clientId}
                  onChange={(e) =>
                    setFormData({ ...formData, clientId: e.target.value })
                  }
                />
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    className="mono"
                    style={{
                      color: "var(--text)",
                      wordBreak: "break-all",
                      textAlign: "right",
                    }}
                  >
                    {showId
                      ? config.clientId
                      : config.clientId
                        ? "••••••••••••••••"
                        : "—"}
                  </span>
                  {config.clientId && (
                    <button
                      aria-label={showId ? "隐藏客户端 ID" : "显示客户端 ID"}
                      onClick={() => setShowId(!showId)}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--text-soft)",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      <Icon name={showId ? "eye-off" : "eye"} size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                padding: "4px 0",
                alignItems: "center",
              }}
            >
              <span style={{ color: "var(--text-soft)" }}>客户端密钥</span>
              {editMode ? (
                <input
                  disabled={saving}
                  type="password"
                  autoComplete="new-password"
                  aria-label="客户端密钥"
                  style={inputStyle}
                  value={formData.clientSecret ?? ""}
                  placeholder={
                    config.clientSecretSet
                      ? "已配置 · 留空则不修改"
                      : "输入客户端密钥"
                  }
                  onChange={(e) =>
                    setFormData({ ...formData, clientSecret: e.target.value })
                  }
                />
              ) : (
                <span
                  className="mono"
                  style={{
                    color: "var(--text)",
                    wordBreak: "break-all",
                    textAlign: "right",
                  }}
                >
                  {config.clientSecretSet ? "••••••••••••••••" : "—"}
                </span>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                padding: "4px 0",
                alignItems: "center",
              }}
            >
              <span style={{ color: "var(--text-soft)" }}>回调地址</span>
              {editMode ? (
                <input
                  disabled={saving}
                  aria-label="回调地址"
                  style={inputStyle}
                  value={formData.redirectUri}
                  onChange={(e) =>
                    setFormData({ ...formData, redirectUri: e.target.value })
                  }
                />
              ) : (
                <span
                  className="mono"
                  style={{
                    color: "var(--text)",
                    wordBreak: "break-all",
                    textAlign: "right",
                  }}
                >
                  {config.redirectUri || "—"}
                  {config.redirectUri && (
                    <button
                      className="pill-btn"
                      type="button"
                      style={{ marginLeft: 8 }}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            config.redirectUri,
                          );
                          toast.success("已复制回调地址");
                        } catch {
                          toast.error("浏览器未允许复制，请选中地址后手动复制");
                        }
                      }}
                    >
                      复制
                    </button>
                  )}
                </span>
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                padding: "4px 0",
                alignItems: "center",
              }}
            >
              <span style={{ color: "var(--text-soft)" }}>授权范围</span>
              {editMode ? (
                <input
                  disabled={saving}
                  aria-label="授权范围"
                  style={inputStyle}
                  value={formData.scopes}
                  onChange={(e) =>
                    setFormData({ ...formData, scopes: e.target.value })
                  }
                />
              ) : (
                <span
                  className="mono"
                  style={{
                    color: "var(--text)",
                    wordBreak: "break-all",
                    textAlign: "right",
                  }}
                >
                  {config.scopes?.join(" ") || "—"}
                </span>
              )}
            </div>
          </div>
        </div>
        <div
          className="widget glass-strong"
          style={{ padding: 24, borderRadius: 16 }}
        >
          <h3
            style={{
              fontSize: 16,
              margin: "0 0 20px 0",
              borderBottom: "1px solid var(--admin-border-str)",
              paddingBottom: 10,
            }}
          >
            认证配置状态
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <b style={{ fontSize: 14 }}>Casdoor OIDC</b>
                <div
                  style={{
                    fontSize: 11,
                    color: "var(--text-mute)",
                    marginTop: 2,
                  }}
                >
                  {editMode
                    ? "保存或取消编辑后可切换"
                    : config.enabled
                      ? "已启用"
                      : "已停用"}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="SSO 全局主身份验证"
                aria-checked={config.enabled}
                disabled={
                  loading || saving || editMode || statusLoading || !!loadError
                }
                onClick={toggle}
                style={{
                  width: 34,
                  height: 20,
                  borderRadius: 10,
                  background: config.enabled
                    ? "var(--ok)"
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
                    transform: config.enabled ? "translateX(14px)" : "none",
                    transition: "transform 220ms cubic-bezier(.2,.8,.25,1)",
                  }}
                />
              </button>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                opacity: 0.5,
              }}
            >
              <div>
                <b style={{ fontSize: 14 }}>本地账号密码</b>
                <div
                  style={{
                    fontSize: 11,
                    color: "var(--text-mute)",
                    marginTop: 2,
                  }}
                >
                  根据当前实例的登录配置显示
                </div>
              </div>
              <div role="status" style={{ fontSize: 13 }}>
                {statusLoading ? (
                  "读取中…"
                ) : passwordEnabled === null ? (
                  <button className="pill-btn" onClick={reloadStatus}>
                    重试
                  </button>
                ) : passwordEnabled ? (
                  "已启用"
                ) : (
                  "已停用"
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default AdminSSO;
