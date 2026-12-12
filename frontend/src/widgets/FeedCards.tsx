import { useState, type ReactNode } from "react";
import { api } from "../api";
import type { WidgetView } from "../types";
import starter from "../constants/starterGroups.json";
import { Icon } from "../components/Icon";
import { useWidgetData } from "../hooks/useWidgetData";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import { useWorkspace } from "../hooks/useWorkspace";
import { isPreview } from "./types";
import {
  convert,
  displayTime,
  leagues,
  matchStatus,
  tickers,
  watchlist,
  type Quote,
  type Match,
  type Rates,
  type Headline,
} from "./feedModels";
import "./feeds.css";

interface Config {
  symbols?: string[];
  league?: string;
  from?: string;
  to?: string;
  channel?: string;
  category?: string;
}
const defaults: Config = {};
const isDemo = import.meta.env.MODE === "demo";
const assetBase = import.meta.env.BASE_URL;
interface Props {
  kind: string;
  w?: WidgetView;
  detail?: boolean;
}

interface SourceProps<T> extends Props {
  source: string;
  title: string;
  label: string;
  sample: T;
  controls?: ReactNode;
  children: (value: T) => ReactNode;
}

function Source<T>({
  w,
  source,
  title,
  label,
  sample,
  detail,
  children,
  controls,
}: SourceProps<T>) {
  const { isGuest } = useWorkspace();
  const preview = isDemo || isPreview(w);
  const live = !preview && !isGuest;
  const refreshMs =
    source === "exchange"
      ? 3600000
      : source === "top" || source === "hn"
        ? 300000
        : 60000;
  const { data, error, loading, refresh } = useWidgetData(
    async (signal) => {
      const result = await api.feed<T>(source, signal);
      if (result.data === null && (source === "top" || source === "hn")) {
        const alternative = await api.feed<T>(
          source === "top" ? "hn" : "top",
          signal,
        );
        if (alternative.data !== null)
          return { ...alternative, requested: source };
      }
      return { ...result, requested: source };
    },
    [source],
    { enabled: live, cacheKey: "feed:" + source, refreshMs },
  );
  const snapshot = live && data?.requested === source ? data : null;
  const value = preview ? sample : snapshot?.data;
  const stale = !!(value && (snapshot?.stale || error));
  const stamp = snapshot?.fetchedAt
    ? displayTime(new Date(snapshot.fetchedAt * 1000).toISOString())
    : "";
  const fallback =
    snapshot && snapshot.source !== source
      ? snapshot.source === "top"
        ? "IT 之家"
        : "Hacker News"
      : "";
  const status = preview
    ? "示例"
    : stale
      ? [fallback, "缓存"].filter(Boolean).join(" · ")
      : snapshot?.data
        ? fallback || label
        : "";
  return (
    <>
      <div className="feed-head">
        <strong>{title}</strong>
        {status && <small className={stale ? "is-stale" : ""}>{status}</small>}
        {live && detail && (
          <button
            type="button"
            onClick={refresh}
            aria-label="刷新数据"
            disabled={loading}
          >
            <Icon name="refresh" size={15} />
          </button>
        )}
      </div>
      {controls}
      {value ? (
        children(value)
      ) : (
        <div className="feed-empty" role="status">
          {!live
            ? "登录后查看"
            : loading || (!snapshot && !error)
              ? "正在获取数据…"
              : "数据暂不可用"}
          {live && !loading && (error || snapshot) && (
            <button type="button" onClick={refresh}>
              重试
            </button>
          )}
        </div>
      )}
      {detail && (
        <div className="feed-note">
          {fallback ? label + " 暂不可用，显示 " + fallback : label}
          {preview ? " · 示例数据" : stamp ? " · 获取于 " + stamp : ""}
          {stale ? " · 暂时无法更新，显示上次结果" : ""}
        </div>
      )}
    </>
  );
}

const sampleQuotes: Quote[] = [
  { symbol: "AAPL", price: 218.47, change: 1.08, date: "示例" },
  { symbol: "MSFT", price: 420.85, change: -0.74, date: "示例" },
  { symbol: "NVDA", price: 124.06, change: 2.16, date: "示例" },
];

