export const leagues: Record<string, string> = {
  "eng.1": "英超",
  "esp.1": "西甲",
  "ger.1": "德甲",
  "ita.1": "意甲",
  "fra.1": "法甲",
};
export const tickers: Record<string, string> = {
  AAPL: "苹果",
  MSFT: "微软",
  NVDA: "英伟达",
  TSLA: "特斯拉",
  AMZN: "亚马逊",
  GOOGL: "谷歌",
  META: "Meta",
  AMD: "超威半导体",
  BABA: "阿里巴巴",
  TSM: "台积电",
  sh600519: "贵州茅台",
  sh601318: "中国平安",
  sh600036: "招商银行",
  sh688981: "中芯国际",
  sz000001: "平安银行",
  sz300750: "宁德时代",
  sz002594: "比亚迪",
  hk00700: "腾讯控股",
  hk09988: "阿里巴巴",
  hk01810: "小米集团",
};
export interface Quote {
  symbol: string;
  price: number;
  change: number;
  date: string;
}
export interface Rates {
  rates: Record<string, number>;
  date: string;
}
export interface Headline {
  title: string;
  url: string;
  time: string | null;
}
interface Team {
  short: string;
  name: string;
  score: string | null;
}
export interface Match {
  date: string;
  home: Team;
  away: Team;
  state: string;
  phase?: string | null;
  clock?: string | null;
  period?: number | null;
}

export function watchlist(input: unknown) {
  const valid = Array.isArray(input)
    ? Array.from(
        new Set(
          input.filter(
            (v): v is string =>
              typeof v === "string" && Object.hasOwn(tickers, v),
          ),
        ),
      )
    : [];
  return valid.length ? valid.slice(0, 8) : ["AAPL", "MSFT", "NVDA"];
}

export function convert(
  amount: string,
  from: string,
  to: string,
  rates: Rates["rates"],
): number | null {
  const value = Number(amount);
  if (!amount.trim() || value < 0 || !(rates[from] > 0) || !(rates[to] > 0))
    return null;
  const result = (value / rates[from]) * rates[to];
  return Number.isFinite(result) ? result : null;
}

export function matchStatus(game: Match, nba: boolean) {
  if (game.phase === "STATUS_POSTPONED") return "延期";
  if (game.phase === "STATUS_CANCELED") return "取消";
  if (game.phase === "STATUS_HALFTIME") return "中场";
  if (game.state === "post") return "已结束";
  if (game.state !== "in") return "未开始";
  const period = game.period || 1;
  return [
    nba
      ? period > 4
        ? "加时 " + (period - 4)
        : "第 " + period + " 节"
      : "进行中",
    game.clock,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function displayTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
