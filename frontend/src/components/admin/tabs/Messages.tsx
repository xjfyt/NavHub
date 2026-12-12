import { FilterStatus, UserPicker } from "./TabTools";
import {
  audience,
  matchesText,
  messageIssue,
  validWebLink,
} from "./tabFilters";
import { friendlyUiError } from "../../../widgets/widgetErrors";
import { useAdminLoader } from "../useAdminLoader";
import { useState } from "react";
import { Icon } from "../../Icon";
import { api } from "../../../api";
import { toast } from "sonner";
import { confirmDialog } from "../../Dialogs";
import type {
  AdminMessage,
  AdminUser,
  MessageLevel,
  MessageTargetType,
} from "../../../types";
import {
  MESSAGE_LEVELS,
  MESSAGE_TARGETS,
  PUSHABLE_ROLES,
  levelBadgeStyle,
  messageTargetText,
} from "../shared";

const loadMessages = () =>
  Promise.all([api.admin.messages(), api.admin.users()]);

export const AdminMessages = () => {
  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState("");
  const [failed, setFailed] = useState(false);
  const shown = messages.filter(
    (m) =>
      (!level || m.level === level) &&
      matchesText(
        query,
        m.title,
        m.content,
        m.createdByName,
        messageTargetText(m),
      ),
  );
  const [form, setForm] = useState({
    title: "",
    content: "",
    level: "info" as MessageLevel,
    targetType: "role" as MessageTargetType,
    targetRole: "user",
    targetUserId: "",
    linkUrl: "",
    expiresAt: "",
  });

  const { loading, reload: load } = useAdminLoader(
    loadMessages,
    ([msgRows, userRows]) => {
      setFailed(false);
      setMessages(msgRows);
      setUsers(userRows);
    },
    (e) => {
      setFailed(true);
      toast.error(friendlyUiError(e, "加载消息失败"));
    },
  );

  const submit = async () => {
    if (submitting || loading || removing) return;
    const error = messageIssue(form, Date.now());
    if (error) {
      toast.error(error);
      return;
    }
    const recipient = audience(
      users,
      form.targetType,
      form.targetRole,
      form.targetUserId,
    );
    if (!recipient) {
      toast.error("请选择有效的目标用户");
      return;
    }
    if (
      !(await confirmDialog(
        `向${recipient}推送「${form.title.trim()}」？`,
        "确认推送消息",
      ))
    )
      return;
    setSubmitting(true);
    try {
      await api.admin.createMessage({
        title: form.title,
        content: form.content,
        level: form.level,
        targetType: form.targetType,
        targetRole: form.targetType === "role" ? form.targetRole : null,
        targetUserId: form.targetType === "user" ? form.targetUserId : null,
        linkUrl: form.linkUrl.trim() || null,
        expiresAt: form.expiresAt.trim()
          ? new Date(form.expiresAt).toISOString()
          : null,
      });
      setForm((s) => ({
        ...s,
        title: "",
        content: "",
        targetUserId: "",
        linkUrl: "",
        expiresAt: "",
      }));
      setQuery("");
      setLevel("");
      load();
      toast.success(`已向${recipient}推送消息`);
    } catch (e) {
      toast.error(friendlyUiError(e, "推送失败"));
    }
    setSubmitting(false);
  };

  const remove = async ({ id, title }: AdminMessage) => {
    if (
      !(await confirmDialog(
        `删除「${title}」后，用户的收件箱也将移除这条消息。确定删除吗？`,
        "删除消息",
        {
          danger: true,
        },
      ))
    )
      return;
    try {
      setRemoving(id);
      await api.admin.deleteMessage(id);
      toast.success("消息已删除");
      setMessages((rows) => rows.filter((row) => row.id !== id));
    } catch (e) {
      toast.error(friendlyUiError(e, "删除失败"));
    } finally {
      setRemoving(null);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    border: "1px solid var(--admin-border-str)",
    background: "var(--admin-border-soft)",
    color: "var(--text)",
    borderRadius: 10,
    padding: "10px 12px",
    fontSize: 13,
    boxSizing: "border-box",
  };

  return (
    <>
      <div
        className="admin-head"
        style={{
          marginBottom: 30,
          display: "flex",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div>
          <h2 style={{ fontSize: 24, margin: "0 0 6px 0" }}>消息推送</h2>
          <div style={{ fontSize: 13, color: "var(--text-soft)" }}>
            向指定用户、角色或全体用户下发系统通知，用户可在“偏好设置 →
            消息通知”查看。
          </div>
        </div>
        <button
          className="pill-btn"
          disabled={loading || submitting || !!removing}
          onClick={load}
        >
          <Icon name="activity" size={12} /> 刷新
        </button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(320px, 440px) minmax(0, 1fr)",
          gap: 18,
          alignItems: "start",
        }}
      >
        <div
          className="widget glass-strong"
          style={{ padding: 20, borderRadius: 16 }}
        >
          <h3 style={{ fontSize: 16, margin: "0 0 18px 0" }}>新建推送</h3>
          <fieldset
            className="adm-tab-message-form"
            disabled={submitting}
            style={{ display: "grid", gap: 12 }}
          >
            <div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginBottom: 6,
                }}
              >
                消息标题
              </div>
              <input
                style={inputStyle}
                aria-label="消息标题"
                value={form.title}
                onChange={(e) =>
                  setForm((s) => ({ ...s, title: e.target.value }))
                }
                placeholder="例如：今晚 22:00 维护升级"
              />
            </div>
            <div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginBottom: 6,
                }}
              >
                消息内容
              </div>
              <textarea
                style={{ ...inputStyle, minHeight: 120, resize: "vertical" }}
                aria-label="消息正文"
                value={form.content}
                onChange={(e) =>
                  setForm((s) => ({ ...s, content: e.target.value }))
                }
                placeholder="请输入要推送给用户的正文。"
              />
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 12,
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-soft)",
                    marginBottom: 6,
                  }}
                >
                  级别
                </div>
                <select
                  style={inputStyle}
                  aria-label="消息级别"
                  value={form.level}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      level: e.target.value as MessageLevel,
                    }))
                  }
                >
                  {MESSAGE_LEVELS.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-soft)",
                    marginBottom: 6,
                  }}
                >
                  推送范围
                </div>
                <select
                  style={inputStyle}
                  aria-label="推送范围"
                  value={form.targetType}
                  onChange={(e) =>
                    setForm((s) => ({
                      ...s,
                      targetType: e.target.value as MessageTargetType,
                    }))
                  }
                >
                  {MESSAGE_TARGETS.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {form.targetType === "role" && (
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-soft)",
                    marginBottom: 6,
                  }}
                >
                  目标角色
                </div>
                <select
                  style={inputStyle}
                  aria-label="目标角色"
                  value={form.targetRole}
                  onChange={(e) =>
                    setForm((s) => ({ ...s, targetRole: e.target.value }))
                  }
                >
                  {PUSHABLE_ROLES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label.split(" ")[0]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {form.targetType === "user" && (
              <div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-soft)",
                    marginBottom: 6,
                  }}
                >
                  目标用户
                </div>
                <UserPicker
                  users={users}
                  value={form.targetUserId}
                  onChange={(id) =>
                    setForm((s) => ({ ...s, targetUserId: id }))
                  }
                />
              </div>
            )}

            <div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginBottom: 6,
                }}
              >
                附带链接
              </div>
              <input
                style={inputStyle}
                aria-label="附带链接"
                value={form.linkUrl}
                onChange={(e) =>
                  setForm((s) => ({ ...s, linkUrl: e.target.value }))
                }
                placeholder="https://example.com/changelog"
              />
            </div>

            <div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--text-soft)",
                  marginBottom: 6,
                }}
              >
                过期时间 (可选)
              </div>
              <input
                type="datetime-local"
                style={inputStyle}
                aria-label="过期时间"
                value={form.expiresAt}
                onChange={(e) =>
                  setForm((s) => ({ ...s, expiresAt: e.target.value }))
                }
              />
            </div>

            <button
              className="pill-btn primary"
              onClick={submit}
              disabled={submitting || loading || !!removing || failed}
              style={{
                justifyContent: "center",
                opacity: submitting ? 0.7 : 1,
              }}
            >
              <Icon name="send" size={12} />{" "}
              {submitting ? "发送中…" : "立即推送"}
            </button>
          </fieldset>
        </div>

        <div
          className="widget glass-strong"
          style={{
            padding: 20,
            borderRadius: 16,
            minHeight: 420,
            opacity: loading ? 0.7 : 1,
          }}
        >
          <h3 style={{ fontSize: 16, margin: "0 0 18px 0" }}>推送历史</h3>
          <div className="adm-tab-tools">
            <input
              type="search"
              aria-label="搜索推送历史"
              placeholder="搜索标题、内容、接收人或发布者"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="按消息级别筛选"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            >
              <option value="">全部级别</option>
              {MESSAGE_LEVELS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <FilterStatus
              count={shown.length}
              total={messages.length}
              loading={loading}
              retry={failed ? load : undefined}
              reset={
                level || query
                  ? () => {
                      setQuery("");
                      setLevel("");
                    }
                  : undefined
              }
            />
          </div>
          <div className="adm-tab-history" style={{ display: "grid", gap: 12 }}>
            {shown.length === 0 ? (
              <div
                style={{
                  padding: "40px 20px",
                  textAlign: "center",
                  color: "var(--text-soft)",
                }}
              >
                {loading
                  ? "加载中…"
                  : failed
                    ? "无法读取推送记录"
                    : messages.length
                      ? "没有匹配的消息"
                      : "暂无推送记录"}
              </div>
            ) : (
              shown.map((msg) => (
                <div
                  key={msg.id}
                  style={{
                    border: "1px solid var(--admin-border-slight)",
                    borderRadius: 14,
                    padding: 16,
                    background: "rgba(255,255,255,0.02)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      alignItems: "start",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          marginBottom: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            ...levelBadgeStyle(msg.level),
                            padding: "3px 8px",
                            borderRadius: 999,
                            fontSize: 11,
                          }}
                        >
                          {MESSAGE_LEVELS.find((it) => it.id === msg.level)
                            ?.name || msg.level}
                        </span>
                        <span
                          style={{ fontSize: 12, color: "var(--text-soft)" }}
                        >
                          {messageTargetText(msg)}
                        </span>
                      </div>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>
                        {msg.title}
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          color: "var(--text-soft)",
                          marginTop: 8,
                          lineHeight: 1.6,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {msg.content}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: 12,
                          flexWrap: "wrap",
                          marginTop: 10,
                          fontSize: 11,
                          color: "var(--text-mute)",
                        }}
                      >
                        <span>{new Date(msg.createdAt).toLocaleString()}</span>
                        <span>发布者：{msg.createdByName || "系统"}</span>
                        {msg.expiresAt && (
                          <span>
                            过期时间：{new Date(msg.expiresAt).toLocaleString()}
                          </span>
                        )}
                        {msg.linkUrl && validWebLink(msg.linkUrl) ? (
                          <a
                            href={msg.linkUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: "var(--accent)" }}
                          >
                            附带链接
                          </a>
                        ) : null}
                      </div>
                    </div>
                    <button
                      className="pill-btn"
                      disabled={loading || submitting || !!removing || failed}
                      aria-label={`删除消息 ${msg.title}`}
                      onClick={() => remove(msg)}
                      style={{ color: "var(--danger,#b03149)" }}
                    >
                      <Icon name="trash" size={12} />{" "}
                      {removing === msg.id ? "删除中…" : "删除"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default AdminMessages;