function currency(symbol: string) {
  return symbol.startsWith("hk")
    ? "HKD"
    : /^s[hz]/.test(symbol)
      ? "CNY"
      : "USD";
}
function Stocks(props: Props) {
  const { config, update } = useWidgetConfig<Config>(props.w, defaults);
  const selection = watchlist(config.symbols);
  const [query, setQuery] = useState("");
  const controls = props.detail && (
    <div className="feed-picks">
      <input
        type="search"
        aria-label="筛选自选股"
        placeholder="按名称或代码筛选 · 最多选 8 只"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="feed-chips">
        {Object.entries(tickers)
          .filter(([id, name]) =>
            (id + name).toLowerCase().includes(query.trim().toLowerCase()),
          )
          .map(([id, name]) => {
            const active = selection.includes(id);
            return (
              <button
                type="button"
                key={id}
                aria-pressed={active}
                disabled={
                  active ? selection.length === 1 : selection.length >= 8
                }
                onClick={() =>
                  update({
                    symbols: active
                      ? selection.filter((v) => v !== id)
                      : [...selection, id],
                  })
                }
              >
                {name} · {id}
              </button>
            );
          })}
      </div>
    </div>
  );
  return (
    <Source
      {...props}
      source="stocks"
      title="自选股"
      label="腾讯行情"
      controls={controls}
      sample={sampleQuotes}
    >
      {(rows) => (
        <>
          <div className="feed-quotes">
            {selection.map((id) => {
              const q = rows.find((v) => v.symbol === id);
              return (
                <div key={id} className="feed-quote">
                  <span>
                    <strong>{id.toUpperCase()}</strong>
                    <small>{tickers[id]}</small>
                  </span>
                  <span>
                    {q ? q.price.toFixed(2) : "—"}
                    {props.detail && (
                      <small>
                        {currency(id)} · {q?.date ?? "暂无报价"}
                      </small>
                    )}
                  </span>
                  <b data-gain={q ? Math.sign(q.change) : 0}>
                    {q
                      ? (q.change > 0 ? "+" : "") + q.change.toFixed(2) + "%"
                      : "—"}
                  </b>
                </div>
              );
            })}
          </div>
          {props.detail && (
            <small>报价可能延迟，时间为当地市场时间。红涨绿跌。</small>
          )}
        </>
      )}
    </Source>
  );
}

const sampleRates: Rates = {
  date: "示例",
  rates: { USD: 1, CNY: 7.18, EUR: 0.89, JPY: 148.33, GBP: 0.74, HKD: 7.78 },
};
const rateFormat = new Intl.NumberFormat("zh-CN", {
  maximumSignificantDigits: 7,
});
function Exchange(props: Props) {
  const { config, update } = useWidgetConfig<Config>(props.w, defaults);
  const [amount, setAmount] = useState("1");
  return (
    <Source
      {...props}
      source="exchange"
      title="汇率换算"
      label="Frankfurter"
      sample={sampleRates}
    >
      {({ rates, date }) => {
        const from =
          config.from && Object.hasOwn(rates, config.from)
            ? config.from
            : "USD";
        const to =
          config.to && Object.hasOwn(rates, config.to) ? config.to : "CNY";
        const select = (side: "from" | "to") => (
          <select
            aria-label={side === "from" ? "原币种" : "目标币种"}
            value={side === "from" ? from : to}
            onChange={(e) => update({ [side]: e.target.value })}
          >
            {Object.keys(rates)
              .sort()
              .map((code) => (
                <option key={code}>{code}</option>
              ))}
          </select>
        );
        const result = convert(amount, from, to, rates);
        return (
          <div className="feed-fx">
            <div>
              {select("from")}
              <input
                type="number"
                aria-label="换算金额"
                min="0"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <button
              type="button"
              aria-label="交换币种"
              onClick={() => update({ from: to, to: from })}
            >
              <Icon name="repeat" size={17} />
            </button>
            <div>
              {select("to")}
              <output>
                {result === null ? "—" : rateFormat.format(result)}
              </output>
            </div>
            <small>{date} · 参考汇率</small>
          </div>
        );
      }}
    </Source>
  );
}

