import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { useWidgetConfig } from "../hooks/useWidgetConfig";
import { isPreview } from "./types";
import type { WidgetView } from "../types";
import {
  currentStreak,
  dayNumber,
  localDate,
  lunarInfo,
  nextBirthday,
  offsetDate,
  upcoming,
} from "./lifeDates";
import { films } from "./lifeFilms";
import people from "./lifeBirths.json";
import { LifeClock, WorldClock, Woodfish, StarGame } from "./LifeInteractive";
import "./life.css";

export type LifeProps = { w?: WidgetView; detail?: boolean };
type EventProps = LifeProps & { today: string };
export default function LifePanel(props: LifeProps & { kind: string }) {
  const [today, setToday] = useState(() => localDate(new Date()));
  useEffect(() => {
    const sync = () => setToday(localDate(new Date()));
    const id = window.setInterval(sync, 30000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const { kind, detail } = props;
  function body() {
    switch (kind) {
      case "birthdays":
        return <Birthdays {...props} today={today} />;
      case "festivals":
        return <Festivals {...props} today={today} />;
      case "anniversary":
        return <Anniversary {...props} today={today} />;
      case "habits":
        return <Habits {...props} today={today} />;
      case "woodfish":
        return <Woodfish {...props} />;
      case "fullscreen-clock":
        return <LifeClock {...props} />;
      case "world-clock":
        return <WorldClock {...props} />;
      case "mini-game":
        return <StarGame {...props} />;
      default:
        return (
          <Almanac
            {...props}
            today={today}
            movies={kind === "movie-calendar"}
          />
        );
    }
  }
  return (
    <div className={`life-card life-${kind}${detail ? " life-detail" : ""}`}>
      {body()}
    </div>
  );
}
type Birthday = { name: string; date: string };
const bDefault = { items: [] as Birthday[] };
const daysLabel = (days: number) =>
  days === 0 ? "今天" : days === 1 ? "明天" : days + " 天后";
function Birthdays({ w, detail, today }: EventProps) {
  const { config, update } = useWidgetConfig(w, bDefault);
  const items = Array.isArray(config.items) ? config.items : [];
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const sorted = items
    .map((item, index) => ({ ...item, index }))
    .filter((v) => Number.isFinite(dayNumber(v.date)))
    .map((item) => {
      const next = nextBirthday(item.date, today);
      return {
        ...item,
        next,
        age: Number(next.slice(0, 4)) - Number(item.date.slice(0, 4)),
        days: dayNumber(next) - dayNumber(today),
      };
    })
    .sort((a, b) => a.days - b.days);
  return (
    <div className="lc-list">
      <header>
        <Icon name="gift" />
        生日 <small>{sorted.length} 位</small>
      </header>
      {sorted.length === 0 && <strong>记录亲友的生日</strong>}
      {sorted
        .slice(0, detail ? undefined : 4)
        .map(({ name, date, age, index, days }) => (
          <div className="lc-row" key={index}>
            <b>{Array.from(name)[0]}</b>
            <div>
              <strong>{name}</strong>
              <small>
                {date.slice(5)}
                <span className="lc-age"> · {age} 岁</span>
              </small>
            </div>
            <time>{daysLabel(days)}</time>
            {detail && (!w?.readOnly || isPreview(w)) && (
              <button
                aria-label={"删除" + name}
                onClick={() =>
                  update({ items: items.filter((_, i) => index !== i) })
                }
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
        ))}
      {detail && (!w?.readOnly || isPreview(w)) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && date && date <= today) {
              update({ items: [...items, { name: name.trim(), date }] });
              setDate("");
              setName("");
            }
          }}
        >
          <input
            aria-label="姓名"
            placeholder="姓名"
            maxLength={30}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            aria-label="出生日期"
            type="date"
            min="1900-01-01"
            max={today}
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <button type="submit">添加生日</button>
        </form>
      )}
    </div>
  );
}
const fDefault = { calendar: "all" };
function Festivals({ w, detail, today }: EventProps) {
  const { config, update } = useWidgetConfig(w, fDefault);
  const list = useMemo(
    () => upcoming(today, config.calendar, detail ? 18 : 4),
    [today, config.calendar, detail],
  );
  return (
    <div className="lc-list">
      <header>
        <Icon name="calendar" />
        节日
        {detail ? (
          <select
            aria-label="历法"
            value={config.calendar}
            onChange={(e) => update({ calendar: e.target.value })}
          >
            <option value="all">全部</option>
            <option value="lunar">农历</option>
            <option value="solar">公历</option>
          </select>
        ) : (
          <small>{lunarInfo(today).label}</small>
        )}
      </header>
      {list.map((event) => (
        <div className="lc-row" key={event.name + event.date}>
          <b>{Number(event.date.slice(8))}</b>
          <div>
            <strong>{event.name}</strong>
            <small>
              {event.date.slice(5)}
              {event.lunar ? " · " + lunarInfo(event.date).label : " · 公历"}
            </small>
          </div>
          <time>{daysLabel(event.days)}</time>
        </div>
      ))}
      {!list.length && <small>该浏览器暂不支持农历</small>}
    </div>
  );
}
const aDefault = { name: "新的开始", date: "", scene: "sea" };
const scenes = [
  ["sea", "落日湖光"],
  ["glass", "紫蓝流光"],
  ["aurora", "林海极光"],
  ["orbit", "南极上空"],
];
function Anniversary({ w, detail, today }: EventProps) {
  const { config, update } = useWidgetConfig(w, aDefault);
  const date = Number.isFinite(dayNumber(config.date))
    ? config.date
    : today.slice(0, 4) + "-01-01";
  const delta = dayNumber(today) - dayNumber(date);
  const scene = scenes.find(([id]) => id === config.scene)?.[0] ?? "sea";
  return (
    <div className="lc-anniversary">
      <div
        className="lc-picture"
        style={{
          backgroundImage: `linear-gradient(140deg,#14203338,#060c1fc4),url("${import.meta.env.BASE_URL}wallpapers/${scene}.jpg")`,
        }}
      >
        <div className="lc-dial">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r="47"
              fill="none"
              stroke="currentColor"
              pathLength="120"
              strokeDasharray=".7 1.3"
              strokeWidth="4"
            />
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="#fff"
              strokeOpacity=".65"
              strokeWidth=".7"
            />
          </svg>
          <strong>{Math.abs(delta)}</strong>
          <small>{delta < 0 ? "天后" : "天"}</small>
        </div>
        <div>
          <strong>{config.date ? config.name || "纪念日" : "今年已过"}</strong>
          <small>{date}</small>
        </div>
      </div>
      {detail && (!w?.readOnly || isPreview(w)) && (
        <form onSubmit={(e) => e.preventDefault()}>
          <input
            aria-label="纪念名称"
            maxLength={40}
            value={config.name}
            onChange={(e) => update({ name: e.target.value, date })}
          />
          <input
            aria-label="纪念日期"
            type="date"
            min="1900-01-01"
            max="2200-12-31"
            value={date}
            onChange={(e) => update({ date: e.target.value })}
          />
          <select
            aria-label="风景"
            value={scene}
            onChange={(e) => update({ scene: e.target.value })}
          >
            {scenes.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </form>
      )}
    </div>
  );
}
const hDefault = { items: [] as { name: string; days: string[] }[] };
function Habits({ w, detail, today }: EventProps) {
  const { config, update } = useWidgetConfig(w, hDefault);
  const [name, setName] = useState("");
  const items = (Array.isArray(config.items) ? config.items : []).filter((x) =>
    Array.isArray(x.days),
  );
  const toggle = (index: number, date: string) =>
    update({
      items: items.map((item, i) =>
        index === i
          ? {
              ...item,
              days: item.days.includes(date)
                ? item.days.filter((d) => d !== date)
                : [...item.days, date],
            }
          : item,
      ),
    });
  return (
    <div className="lc-list">
      <header>
        <Icon name="check-square" />
        习惯养成
        <small>
          {items.filter((x) => x.days.includes(today)).length} / {items.length}
        </small>
      </header>
      {!items.length && <strong>从第一个习惯开始</strong>}
      {items.slice(0, detail ? undefined : 4).map(({ name, days }, index) => (
        <div className="lc-row" key={index}>
          <button
            className="lc-check"
            aria-label={name + "今日打卡"}
            aria-pressed={days.includes(today)}
            disabled={w?.readOnly && !isPreview(w)}
            onClick={() => toggle(index, today)}
          >
            <Icon name={days.includes(today) ? "check" : "plus"} size={16} />
          </button>
          <div>
            <strong>{name}</strong>
            <small>连续 {currentStreak(days, today)} 天</small>
          </div>
          <div className="lc-week">
            {Array.from({ length: 7 }, (_, i) => {
              const date = offsetDate(today, i - 6);
              const done = days.includes(date);
              return detail ? (
                <button
                  key={date}
                  title={date}
                  aria-label={name + date}
                  aria-pressed={done}
                  disabled={w?.readOnly && !isPreview(w)}
                  onClick={() => toggle(index, date)}
                >
                  {Number(date.slice(-2))}
                </button>
              ) : (
                <i key={date} data-checked={done} />
              );
            })}
          </div>
          {detail && (!w?.readOnly || isPreview(w)) && (
            <button
              aria-label={"移除" + name}
              onClick={() =>
                update({ items: items.filter((_, i) => i !== index) })
              }
            >
              <Icon name="close" size={15} />
            </button>
          )}
        </div>
      ))}
      {detail && (!w?.readOnly || isPreview(w)) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) {
              update({ items: [...items, { name: name.trim(), days: [] }] });
              setName("");
            }
          }}
        >
          <input
            aria-label="习惯名称"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="习惯名称"
            maxLength={32}
          />
          <button type="submit">添加习惯</button>
        </form>
      )}
    </div>
  );
}
function Almanac({ movies, detail, today }: EventProps & { movies: boolean }) {
  const [selected, select] = useState("");
  const day = selected || today;
  const [title, genre, note] = films[dayNumber(day) % films.length];
  const [m, d] = day.slice(5).split("-").map(Number);
  const list = people[day.slice(5) as keyof typeof people];
  const wiki = "https://zh.wikipedia.org/wiki/";
  const [year, name, job] = list[0];
  return (
    <div className="lc-almanac">
      <header>
        <Icon name={movies ? "video" : "book"} />
        {movies ? "电影日历" : "历史上的今日"}
        <small>
          {m} 月 {d} 日
        </small>
      </header>
      {movies ? (
        <>
          <small>
            第 {(dayNumber(day) % films.length) + 1} 幕 · {genre}
          </small>
          <strong>{title}</strong>
          <p>{note}</p>
          {detail && (
            <a
              href={
                "https://search.douban.com/movie/subject_search?search_text=" +
                encodeURIComponent(title)
              }
              target="_blank"
              rel="noreferrer"
            >
              在豆瓣查找电影 ↗
            </a>
          )}
        </>
      ) : (
        <>
          <small>{year} 年 · 人物诞辰</small>
          <strong>{name}</strong>
          <p>
            {job}，出生于 {year} 年的今天。
          </p>
          {detail && (
            <>
              {list.map(([y, n, role]) => (
                <a
                  key={String(n)}
                  href={wiki + encodeURIComponent(n)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {y} 年 · {n} · {role} ↗
                </a>
              ))}
              <a
                href={wiki + encodeURIComponent(m + "月" + d + "日")}
                target="_blank"
                rel="noreferrer"
              >
                查看当日大事记 ↗
              </a>
            </>
          )}
        </>
      )}
      {detail && (
        <footer>
          <button onClick={() => select(offsetDate(day, -1))}>前一天</button>
          <button onClick={() => select("")}>今天</button>
          <button onClick={() => select(offsetDate(day, 1))}>后一天</button>
        </footer>
      )}
    </div>
  );
}
