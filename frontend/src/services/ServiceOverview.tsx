import { ProjectIcon } from "./ProjectIcon";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import {
  serviceApi,
  type Directory,
  type History,
  type Network,
  type Sample,
  type Service,
  type Target,
} from "./api";
import { chooseScope, resolveEndpoint, validAddress } from "./network";
import { LatencyChart } from "./LatencyChart";
import "./ServiceOverview.css";

interface Props {
  spacePicker?: ReactNode;
  onDiscover?: () => void;
  onManageSpace?: () => void;
  onShowAll?: () => void;
  initialSelection?: string;
  directory: Directory;
  network: Network;
  onNetwork: (network: Network) => void;
  onCreate: () => void;
  onEdit: (s: Service) => void;
  onDelete: (s: Service) => void;
  onCheck: (s: Service) => Promise<void>;
  onRefresh: () => void;
  refreshing: boolean;
  admin: boolean;
}

const networks = { auto: "自动", external: "外网", internal: "内网" };
const states = {
  up: "可用",
  slow: "响应慢",
  down: "不可用",
  stale: "数据过期",
  unknown: "待检查",
  maintenance: "维护中",
  none: "未监控",
};
type State = keyof typeof states;
const pageSize = 6;
const format = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const stamp = (s: Sample) => format.format(s.checkedAt * 1000);
const stateOf = (s: Service, sample: Sample | null): State =>
  s.maintenance ? "maintenance" : (sample?.state ?? "none");
const needsAttention = (state: State) =>
  state === "down" ||
  state === "slow" ||
  state === "stale" ||
  state === "unknown";

function Status({ state }: { state: State }) {
  return (
    <span className="svc-state" data-health={state}>
      {states[state]}
    </span>
  );
}

function glyph(s: Service) {
  const name = s.name + " " + s.category;
  if (/navhub/i.test(s.name)) return "grid";
  if (/uptime|kuma|beszel|prometheus/i.test(s.name)) return "activity";
  if (/端口|tcp|网关|dns|proxy/i.test(s.name)) return "globe";
  if (/相册|照片|immich|photo/i.test(name)) return "image";
  if (/电影|视频|影音|plex|jellyfin/i.test(name)) return "video";
  if (/文档|笔记|wiki|docs/i.test(name)) return "book";
  if (/音乐|music/i.test(name)) return "music";
  if (/存储|网盘|nas|cloud/i.test(name)) return "cloud";
  if (/家庭|home/i.test(name)) return "home";
  if (/监控|端口|grafana|uptime/i.test(name)) return "activity";
  if (/开发|git|code/i.test(name)) return "code";
  return "grid";
}

function ServiceMark({
  service,
  targets,
}: {
  service: Service;
  targets: Target[];
}) {
  const icon = glyph(service);
  return (
    <span className="svc-icon" data-glyph={icon} aria-hidden="true">
      <ProjectIcon
        service={service}
        targets={targets}
        size={40}
        fallback={<Icon name={icon} size={20} stroke={1.95} />}
      />
    </span>
  );
}