function sampleMatch(basketball: boolean): Match {
  return {
    date: "2026-09-20T12:00:00Z",
    state: "in",
    clock: basketball ? "07:42" : "63′",
    period: 3,
    home: basketball
      ? { short: "BOS", name: "Celtics", score: "82" }
      : { short: "ARS", name: "Arsenal", score: "2" },
    away: basketball
      ? { short: "LAL", name: "Lakers", score: "79" }
      : { short: "LIV", name: "Liverpool", score: "1" },
  };
}
function Scores(props: Props) {
  const { config, update } = useWidgetConfig<Config>(props.w, defaults);
  const basketball = props.kind === "nba";
  const source = basketball
    ? "nba"
    : config.league && Object.hasOwn(leagues, config.league)
      ? config.league
      : "eng.1";
  const [index, setIndex] = useState(0);
  const controls = !basketball && props.detail && (
    <div className="feed-chips">
      {Object.entries(leagues).map(([key, name]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === source}
          onClick={() => {
            update({ league: key });
            setIndex(0);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
  return (
    <Source
      {...props}
      key={source}
      source={source}
      title={basketball ? "NBA" : leagues[source]}
      label="ESPN"
      controls={controls}
      sample={[sampleMatch(basketball)]}
    >
      {(games) => {
        if (!games.length) return <div className="feed-empty">暂无赛程</div>;
        const current = index % games.length;
        const selected = props.detail ? games : [games[current]];
        return (
          <>
            {selected.map(({ home, away, ...rest }, i) => {
              const active = rest.state === "in";
              const status = matchStatus({ ...rest, home, away }, basketball);
              return (
                <div key={i} className="feed-game">
                  <div>
                    <strong>{home.short}</strong>
                    <small>{home.name}</small>
                  </div>
                  <div>
                    <small className={active ? "is-live" : ""}>{status}</small>
                    <b>
                      {rest.state === "pre"
                        ? "VS"
                        : (home.score ?? "–") + " : " + (away.score ?? "–")}
                    </b>
                    <small>{displayTime(rest.date)}</small>
                  </div>
                  <div>
                    <strong>{away.short}</strong>
                    <small>{away.name}</small>
                  </div>
                </div>
              );
            })}
            {!props.detail && games.length > 1 && (
              <div className="feed-pages">
                <button
                  type="button"
                  aria-label="上一场"
                  onClick={() =>
                    setIndex((current + games.length - 1) % games.length)
                  }
                >
                  <Icon name="chevron-left" size={14} />
                </button>
                {current + 1} / {games.length}
                <button
                  type="button"
                  aria-label="下一场"
                  onClick={() => setIndex(current + 1)}
                >
                  <Icon name="chevron-right" size={14} />
                </button>
              </div>
            )}
          </>
        );
      }}
    </Source>
  );
}

const sampleNews: Headline[] = [
  "端侧 AI 如何改变常用工具",
  "开发者的开源项目精选",
  "从日常任务开始整理浏览器",
  "设计师分享桌面配色技巧",
].map((title) => ({ title, time: null, url: "" }));
function News(props: Props) {
  const { config, update } = useWidgetConfig<Config>(props.w, defaults);
  const channel = config.channel === "hn" ? "hn" : "top";
  const controls = props.detail && (
    <div className="feed-chips">
      {["top", "hn"].map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={channel === c}
          onClick={() => update({ channel: c })}
        >
          {c === "top" ? "IT 之家" : "Hacker News"}
        </button>
      ))}
    </div>
  );
  return (
    <Source
      {...props}
      key={channel}
      source={channel}
      title="新闻"
      label={channel === "hn" ? "Hacker News" : "IT 之家"}
      controls={controls}
      sample={sampleNews}
    >
      {(rows) => (
        <div className="feed-news">
          {rows.slice(0, props.detail ? 16 : 5).map((row, i) => (
            <div key={i}>
              <b>{String(i + 1).padStart(2, "0")}</b>
              {row.url.startsWith("https://") ? (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={row.title}
                >
                  {row.title}
                </a>
              ) : (
                <span>{row.title}</span>
              )}
              {props.detail && <small>{displayTime(row.time)}</small>}
            </div>
          ))}
        </div>
      )}
    </Source>
  );
}

const sections = ["all", ...starter.map((g) => g.icon)];
const sites = starter[0].sites
  .flatMap((_, i) => starter.map((g) => ({ ...g.sites[i], category: g.icon })))
  .filter((s) => s.id);
function Apps(props: Props) {
  const { config, update } = useWidgetConfig<Config>(props.w, defaults);
  const category =
    config.category && sections.includes(config.category)
      ? config.category
      : "all";
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const results = sites.filter(
    (site) =>
      (category === "all" || site.category === category) &&
      (site.name + site.url).toLowerCase().includes(query.toLowerCase().trim()),
  );
  const pages = Math.ceil(results.length / 6);
  const start = props.detail ? 0 : (page % Math.max(1, pages)) * 6;
  return (
    <>
      <div className="feed-head">
        <strong>精品应用</strong>
        {!props.detail && pages > 1 && (
          <button
            type="button"
            aria-label="换一组应用"
            onClick={() => setPage((page + 1) % pages)}
          >
            <Icon name="refresh" size={15} />
          </button>
        )}
      </div>
      {props.detail && (
        <div className="feed-picks">
          <input
            aria-label="搜索应用"
            placeholder="应用名称或域名"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="feed-chips">
            {sections.map((id, i) => (
              <button
                type="button"
                key={id}
                aria-pressed={category === id}
                onClick={() => update({ category: id })}
              >
                {i === 0 ? "全部" : starter[i - 1].name}
              </button>
            ))}
          </div>
        </div>
      )}
      {!results.length ? (
        <div className="feed-empty">没有匹配的应用</div>
      ) : (
        <div className="feed-apps">
          {results
            .slice(start, props.detail ? undefined : start + 6)
            .map((site) => (
              <a
                key={site.id}
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  width={38}
                  height={38}
                  src={assetBase + "brands/" + site.id + ".svg"}
                  alt=""
                />
                <span>{site.name}</span>
              </a>
            ))}
        </div>
      )}
    </>
  );
}

export default function FeedCards(props: Props) {
  const Component =
    props.kind === "stocks"
      ? Stocks
      : props.kind === "news"
        ? News
        : props.kind === "exchange"
          ? Exchange
          : props.kind === "apps"
            ? Apps
            : Scores;
  return (
    <div
      className={props.detail ? "feed-detail" : "desk-card feed-tile"}
      data-feed={props.kind}
    >
      <div className="feed-body">
        <Component {...props} />
      </div>
    </div>
  );
}
