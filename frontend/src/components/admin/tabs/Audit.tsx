import { useEffect, useState } from "react";
import { api } from "../../../api";
import type { AuditEntry } from "../../../types";
import {
  AUDIT_KINDS,
  DEFAULT_AUDIT_PAGE_SIZE,
  buildAuditParams,
  humanizeAuditAction,
  humanizeAuditActor,
} from "../../../utils/auditQuery";

import "./tab-tools.css";

export const AdminAudit = () => {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_AUDIT_PAGE_SIZE);

  useEffect(() => {
    let alive = true;
    // 搜索框输入做 300ms 防抖,避免逐字符打到后端。
    const delay = q ? 300 : 0;
    const timer = setTimeout(() => {
      setLoading(true);
      setError(false);
      api.admin
        .audit({
          ...buildAuditParams({ q, kind, page, pageSize }),
          limit: pageSize + 1,
        })
        .then((rows) => {
          if (alive) {
            setHasNext(rows.length > pageSize);
            setLogs(rows.slice(0, pageSize));
          }
        })
        .catch(() => {
          if (alive) {
            setError(true);
            setHasNext(false);
            setLogs([]);
          }
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, delay);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, kind, page, pageSize, attempt]);

  function filter(query: string, type: string) {
    if (query === q && type === kind && page === 0) return;
    setQ(query);
    setKind(type);
    setPage(0);
    setLoading(true);
  }
  return (
    <>
      <div className="admin-head">
        <div>
          <h2>审计日志</h2>
          <div className="sub">
            按时间倒序展示操作记录。选择操作者可查看相关记录。
          </div>
        </div>
        <button
          className="pill-btn"
          disabled={loading}
          onClick={() => retry((v) => v + 1)}
        >
          刷新
        </button>
      </div>
      <div className="adm-tab-tools">
        <input
          type="search"
          aria-label="搜索审计日志"
          placeholder="搜索操作代码、对象或操作者"
          value={q}
          onChange={(e) => filter(e.target.value, kind)}
        />
        <select
          aria-label="按对象类型筛选"
          value={kind}
          onChange={(e) => filter(q, e.target.value)}
        >
          <option value="">全部类型</option>
          {AUDIT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <select
          aria-label="每页记录数"
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setLoading(true);
            setPage(0);
          }}
        >
          {[20, 50, 100, 200].map((n) => (
            <option key={n} value={n}>
              每页 {n} 条
            </option>
          ))}
        </select>
        {(q || kind) && (
          <button className="pill-btn" onClick={() => filter("", "")}>
            清除筛选
          </button>
        )}
      </div>
      <table className="admin-table" aria-label="审计日志" aria-busy={loading}>
        <thead>
          <tr>
            <th>时间</th>
            <th>操作者</th>
            <th>行为</th>
            <th>类型</th>
            <th>对象</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={5}>加载中…</td>
            </tr>
          ) : error ? (
            <tr>
              <td colSpan={5}>
                <span role="alert">日志加载失败</span>{" "}
                <button
                  className="pill-btn"
                  onClick={() => retry((v) => v + 1)}
                >
                  重试
                </button>
              </td>
            </tr>
          ) : !logs.length ? (
            <tr>
              <td colSpan={5}>
                {q || kind ? "没有符合条件的记录" : "暂无审计记录"}
              </td>
            </tr>
          ) : (
            logs.map((l) => {
              const actor = l.actorName;
              const detail =
                l.detail &&
                typeof l.detail === "object" &&
                Object.keys(l.detail).length
                  ? JSON.stringify(
                      l.detail,
                      (key, value) =>
                        /password|secret|token|authorization|cookie/i.test(key)
                          ? "••••"
                          : value,
                      2,
                    )
                  : null;
              return (
                <tr key={l.id}>
                  <td>{new Date(l.ts).toLocaleString()}</td>
                  <td>
                    {actor ? (
                      <button
                        type="button"
                        className="adm-actor"
                        title="按操作者筛选"
                        onClick={() => filter(actor, kind)}
                      >
                        {humanizeAuditActor(actor)}
                      </button>
                    ) : (
                      humanizeAuditActor(null)
                    )}
                  </td>
                  <td title={l.action}>
                    {humanizeAuditAction(l.action)}
                    {detail && (
                      <details className="adm-audit-detail">
                        <summary>详情</summary>
                        <pre>{detail}</pre>
                      </details>
                    )}
                  </td>
                  <td>
                    {AUDIT_KINDS.find((k) => k.id === l.kind)?.label ?? l.kind}
                  </td>
                  <td style={{ overflowWrap: "anywhere" }}>
                    {l.target || "—"}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      <div className="adm-tab-pager">
        <button
          className="pill-btn"
          disabled={page === 0 || loading}
          onClick={() => {
            setPage(page - 1);
            setLoading(true);
          }}
        >
          上一页
        </button>
        <span role="status">
          第 {page + 1} 页
          {!loading &&
            !error &&
            logs.length > 0 &&
            ` · 第 ${page * pageSize + 1}–${page * pageSize + logs.length} 条`}
        </span>
        <button
          className="pill-btn"
          disabled={loading || !hasNext}
          onClick={() => {
            setPage(page + 1);
            setLoading(true);
          }}
        >
          下一页
        </button>
      </div>
    </>
  );
};
export default AdminAudit;
