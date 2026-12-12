import { useState, type ReactNode } from "react";
import { Icon } from "../Icon";
import type { WallpaperSourceView, IconAssetSourceView } from "../../types";
import "./asset-library.css";

type Source = WallpaperSourceView | IconAssetSourceView;

function originOf(siteUrl: string) {
  try {
    const url = new URL(siteUrl.split(/[\s,]/)[0]);
    return ["https:", "http:"].includes(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

export function AssetSources<T extends Source>({
  sources,
  loading,
  selectedSourceId,
  fetching,
  onSelect,
  onToggleEnabled,
  onTriggerFetch,
  onEdit,
  onDelete,
  uploadingTo,
  onUpload,
  uploadProgress,
}: {
  sources: T[];
  loading: boolean;
  selectedSourceId: string | null;
  fetching: string | null;
  onSelect: (source: T) => void;
  onToggleEnabled: (source: T) => void;
  onTriggerFetch: (source: T) => void;
  onEdit: (source: T) => void;
  onDelete: (id: string) => void;
  uploadingTo?: string | null;
  onUpload?: (id: string) => void;
  uploadProgress?: { overallPercent: number } | null;
}) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const enabled = sources.filter((source) => source.enabled).length;
  const filtered = sources.filter(
    (src) =>
      (!state || src.enabled === (state === "on")) &&
      [src.name, src.scraperType, originOf(src.siteUrl) ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="al-sources">
      <header className="al-tools">
        <h3>
          来源{" "}
          <small>
            {enabled} / {sources.length} 已启用
          </small>
        </h3>
        <input
          type="search"
          aria-label="搜索来源"
          placeholder="名称、类型或域名"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="来源状态"
          value={state}
          onChange={(e) => setState(e.target.value)}
        >
          <option value="">全部状态</option>
          <option value="on">已启用</option>
          <option value="off">已停用</option>
        </select>
      </header>
      {loading || !filtered.length ? (
        <LibraryEmpty
          loading={loading}
          label={
            sources.length
              ? "没有匹配的来源"
              : onUpload
                ? "暂无壁纸来源，可添加在线来源或手动上传库"
                : "暂无在线来源，可添加 Iconify 图标集合"
          }
          onClear={
            query || state
              ? () => {
                  setQuery("");
                  setState("");
                }
              : undefined
          }
        />
      ) : (
        <div className="al-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                {[
                  "来源名称",
                  "资源数",
                  "抓取策略",
                  "上次抓取",
                  "状态",
                  "操作",
                ].map((heading) => (
                  <th key={heading}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((src) => {
                const manual = !!onUpload && src.scraperType === "manual";
                const selected = selectedSourceId === src.id;
                const origin = manual ? null : originOf(src.siteUrl);
                const busy = fetching === src.id || uploadingTo === src.id;
                return (
                  <tr key={src.id} data-selected={selected}>
                    <td>
                      <div className="al-label">
                        <button
                          type="button"
                          title={selected ? "取消来源筛选" : "按此来源筛选"}
                          aria-pressed={selected}
                          onClick={() => onSelect(src)}
                        >
                          {src.name}
                        </button>
                        {origin && (
                          <a
                            href={origin}
                            rel="noopener noreferrer"
                            target="_blank"
                            aria-label={"访问 " + src.name + " 官网"}
                          >
                            <Icon name="external" size={13} />
                          </a>
                        )}
                      </div>
                      <small>{manual ? "手动上传" : src.scraperType}</small>
                    </td>
                    <td>{(src.totalFetched ?? 0).toLocaleString()}</td>
                    <td>
                      {manual ? (
                        "手动上传"
                      ) : (
                        <>
                          每 {src.fetchIntervalHours} 小时 ·{" "}
                          {src.fetchBatchSize} 个
                          <small>缓存 {src.cacheTtlHours} 小时</small>
                        </>
                      )}
                    </td>
                    <td>
                      {src.lastFetchedAt
                        ? new Date(src.lastFetchedAt).toLocaleString("zh-CN", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="al-status"
                        role="switch"
                        aria-label={"启用 " + src.name}
                        disabled={busy}
                        aria-checked={src.enabled}
                        onClick={() => onToggleEnabled(src)}
                      >
                        {src.enabled ? "启用" : "停用"}
                      </button>
                    </td>
                    <td>
                      <div className="al-buttons">
                        <button
                          type="button"
                          className="pill-btn"
                          disabled={manual ? !!uploadingTo : !!fetching}
                          onClick={() =>
                            manual ? onUpload(src.id) : onTriggerFetch(src)
                          }
                        >
                          {busy
                            ? manual
                              ? `上传 ${uploadProgress?.overallPercent ?? 0}%`
                              : "抓取中…"
                            : manual
                              ? "上传壁纸"
                              : "立即抓取"}
                        </button>
                        <button
                          type="button"
                          className="pill-btn"
                          disabled={busy}
                          onClick={() => onEdit(src)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="pill-btn danger"
                          disabled={busy}
                          onClick={() => onDelete(src.id)}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function LibraryEmpty({
  label,
  loading,
  onClear,
}: {
  label: string;
  loading: boolean;
  onClear?: () => void;
}) {
  return (
    <div className="al-empty" role="status">
      <Icon name={loading ? "refresh" : "folder"} size={21} />
      {loading ? "加载中…" : label}
      {!loading && onClear && (
        <button className="pill-btn" type="button" onClick={onClear}>
          清除筛选
        </button>
      )}
    </div>
  );
}
export function LibraryPager({
  page,
  total,
  size,
  onPrev,
  onNext,
}: {
  page: number;
  total: number;
  size: number;
  onPrev: () => void;
  onNext: () => void;
}) {
  const count = Math.max(1, Math.ceil(total / size));
  if (count <= 1 && page === 0) return null;
  return (
    <div className="al-pager">
      <button
        type="button"
        className="pill-btn"
        disabled={!page}
        onClick={onPrev}
      >
        上一页
      </button>
      <span>
        第 {page + 1} / {count} 页
      </span>
      <button
        type="button"
        className="pill-btn"
        disabled={page + 1 >= count}
        onClick={onNext}
      >
        下一页
      </button>
    </div>
  );
}

type BaseForm = Pick<
  Source,
  | "name"
  | "siteUrl"
  | "enabled"
  | "fetchBatchSize"
  | "cacheTtlHours"
  | "fetchIntervalHours"
  | "scraperType"
  | "sourceType"
>;
export function LibraryForm({
  kind,
  form,
  change,
  submitting,
  editingId,
  onCancel,
  onSubmit,
  children,
  maxBatch = 200,
}: {
  kind: "壁纸" | "图标";
  form: BaseForm;
  change: (patch: Partial<BaseForm>) => void;
  submitting: boolean;
  editingId: string | null;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
  children: ReactNode;
  maxBatch?: number;
}) {
  const manual = form.scraperType === "manual" && kind === "壁纸";
  return (
    <div className="al-library">
      <div className="admin-head">
        <div>
          <h2>
            {editingId ? "编辑" : "添加"}
            {kind}来源
          </h2>
          <div className="sub">
            {manual
              ? "添加后在来源列表上传图片或视频。"
              : "保存后可返回来源列表，手动抓取首批资源。"}
          </div>
        </div>
        <button
          disabled={submitting}
          type="button"
          className="pill-btn"
          onClick={onCancel}
        >
          <Icon name="chevron-left" size={14} />
          返回列表
        </button>
      </div>
      <form className="al-form" onSubmit={onSubmit}>
        <fieldset disabled={submitting}>
          <label>
            来源名称
            <input
              required
              value={form.name}
              placeholder={kind + "来源名称"}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          {children}
          {!manual && (
            <div className="al-config">
              {(
                [
                  ["fetchBatchSize", "单次抓取数量"],
                  ["cacheTtlHours", "缓存时长（小时）"],
                  ["fetchIntervalHours", "抓取间隔（小时）"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    required
                    min={1}
                    type="number"
                    max={key === "fetchBatchSize" ? maxBatch : undefined}
                    value={form[key] || ""}
                    onChange={(e) => change({ [key]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
          )}
          <label className="al-enabled">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            启用来源
          </label>
        </fieldset>
        <div className="al-buttons">
          <button
            className="pill-btn"
            type="button"
            disabled={submitting}
            onClick={onCancel}
          >
            取消
          </button>
          <button
            className="pill-btn primary"
            type="submit"
            disabled={submitting}
          >
            {submitting ? "保存中…" : editingId ? "保存修改" : "添加来源"}
          </button>
        </div>
      </form>
    </div>
  );
}
