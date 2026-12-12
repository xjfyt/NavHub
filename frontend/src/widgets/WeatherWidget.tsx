import { api, type WeatherResp } from "../api";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import { useWidgetData } from "../hooks/useWidgetData";
import {
  TEMP_UNIT_LABEL,
  convertTempString,
  type TempUnit,
} from "./weatherFormat";
import { isPreview } from "./types";
import type { WidgetProps } from "./types";
import { WidgetEmpty } from "./WidgetEmpty";
import { friendlyWidgetError, isUnauthorizedError } from "./widgetErrors";
import { useWorkspace } from "../hooks/useWorkspace";

interface WeatherConfig {
  city?: string;
  /** WIDGET-6: 温度单位偏好(客户端展示换算),默认摄氏。 */
  unit?: TempUnit;
}

const DEFAULTS: WeatherConfig = { city: "", unit: "c" };

const exampleWeather: WeatherResp = {
  city: "北京",
  temp: "24°",
  cond: "⛅ 多云 · 体感 25°",
  humidity: "42%",
  wind: "东南风 8km/h",
  aqi: "—",
  source: "preview",
  hours: ["24°", "26°", "27°", "27°", "26°", "24°"].map((t, i) => ({
    h: 10 + i + ":00",
    t,
    i: ["⛅", "☀️", "☀️", "🌤️", "🌤️", "⛅"][i],
  })),
};

function useForecast(city: string, enabled = true) {
  return useWidgetData(
    async (signal) => {
      const forecast = await api.weather(
        city || undefined,
        undefined,
        undefined,
        signal,
      );
      // Older servers return a synthetic reading with HTTP 200. Never cache it as an observation.
      if (forecast.source === "static") throw new Error("weather unavailable");
      return forecast;
    },
    [city],
    { enabled, refreshMs: 30 * 60_000, cacheKey: `weather:${city || "auto"}` },
  );
}

function timeLabel(hour: string) {
  return /^\d{1,2}$/.test(hour) ? hour.padStart(2, "0") + ":00" : hour;
}

export const WeatherWidget = ({ w }: WidgetProps<WeatherConfig> = {}) => {
  const { isGuest } = useWorkspace();
  const { config, update } = useWidgetConfig<WeatherConfig>(w, DEFAULTS);
  const city = (config.city ?? "").trim();
  const unit: TempUnit = config.unit === "f" ? "f" : "c";
  const preview = isPreview(w);
  const { data: actual, loading, error, refresh } = useForecast(city, !preview);
  const data = preview ? exampleWeather : actual;
  if (error || !data) {
    const guestish = isGuest || !!(error && isUnauthorizedError(error));
    const title =
      loading || !error
        ? "正在获取天气…"
        : (city || "天气") + " · " + friendlyWidgetError(error, guestish);
    return (
      <div className="desk-card desk-weather">
        <div className="sky-empty">
          <WidgetEmpty
            title={title}
            cta={
              guestish || loading || !error || w?.readOnly
                ? undefined
                : "设置城市"
            }
            widgetId={w?.id}
          />
          {!loading && !guestish && error && (
            <button onClick={refresh}>重试</button>
          )}
        </div>
      </div>
    );
  }
  const [condition, feel] = convertTempString(data.cond, unit).split(" · ");
  const hours = data.hours ?? [];
  return (
    <div
      className="desk-card desk-weather"
      data-sky={
        /雨|雪|雷|雾|阴/.test(condition)
          ? "rain"
          : /晴/.test(condition)
            ? "clear"
            : "cloudy"
      }
    >
      <div className="sky-layout">
        <div className="sky-header">
          <strong>{data.city || city || "天气"}</strong>
          <button
            aria-label="切换温度单位"
            title="切换温度单位"
            onClick={() => update({ unit: unit === "c" ? "f" : "c" })}
          >
            {TEMP_UNIT_LABEL[unit]}
          </button>
        </div>
        <div className="sky-now">
          <b>{convertTempString(data.temp, unit)}</b>
          <div>
            <strong>{condition}</strong>
            <small>{feel}</small>
          </div>
        </div>
        <div className="sky-stats">
          <span>湿度 {data.humidity}</span>
          <span>{data.wind}</span>
          {data.aqi && data.aqi !== "—" && <span>AQI {data.aqi}</span>}
        </div>
        {hours.length > 0 && (
          <div className="sky-hours">
            {hours.slice(0, 6).map((hour, i) => (
              <div key={i}>
                <small>{timeLabel(hour.h)}</small>
                <span>{hour.i}</span>
                <strong>{convertTempString(hour.t, unit)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const WeatherDetail = ({ w }: WidgetProps<WeatherConfig> = {}) => {
  const { config } = useWidgetConfig<WeatherConfig>(w, DEFAULTS);
  const city = (config.city ?? "").trim();
  const unit: TempUnit = config.unit === "f" ? "f" : "c";
  const { data, error } = useForecast(city);
  if (error || !data)
    return (
      <div className="muted">
        {error
          ? friendlyWidgetError(error, isUnauthorizedError(error))
          : "正在获取天气…"}
      </div>
    );
  const hours = data.hours ?? [];
  const temps = hours.map((h) => parseFloat(h.t));
  const low = Math.min(...temps);
  const high = Math.max(...temps);
  const trend = temps.map((v, i) => [
    i * 64 + 32,
    high === low ? 32 : 56 - ((v - low) * 48) / (high - low),
  ]);
  const showTrend = hours.length > 1 && temps.every(Number.isFinite);
  return (
    <div className="forecast-panel">
      <div className="forecast-now">
        <strong>
          {convertTempString(data.temp, unit)}
          {unit === "c" ? "C" : "F"}
        </strong>
        <div>
          <b>{data.city || city}</b>
          <div>{convertTempString(data.cond, unit)}</div>
        </div>
      </div>
      <div className="forecast-metrics">
        <span>湿度 {data.humidity}</span>
        <span>{data.wind}</span>
        {data.aqi && data.aqi !== "—" && <span>AQI {data.aqi}</span>}
      </div>
      {hours.length > 0 && (
        <>
          <strong>逐时预报</strong>
          <div className="forecast-scroll" role="region" aria-label="逐时天气">
            <div className="forecast-strip">
              {hours.map((hour, i) => (
                <div key={i}>
                  <small>{timeLabel(hour.h)}</small>
                  <span>{hour.i}</span>
                  <strong>{convertTempString(hour.t, unit)}</strong>
                </div>
              ))}
              {showTrend && (
                <svg width={64 * hours.length} height="64" aria-hidden>
                  <polyline
                    points={trend.map((point) => point.join(",")).join(" ")}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  {trend.map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r="3" fill="currentColor" />
                  ))}
                </svg>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
