import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import { isPreview } from "./types";
import type { LifeProps } from "./LifePanel";
import { localDate, dayNumber } from "./lifeDates";

function useTime(seconds: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id: number;
    const interval = seconds ? 1000 : 60000;
    const schedule = () => {
      id = window.setTimeout(refresh, interval - (Date.now() % interval) + 5);
    };
    function refresh() {
      window.clearTimeout(id);
      if (document.hidden) return;
      setNow(new Date());
      schedule();
    }
    schedule();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [seconds]);
  return now;
}
const clockDefault = { style: "flip", seconds: true };
export function LifeClock({ w, detail }: LifeProps) {
  const { config, update } = useWidgetConfig(w, clockDefault);
  const now = useTime(config.seconds);
  const digits = [now.getHours(), now.getMinutes(), now.getSeconds()]
    .slice(0, config.seconds ? 3 : 2)
    .map((v) => String(v).padStart(2, "0"));
  const panel = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  return (
    <div className="lc-clock">
      <div className="lc-face" ref={panel}>
        <time
          className={config.style === "flip" ? "lc-flip" : "lc-led"}
          dateTime={digits.join(":")}
        >
          {digits.map((v, i) => (
            <span key={i}>
              <b key={v}>{v}</b>
            </span>
          ))}
        </time>
        <small>
          {now.toLocaleDateString("zh-CN", {
            month: "long",
            day: "numeric",
            weekday: "long",
          })}
        </small>
      </div>
      {detail && (
        <footer>
          <button
            aria-pressed={config.style === "flip"}
            onClick={() => update({ style: "flip" })}
          >
            翻页
          </button>
          <button
            aria-pressed={config.style === "digital"}
            onClick={() => update({ style: "digital" })}
          >
            数码
          </button>
          <button
            aria-pressed={config.seconds}
            onClick={() => update({ seconds: !config.seconds })}
          >
            秒钟
          </button>
          <button
            onClick={async () => {
              try {
                await panel.current?.requestFullscreen();
              } catch {
                setUnavailable(true);
              }
            }}
          >
            <Icon name="maximize" size={14} />
            全屏
          </button>
          {unavailable && <small>浏览器不允许全屏</small>}
        </footer>
      )}
    </div>
  );
}
const cities: Record<string, string> = {
  "Asia/Shanghai": "北京",
  "Asia/Hong_Kong": "香港",
  "Asia/Tokyo": "东京",
  "Asia/Seoul": "首尔",
  "Asia/Singapore": "新加坡",
  "Asia/Kolkata": "新德里",
  "Asia/Dubai": "迪拜",
  "Pacific/Auckland": "奥克兰",
  "Australia/Sydney": "悉尼",
  "Europe/London": "伦敦",
  "Europe/Paris": "巴黎",
  "Europe/Berlin": "柏林",
  "Europe/Moscow": "莫斯科",
  "America/New_York": "纽约",
  "America/Toronto": "多伦多",
  "America/Chicago": "芝加哥",
  "America/Los_Angeles": "洛杉矶",
  "America/Sao_Paulo": "圣保罗",
  "Pacific/Honolulu": "檀香山",
  "Africa/Cairo": "开罗",
  "Africa/Johannesburg": "约翰内斯堡",
  UTC: "UTC",
};
const zDefault = {
  zones: ["Asia/Shanghai", "Europe/London", "America/New_York"],
};
const formatters = new Map<string, Intl.DateTimeFormat>();
export function zonedTime(now: Date, zone: string) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(zone, f);
  }
  const parts = Object.fromEntries(
    f.formatToParts(now).map((p) => [p.type, p.value]),
  );
  const date = [parts.year, parts.month, parts.day].join("-");
  const delta = dayNumber(date) - dayNumber(localDate(now));
  return {
    time: parts.hour + ":" + parts.minute,
    date: delta < 0 ? "昨天" : delta > 0 ? "明天" : "今天",
    daytime: Number(parts.hour) >= 6 && Number(parts.hour) < 18,
  };
}
export function WorldClock({ w, detail }: LifeProps) {
  const { config, update } = useWidgetConfig(w, zDefault);
  const now = useTime(false);
  const zones = (
    Array.isArray(config.zones) ? config.zones : zDefault.zones
  ).filter((z) => Object.hasOwn(cities, z));
  return (
    <div className="lc-list">
      <header>
        <Icon name="globe" />
        世界时钟<small>{zones.length} 城</small>
      </header>
      {zones.slice(0, detail ? undefined : 4).map((zone, i) => {
        const { time, date, daytime } = zonedTime(now, zone);
        return (
          <div className="lc-row" key={zone}>
            <b>
              <Icon name={daytime ? "sun" : "moon"} size={15} />
            </b>
            <div>
              <strong>{cities[zone]}</strong>
              <small>{date}</small>
            </div>
            <time>{time}</time>
            {detail && (!w?.readOnly || isPreview(w)) && (
              <>
                <button
                  disabled={!i}
                  aria-label={"置顶" + cities[zone]}
                  onClick={() =>
                    update({
                      zones: [zone, ...zones.filter((z) => z !== zone)],
                    })
                  }
                >
                  <Icon name="chevron-up" size={16} />
                </button>
                <button
                  disabled={zones.length <= 1}
                  aria-label={"移除" + cities[zone]}
                  onClick={() =>
                    update({ zones: zones.filter((z) => z !== zone) })
                  }
                >
                  <Icon name="close" size={16} />
                </button>
              </>
            )}
          </div>
        );
      })}
      {detail && (!w?.readOnly || isPreview(w)) && (
        <select
          aria-label="添加城市"
          value=""
          onChange={(e) => update({ zones: [...zones, e.target.value] })}
        >
          <option value="" disabled>
            添加城市
          </option>
          {Object.entries(cities)
            .filter(([id]) => !zones.includes(id))
            .map(([id, label]) => (
              <option value={id} key={id}>
                {label}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}
let audio: AudioContext | undefined;
function knock() {
  try {
    const ctx = (audio ??= new AudioContext());
    void ctx.resume().catch(() => {});
    for (const [frequency, amplitude, decay] of [
      [570, 0.26, 0.22],
      [1080, 0.14, 0.11],
      [2300, 0.07, 0.05],
    ]) {
      const oscillator = ctx.createOscillator(),
        gain = ctx.createGain(),
        now = ctx.currentTime;
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(
        frequency * 0.91,
        now + 0.05,
      );
      gain.gain.setValueAtTime(0.00001, now);
      gain.gain.exponentialRampToValueAtTime(amplitude, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.00001, now + decay);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + decay);
    }
  } catch {
    /* Playback is optional. */
  }
}
const woodDefault = { count: 0, sound: false };
export function Woodfish({ w, detail }: LifeProps) {
  const { config, update } = useWidgetConfig(w, woodDefault);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="lc-wood">
      <header>
        赛博木鱼<small>已敲 {config.count} 次</small>
      </header>
      <button
        aria-label="敲木鱼"
        className="lc-fish"
        onClick={() => {
          if (config.sound) knock();
          update({ count: config.count + 1 });
          setConfirm(false);
        }}
      >
        <svg viewBox="0 0 160 114" aria-hidden="true">
          <ellipse
            cx="73"
            cy="102"
            rx="54"
            ry="7"
            fill="#28150f"
            opacity=".55"
          />
          <path
            fill="#8f4829"
            d="M28 44 C22 8 81 5 91 31 C151 29 144 93 100 99 C42 116 -4 79 28 44Z"
          />
          <ellipse cx="72" cy="61" rx="54" ry="32" fill="#cb7746" />
          <ellipse cx="70" cy="54" rx="44" ry="23" fill="#e99a60" />
          <path
            d="M33 61Q56 86 109 58 M35 42Q61 19 94 36"
            stroke="#ffd396"
            opacity=".8"
            strokeWidth="3"
            fill="none"
          />
          <path
            d="M73 62Q111 60 132 43"
            stroke="#542d20"
            strokeWidth="7"
            fill="none"
          />
          <circle cx="72" cy="62" r="10" fill="#542d20" />
          <g key={config.count}>
            <path
              d="m102 23 49-15"
              stroke="#f6c489"
              strokeLinecap="round"
              strokeWidth="8"
            />
            <circle fill="#ffda9f" cx="100" cy="24" r="12" />
          </g>
        </svg>
      </button>
      {detail && (
        <footer>
          <button
            aria-pressed={config.sound}
            onClick={() => update({ sound: !config.sound })}
          >
            {config.sound ? "音效开" : "音效关"}
          </button>
          <button
            onClick={() => {
              if (confirm) update({ count: 0 });
              setConfirm(!confirm);
            }}
          >
            {confirm ? "确认清零" : "清零"}
          </button>
        </footer>
      )}
    </div>
  );
}
const gameDefault = { best: 0 };
function puzzle(length: number) {
  return Array.from({ length }, () => Math.floor(Math.random() * 9));
}
export function StarGame({ w, detail }: LifeProps) {
  const { config, update } = useWidgetConfig(w, gameDefault);
  const [pattern, setPattern] = useState<number[]>([]);
  const [step, setStep] = useState(0);
  const [score, setScore] = useState(0);
  const [show, setShow] = useState(false);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!show) return;
    const id = setTimeout(() => {
      if (step + 1 >= pattern.length) {
        setStep(0);
        setShow(false);
      } else setStep((n) => n + 1);
    }, 660);
    return () => clearTimeout(id);
  }, [show, pattern, step]);
  function start(n: number) {
    setPattern(puzzle(n + 2));
    setScore(n);
    setLost(false);
    setStep(0);
    setShow(true);
  }
  function tap(i: number) {
    if (show || lost || !pattern.length) return;
    if (pattern[step] !== i) {
      setLost(true);
      return;
    }
    if (step + 1 === pattern.length) {
      if (score + 1 > config.best) update({ best: score + 1 });
      start(score + 1);
    } else setStep(step + 1);
  }
  return (
    <div className="lc-game">
      <header>
        星光记忆<small>最佳 {config.best} 关</small>
      </header>
      <div className="lc-stars">
        {Array.from({ length: 9 }, (_, i) => {
          const active = !pattern.length
            ? [0, 4, 5].includes(i)
            : show && pattern[step] === i;
          const point = (
            <span key={active ? step : -1} data-glow={active}>
              ✦
            </span>
          );
          return detail ? (
            <button
              key={i}
              aria-label={"星位 " + (i + 1)}
              disabled={show || lost || !pattern.length}
              onClick={() => tap(i)}
            >
              {point}
            </button>
          ) : (
            <i key={i}>{point}</i>
          );
        })}
      </div>
      {detail && (
        <footer>
          {!pattern.length || lost ? (
            <>
              <span>
                {lost ? `本次通过 ${score} 关` : "记住亮起的顺序，再依次点亮"}
              </span>
              <button onClick={() => start(0)}>
                {lost ? "再来一局" : "开始"}
              </button>
            </>
          ) : (
            <span role="status">
              第 {score + 1} 关 · {show ? "观察星光" : "按顺序点亮"} ·{" "}
              {step + 1} / {pattern.length}
            </span>
          )}
        </footer>
      )}
    </div>
  );
}
