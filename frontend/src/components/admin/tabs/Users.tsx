import { useState } from "react";
import { toast } from "sonner";
import { api } from "../../../api";
import { ROLES } from "../../../constants/design";
import { useWorkspace } from "../../../hooks/useWorkspace";
import type { AdminUser } from "../../../types";
import { friendlyUiError } from "../../../widgets/widgetErrors";
import { confirmDialog } from "../../Dialogs";
import { AdminUserAvatar } from "../shared";
import { useAdminLoader } from "../useAdminLoader";
import { filterUsers, userName, roleLabel } from "./tabFilters";
import { FilterStatus } from "./TabTools";

const pageSize = 25;

export const AdminUsers = () => {
  const { me } = useWorkspace();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { reload, loading } = useAdminLoader(
    api.admin.users,
    (rows) => {
      setUsers(rows);
      setFailed(false);
    },
    (e) => {
      setFailed(true);
      toast.error(friendlyUiError(e, "加载用户列表失败"));
    },
  );
  const filtered = filterUsers(users, query, role, source);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const isSuper = me?.role === "superadmin";
  const reset = () => {
    setRole("");
    setSource("");
    setQuery("");
    setPage(0);
  };

  async function changeRole(user: AdminUser, next: string) {
    if (saving || user.role === next) return;
    const self = user.id === me?.id;
    const losesAccess = self && next !== "superadmin" && next !== "admin";
    const who = userName(user);
    const warning = losesAccess
      ? "\n你将失去后台访问权，需要其他管理员协助恢复。"
      : self
        ? "\n此操作会修改你自己的权限。"
        : "";
    if (
      !(await confirmDialog(
        `将「${who}」从${roleLabel(user.role)}改为${roleLabel(next)}？${warning}`,
        self ? "修改自己的角色" : "修改用户角色",
        { danger: self },
      ))
    )
      return;
    setSaving(true);
    try {
      await api.admin.updateUser(user.id, { role: next });
      toast.success(`已将「${who}」设为${roleLabel(next)}`);
      reload();
    } catch (error) {
      toast.error(friendlyUiError(error, "修改角色失败"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h2>用户管理</h2>
          <div className="adm-tab-note">
            查看登录来源和最近活动，管理用户角色。
          </div>
        </div>
        <button
          className="pill-btn"
          onClick={reload}
          disabled={saving || loading}
        >
          刷新
        </button>
      </div>
      <div className="adm-tab-tools">
        <input
          type="search"
          placeholder="搜索用户名、昵称或邮箱"
          aria-label="搜索用户"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        <select
          aria-label="角色筛选"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(0);
          }}
        >
          <option value="">全部角色</option>
          {ROLES.map((r) => (
            <option key={r.id} value={r.id}>
              {roleLabel(r.id)}
            </option>
          ))}
        </select>
        <select
          aria-label="来源筛选"
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setPage(0);
          }}
        >
          <option value="">全部来源</option>
          <option value="sso">单点登录</option>
          <option value="local">本地</option>
        </select>
        <FilterStatus
          count={filtered.length}
          total={users.length}
          loading={loading}
          retry={failed ? reload : undefined}
          reset={query || source || role ? reset : undefined}
        />
      </div>
      <table className="admin-table" aria-label="用户列表">
        <thead>
          <tr>
            <th>用户</th>
            <th>角色</th>
            <th>来源</th>
            <th>注册时间</th>
            <th>最近活动</th>
          </tr>
        </thead>
        <tbody>
          {!filtered.length && (
            <tr>
              <td colSpan={5}>
                {loading
                  ? "加载中…"
                  : failed
                    ? "无法读取用户列表"
                    : users.length
                      ? "没有匹配的用户"
                      : "暂无用户"}
              </td>
            </tr>
          )}
          {filtered
            .slice(current * pageSize, (current + 1) * pageSize)
            .map((u) => (
              <tr key={u.id}>
                <td>
                  <div className="adm-account">
                    <AdminUserAvatar
                      avatarUrl={u.avatarUrl}
                      name={u.displayName || u.username}
                    />
                    <div>
                      <strong>{userName(u)}</strong>
                      {u.id === me?.id ? " · 我" : ""}
                      {u.email && (
                        <div className="adm-account-meta">{u.email}</div>
                      )}
                    </div>
                  </div>
                </td>
                <td>
                  <select
                    aria-label={userName(u) + " 的角色"}
                    value={u.role}
                    disabled={
                      loading ||
                      saving ||
                      failed ||
                      (!isSuper && u.role === "superadmin")
                    }
                    onChange={(e) => void changeRole(u, e.target.value)}
                  >
                    {ROLES.map((r) => (
                      <option
                        key={r.id}
                        value={r.id}
                        disabled={r.id === "superadmin" && !isSuper}
                      >
                        {roleLabel(r.id)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{u.casdoorBound ? "单点登录" : "本地"}</td>
                <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                <td>
                  {u.lastSeenAt
                    ? new Date(u.lastSeenAt).toLocaleString()
                    : "暂无记录"}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="adm-tab-pager">
          <button
            className="pill-btn"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            上一页
          </button>
          <span>
            第 {current + 1} / {pages} 页
          </span>
          <button
            className="pill-btn"
            disabled={current + 1 === pages}
            onClick={() => setPage(current + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </>
  );
};
export default AdminUsers;