function Reading({
  service,
  scope,
  target,
  active,
}: {
  service: Service;
  scope: Sample["scope"];
  target?: Target;
  active: boolean;
}) {
  const sample = service[scope];
  const address = scope === "external" ? service.publicUrl : service.localUrl;
  const state = stateOf(service, sample);
  const editable = service.canEdit;
  const days = editable ? sample?.certDays : null;
  return (
    <div className="svc-reading" data-scope={scope}>
      <div className="svc-line">
        <b>
          <Icon name={scope === "external" ? "globe" : "home"} size={15} />
          {networks[scope]}
          {active && <small>当前入口</small>}
        </b>
        <Status state={state} />
      </div>
      {editable && target && (
        <div className="svc-source">
          {target.label} · {target.kind} · {target.intervalSecs} 秒
        </div>
      )}
      {!target && validAddress(address) && (
        <div className="svc-host">{new URL(address).host}</div>
      )}
      {sample && (
        <>
          {sample.checkedAt > 0 && (
            <div className="svc-sample">
              {editable && sample.latencyMs != null && (
                <strong>{sample.latencyMs + " ms"}</strong>
              )}
              {editable && sample.httpStatus != null && (
                <span>{"HTTP " + sample.httpStatus}</span>
              )}
              <time
                dateTime={new Date(sample.checkedAt * 1000).toISOString()}
                title={stamp(sample)}
              >
                {stamp(sample)}
              </time>
            </div>
          )}
          {editable && sample.reason && (
            <div data-health={state}>{sample.reason}</div>
          )}
          {days != null && (
            <div data-health={days <= 0 ? "down" : days <= 14 ? "slow" : "up"}>
              证书
              {days < 0
                ? "已过期"
                : days === 0
                  ? "不足 1 天"
                  : "剩余 " + days + " 天"}
            </div>
          )}
          {editable && Object.keys(sample.metrics).length > 0 && (
            <dl className="svc-metrics">
              {Object.entries(sample.metrics).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </div>
  );
}

function Availability({
  scope,
  history,
}: {
  scope: Sample["scope"];
  history: History;
}) {
  const recent = history.samples
    .slice()
    .sort((a, b) => b.checkedAt - a.checkedAt)
    .slice(0, 24)
    .reverse();
  return (
    <>
      <LatencyChart samples={history.samples} />
      <div className="svc-uptime">
        <div className="svc-uptime-name">
          <b>{networks[scope]}可用率</b>
          <span>按有效样本计算</span>
        </div>
        {[history.uptime24h, history.uptime7d, history.uptime30d].map(
          (rate, i) => (
            <div key={i}>
              {["24 小时", "7 天", "30 天"][i]}
              <strong>{rate == null ? "—" : rate.toFixed(2) + "%"}</strong>
            </div>
          ),
        )}
      </div>
      {recent.length ? (
        <details className="svc-recent">
          <summary>
            最近 {recent.length} 条记录
            <span className="svc-bars" aria-hidden="true">
              {recent.map((s, i) => (
                <i
                  key={i}
                  data-health={s.state}
                  title={
                    networks[s.scope] +
                    " · " +
                    stamp(s) +
                    " · " +
                    states[s.state]
                  }
                />
              ))}
            </span>
          </summary>
          <ol>
            {recent
              .slice()
              .reverse()
              .map((s, i) => (
                <li key={i} className="svc-line">
                  <span>
                    {networks[s.scope]} · {stamp(s)}
                  </span>
                  <span>{s.latencyMs != null && s.latencyMs + " ms"}</span>
                  <Status state={s.state} />
                </li>
              ))}
          </ol>
        </details>
      ) : (
        <span>暂无检查记录</span>
      )}
    </>
  );
}

function Timeline({ service }: { service: Service }) {
  const { id, external, internal } = service;
  const [history, setHistory] = useState<History>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  // Refresh only when either sample changes. The parent remounts on target changes.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    serviceApi
      .history(id, signal)
      .then((result) => {
        if (!signal.aborted) {
          setHistory(result);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, external?.checkedAt, internal?.checkedAt, retry]);
  return (
    <div className="svc-history">
      {failed ? (
        <button
          className="svc-btn"
          onClick={() => {
            setFailed(false);
            setRetry((n) => n + 1);
          }}
        >
          记录暂不可用，重试
        </button>
      ) : history ? (
        <Availability
          scope={service.publicTarget ? "external" : "internal"}
          history={history}
        />
      ) : (
        <span role="status">正在读取检查记录…</span>
      )}
    </div>
  );
}

type Row = {
  service: Service;
  endpoint: ReturnType<typeof resolveEndpoint>;
  state: State;
};
function ServiceDetail({ row, props }: { row: Row; props: Props }) {
  const { service: s, endpoint } = row;
  const { directory, onEdit, onDelete, onCheck } = props;
  const [checking, setChecking] = useState(false);
  const monitored = s.canEdit && !!(s.publicTarget || s.localTarget);
  async function check() {
    setChecking(true);
    try {
      await onCheck(s);
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <div className="svc-line svc-wrap">
        <div className="svc-title">
          <ServiceMark service={s} targets={directory.targets} />
          <strong>{s.name}</strong>
          <span>
            {import.meta.env.MODE === "demo"
              ? "示例"
              : s.canEdit
                ? s.shared
                  ? "已共享"
                  : "仅自己"
                : "共享 · 只读"}
          </span>
        </div>
        <div className="svc-actions">
          {monitored && (
            <button
              className="svc-btn"
              disabled={checking || s.maintenance}
              onClick={check}
            >
              <Icon name="activity" size={16} />
              {checking ? "提交中" : "立即检查"}
            </button>
          )}
          {s.canEdit && import.meta.env.MODE !== "demo" && (
            <>
              <button
                className="svc-btn"
                aria-label="编辑服务"
                title="编辑服务"
                onClick={() => onEdit(s)}
              >
                <Icon name="edit" size={16} />
              </button>
              <button
                className="svc-btn svc-delete"
                aria-label="删除服务"
                title="删除服务"
                onClick={() => onDelete(s)}
              >
                <Icon name="trash" size={16} />
              </button>
            </>
          )}
          {endpoint.url && import.meta.env.MODE !== "demo" && (
            <a
              className="svc-btn svc-primary"
              href={endpoint.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              打开{networks[endpoint.scope]}
              <Icon name="external" size={15} />
            </a>
          )}
        </div>
      </div>
      {s.description && <div className="svc-description">{s.description}</div>}
      {s.maintenance ? (
        <div>维护中，已暂停检查。</div>
      ) : s.external?.state === "down" && s.internal?.state === "up" ? (
        <div>外网不可用，内网检查正常。</div>
      ) : s.internal?.state === "down" && s.external?.state === "up" ? (
        <div>内网不可用，外网检查正常。</div>
      ) : null}
      {!endpoint.url && (
        <div>
          {s.localUrl && !s.publicUrl ? "仅支持内网访问" : "当前网络无可用入口"}
        </div>
      )}
      <div className="svc-data">
        {(["external", "internal"] as const).map((scope) => {
          const local = scope === "internal";
          const id = local ? s.localTarget : s.publicTarget;
          if (
            !(local ? s.localUrl : s.publicUrl) &&
            !s[scope] &&
            !(s.canEdit && id)
          )
            return null;
          return (
            <Reading
              key={scope}
              scope={scope}
              service={s}
              active={!!endpoint.url && scope === endpoint.scope}
              target={directory.targets.find((t) => t.id === id)}
            />
          );
        })}
      </div>
      {monitored && (
        <Timeline
          key={JSON.stringify([s.publicTarget, s.localTarget])}
          service={s}
        />
      )}
    </>
  );
}

export function ServiceOverview(props: Props) {
  const {
    directory: { items, localHosts, targets },
    admin,
    network,
    onNetwork,
    onRefresh,
    refreshing,
    onCreate,
  } = props;
  const detailId = useId();
  const list = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState(props.initialSelection ?? "");
  const scope = chooseScope(
    network,
    localHosts,
    globalThis.location?.hostname ?? "",
  );
  const rows = items.map((service) => {
    const endpoint = resolveEndpoint(service, network, localHosts);
    return {
      service,
      endpoint,
      state: stateOf(
        service,
        endpoint.url ? endpoint.sample : service.internal,
      ),
    };
  });
  const attention = (row: Row) => {
    const sample = row.endpoint.url
      ? row.endpoint.sample
      : row.service.internal;
    const days = row.service.canEdit ? sample?.certDays : null;
    return (
      needsAttention(row.state) ||
      (!row.service.maintenance && days != null && days <= 14)
    );
  };
  const issues = rows.filter(attention).length;
  const healthy = rows.filter((r) => r.state === "up").length;
  const categories = Array.from(
    new Set(items.map((s) => s.category).filter(Boolean)),
  );
  const activeCategory = categories.includes(category) ? category : "";
  const query = search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const { service: s, state } = row;
    return (
      (!activeCategory || s.category === activeCategory) &&
      (!filter ||
        (filter === "attention" ? attention(row) : state === filter)) &&
      (!query ||
        [s.name, s.category, s.description].some((v) =>
          v.toLowerCase().includes(query),
        ))
    );
  });
  const navigate = (id: string, offset: number) => {
    const next =
      filtered[filtered.findIndex((r) => r.service.id === id) + offset];
    if (!next) return;
    setSelected(next.service.id);
    requestAnimationFrame(() =>
      list.current
        ?.querySelector<HTMLButtonElement>('.svc-select[aria-pressed="true"]')
        ?.focus(),
    );
  };
  const index = Math.max(
    0,
    filtered.findIndex((r) => r.service.id === selected),
  );
  const current = filtered[index];
  const page = Math.floor(index / pageSize);
  const start = page * pageSize;
  return (
    <div className="svc-overview" data-placement={admin ? "admin" : "desktop"}>
      <div className="svc-line svc-wrap">
        {props.spacePicker}
        <div className="svc-actions">
          <div role="group" aria-label="访问网络" className="svc-net">
            {(["auto", "external", "internal"] as const).map((n) => (
              <button
                key={n}
                aria-pressed={network === n}
                onClick={() => onNetwork(n)}
              >
                {networks[n]}
                {n === "auto" && network === n && " · " + networks[scope]}
              </button>
            ))}
          </div>
          <button
            className="svc-btn"
            title="刷新"
            aria-label="刷新服务"
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={onRefresh}
          >
            <Icon name="refresh" size={16} />
          </button>
          {!!items.length && import.meta.env.MODE !== "demo" && (
            <button className="svc-btn svc-primary" onClick={onCreate}>
              <Icon name="plus" size={16} />
              添加服务
            </button>
          )}
        </div>
      </div>
      {!!items.length && (
        <div className="svc-split">
          <div className="svc-directory">
            <div className="svc-summary">
              <button
                type="button"
                aria-pressed={!filter && !search && !activeCategory}
                onClick={() => {
                  setFilter("");
                  setSearch("");
                  setCategory("");
                }}
                aria-label={"全部 " + items.length + " 项服务"}
              >
                <strong>{items.length}</strong> 项服务
              </button>
              <button
                type="button"
                aria-pressed={filter === "up"}
                onClick={() => setFilter(filter === "up" ? "" : "up")}
              >
                <i />
                {healthy} 项正常
              </button>
              <button
                type="button"
                aria-pressed={filter === "attention"}
                onClick={() =>
                  setFilter(filter === "attention" ? "" : "attention")
                }
                data-issue={issues > 0}
              >
                <i />
                {issues} 项需关注
              </button>
            </div>
            <div className="svc-filter">
              <label>
                <Icon name="search" size={16} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="搜索服务"
                  placeholder="搜索服务"
                />
              </label>
              <select
                aria-label="服务分类"
                value={activeCategory}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">全部分类</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select
                aria-label="服务状态"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="">全部状态</option>
                <option value="attention">需关注</option>
                {Object.entries(states).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="svc-grid" ref={list}>
              {filtered
                .slice(start, start + pageSize)
                .map(({ service: s, endpoint, state }) => (
                  <div className="svc-tile" key={s.id}>
                    <button
                      className="svc-select"
                      aria-controls={detailId}
                      aria-pressed={s === current.service}
                      onClick={() => setSelected(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                          e.preventDefault();
                          navigate(s.id, e.key === "ArrowDown" ? 1 : -1);
                        }
                      }}
                    >
                      <span className="svc-head">
                        <ServiceMark service={s} targets={targets} />
                        <span className="svc-label">
                          <strong>{s.name}</strong>
                          <span>
                            {s.category || "未分类"} ·{" "}
                            {endpoint.url
                              ? networks[endpoint.scope]
                              : s.localUrl
                                ? "仅内网"
                                : "无入口"}
                          </span>
                        </span>
                      </span>
                      <span className="svc-brief">
                        <Status state={state} />
                        {s.canEdit &&
                          !s.maintenance &&
                          endpoint.sample?.latencyMs != null && (
                            <span>{endpoint.sample.latencyMs} ms</span>
                          )}
                      </span>
                    </button>
                    {endpoint.url && import.meta.env.MODE !== "demo" && (
                      <a
                        className="svc-open"
                        href={endpoint.url}
                        aria-label={
                          "打开 " + s.name + " " + networks[endpoint.scope]
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Icon name="external" size={16} />
                      </a>
                    )}
                  </div>
                ))}
            </div>
            {filtered.length > pageSize && (
              <div className="svc-actions svc-pages">
                <button
                  className="svc-btn"
                  aria-label="上一页"
                  disabled={!page}
                  onClick={() =>
                    setSelected(filtered[start - pageSize].service.id)
                  }
                >
                  <Icon name="chevron-left" size={16} />
                </button>
                <span>
                  {page + 1} / {Math.ceil(filtered.length / pageSize)}
                </span>
                <button
                  className="svc-btn"
                  aria-label="下一页"
                  disabled={start + pageSize >= filtered.length}
                  onClick={() =>
                    setSelected(filtered[start + pageSize].service.id)
                  }
                >
                  <Icon name="chevron-right" size={16} />
                </button>
              </div>
            )}
          </div>
          {current ? (
            <section id={detailId} className="svc-detail" aria-label="服务详情">
              <ServiceDetail
                key={current.service.id}
                row={current}
                props={props}
              />
            </section>
          ) : (
            <div id={detailId} className="svc-empty">
              <span className="svc-icon">
                <Icon name="search" size={26} />
              </span>
              <strong>没有匹配的服务</strong>
              <button
                className="svc-btn"
                onClick={() => {
                  setSearch("");
                  setCategory("");
                  setFilter("");
                }}
              >
                清除筛选
              </button>
            </div>
          )}
        </div>
      )}
      {!items.length && (
        <div className="svc-empty svc-onboard">
          <div aria-hidden="true" className="svc-orbit">
            <span className="svc-icon" data-glyph="image">
              <Icon name="image" size={22} />
            </span>
            <span className="svc-icon" data-glyph="cloud">
              <Icon name="cloud" size={25} />
            </span>
            <span className="svc-icon" data-glyph="grid">
              <Icon name="grid" size={34} />
            </span>
            <span className="svc-icon" data-glyph="video">
              <Icon name="video" size={25} />
            </span>
            <span className="svc-icon" data-glyph="globe">
              <Icon name="globe" size={22} />
            </span>
          </div>
          {props.onShowAll ? (
            <>
              <strong>这个空间暂无可见服务</strong>
              <div className="svc-actions">
                {props.onManageSpace && (
                  <button
                    className="svc-btn svc-primary"
                    onClick={props.onManageSpace}
                  >
                    选择已有服务
                  </button>
                )}
                <button className="svc-btn" onClick={props.onShowAll}>
                  查看全部服务
                </button>
              </div>
            </>
          ) : (
            <>
              <strong>添加第一个服务</strong>
              <span>
                从桌面网站或访问地址开始，集中查看内外网状态和响应时间。
              </span>
              <div className="svc-actions">
                <button className="svc-btn svc-primary" onClick={onCreate}>
                  <Icon name="plus" size={16} />
                  添加服务
                </button>
                {props.onDiscover && (
                  <button className="svc-btn" onClick={props.onDiscover}>
                    从 Docker 导入
                    <Icon name="arrow-right" size={15} />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
