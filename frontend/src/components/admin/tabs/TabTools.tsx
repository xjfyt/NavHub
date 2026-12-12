import { useState } from "react";
import type { AdminUser } from "../../../types";
import { filterUsers, userName, roleLabel } from "./tabFilters";
import "./tab-tools.css";

export function UserPicker({
  users,
  value,
  onChange,
}: {
  users: AdminUser[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const visible = filterUsers(users, query);
  return (
    <div className="adm-recipient">
      <input
        aria-label="搜索目标用户"
        type="search"
        placeholder="搜索用户名、昵称或邮箱"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          onChange("");
        }}
      />
      <select
        aria-label="目标用户"
        value={value}
        disabled={!visible.length}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">
          {visible.length
            ? "请选择用户"
            : users.length
              ? "没有匹配的用户"
              : "暂无用户"}
        </option>
        {visible.map((u) => (
          <option key={u.id} value={u.id}>
            {userName(u)} · {roleLabel(u.role)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterStatus({
  count,
  total,
  reset,
  loading = false,
  retry,
}: {
  count: number;
  total: number;
  reset?: () => void;
  loading?: boolean;
  retry?: () => void;
}) {
  return (
    <div className="adm-filter-status">
      <span role="status">
        {loading
          ? "加载中…"
          : retry
            ? "加载失败"
            : count === total
              ? `共 ${total} 条`
              : `匹配 ${count} / ${total} 条`}
      </span>
      {reset && (
        <button type="button" className="pill-btn" onClick={reset}>
          清除筛选
        </button>
      )}
      {retry && !loading && (
        <button type="button" className="pill-btn" onClick={retry}>
          重试
        </button>
      )}
    </div>
  );
}
