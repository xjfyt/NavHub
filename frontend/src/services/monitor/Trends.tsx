import { useCallback, useEffect, useState } from "react";
import { request } from "../../api";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import { dateLabel, states, type Device } from "../fleet/model";
import { bytes } from "./data";
import {
  backupSummary,
  curve,
  rangeAt,
  timeline,
  type HistoryData,
  type SeriesKey,
} from "./series";
import "./trends.css";

const spans = { 1: "1 小时", 24: "24 小时", 168: "7 天", 720: "30 天" };
type Span = keyof typeof spans;
const pointX = (i: number, n: number) => ((i + 0.5) * 800) / n;
function scrub(
  index: number,
  max: number,
  move: (value: number | null) => void,
  label: string,
  value: string,
) {
  const set = (v: number) => move(Math.max(0, Math.min(max, v)));
  return {
    role: "slider",
    tabIndex: 0,
    "aria-label": label,
    "aria-valuemin": 0,
    "aria-valuemax": max,
    "aria-valuenow": index,
    "aria-valuetext": value,
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      set(Math.floor(((e.clientX - r.left) / r.width) * (max + 1)));
    },
    onPointerLeave: () => move(null),
    onBlur: () => move(null),
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
      switch (e.key) {
        case "Home":
          set(0);
          break;
        case "End":
          set(max);
          break;
        case "ArrowLeft":
        case "ArrowDown":
          set(index - 1);
          break;
        case "ArrowRight":
        case "ArrowUp":
          set(index + 1);
          break;
        default:
          return;
      }
      e.preventDefault();
    },
  };
}

function Axis({ data: h }: { data: HistoryData }) {
  return (
    <div className="trend-axis">
      {[0, 1, 2, 3, 4].map((i) => {
        const text = dateLabel(h.end - (h.step * h.slots * (4 - i)) / 4);
        return (
          <time key={i}>
            {h.step * h.slots > 86400 ? text.slice(0, 5) : text.slice(-5)}
          </time>
        );
      })}
    </div>
  );
}

export function BackupTrend({ data: h }: { data: HistoryData }) {
  const [cursor, move] = useState<number | null>(null);
  const rows = timeline(h.runs, h.slots);
  const { n, succeeded, failed, lastSuccess, lastFailure, ratio } =
    backupSummary(h.runs);
  const latest = h.slots - 1 - (h.runs.at(-1)?.slot ?? 0);
  const i = cursor ?? latest;
  const run = rows[i];
  const max = Math.max(1, ...h.runs.map((r) => r.n));
  const info = run
    ? `成功 ${run.succeeded} · 失败 ${run.n - run.succeeded}`
    : "没有回执";
  return (
    <div className="trend-backup">
      <article className="mon-card">
        <div className="mon-row">
          <strong>备份回执</strong>
          <small>
            {h.step === 3600 ? "每小时" : "每 24 小时"} · {n} 次
          </small>
        </div>
        <div className="trend-stats">
          <div>
            <small>回执成功率</small>
            <b>
              {ratio == null
                ? "—"
                : failed && ratio >= 99.95
                  ? ">99.9%"
                  : succeeded && ratio < 0.05
                    ? "<0.1%"
                    : ratio.toFixed(1) + "%"}
            </b>
          </div>
          <div data-tone="ok">
            <small>成功</small>
            <b>{succeeded}</b>
          </div>
          <div data-tone={failed ? "bad" : "quiet"}>
            <small>失败</small>
            <b>{failed}</b>
          </div>
        </div>
        {n ? (
          <>
            <div className="trend-caption">
              <time>{rangeAt(h, i)}</time>
              <span>{info}</span>
            </div>
            <div
              className="trend-runs"
              {...scrub(
                i,
                h.slots - 1,
                move,
                "备份回执记录",
                rangeAt(h, i) + " " + info,
              )}
            >
              {rows.map((r, slot) => (
                <div key={slot} data-focus={slot === i} data-empty={!r}>
                  {r && (
                    <>
                      <i
                        style={{
                          minHeight: r.n > r.succeeded ? 2 : 0,
                          height: ((r.n - r.succeeded) / max) * 100 + "%",
                        }}
                      />
                      <i
                        style={{
                          minHeight: r.succeeded ? 2 : 0,
                          height: (r.succeeded / max) * 100 + "%",
                        }}
                      />
                    </>
                  )}
                </div>
              ))}
            </div>
            <Axis data={h} />
          </>
        ) : (
          <p className="trend-empty">暂无逐次回执。旧事件不计入成功率。</p>
        )}
        <footer>
          只统计已收到的结果，未上报的时段留空。恢复能力需另行验证。
        </footer>
      </article>
      <article className="mon-card">
        <div className="mon-row">
          <strong>所选时段内的最近回执</strong>
        </div>
        <div className="trend-log">
          <span>成功</span>
          <time>{lastSuccess ? dateLabel(lastSuccess) : "—"}</time>
        </div>
        <div className="trend-log">
          <span>失败</span>
          <time>{lastFailure ? dateLabel(lastFailure) : "—"}</time>
        </div>
        <div className="mon-row">
          <strong>相关事件</strong>
          <small>最近 8 条</small>
        </div>
        {h.incidents.length ? (
          h.incidents.map((e) => (
            <div className="trend-log" key={e.start}>
              <b data-tone={e.end ? "quiet" : "bad"}>{states[e.state]}</b>
              <time>
                {dateLabel(e.start)} – {e.end ? dateLabel(e.end) : "持续中"}
              </time>
            </div>
          ))
        ) : (
          <p className="trend-empty">该时段无失败或逾期事件</p>
        )}
      </article>
    </div>
  );
}

const seriesLabels = {
  cpu: "CPU",
  memory: "内存",
  disk: "磁盘",
  cpuPeak: "CPU",
  memoryPeak: "内存",
  diskPeak: "磁盘",
  rx: "下行",
  tx: "上行",
};
function LineCard({
  data: h,
  deadline,
  network = false,
}: {
  data: HistoryData;
  deadline: number;
  network?: boolean;
}) {
  const [peak, setPeak] = useState(false);
  const [cursor, move] = useState<number | null>(null);
  const rows = timeline(h.samples, h.slots);
  const keys: SeriesKey[] = network
    ? ["rx", "tx"]
    : peak
      ? ["cpuPeak", "memoryPeak", "diskPeak"]
      : ["cpu", "memory", "disk"];
  const max = network
    ? Math.max(1, ...h.samples.flatMap((r) => [r.rx ?? 0, r.tx ?? 0]))
    : 100;
  const label = network ? "网络速率" : "资源使用率";
  const index = cursor ?? h.slots - 1 - (h.samples.at(-1)?.slot ?? 0);
  const row = rows[index];
  const format = (v?: number | null) =>
    network ? bytes(v, true) : v == null ? "—" : v.toFixed(1) + "%";
  const values = keys.map((k) => seriesLabels[k] + " " + format(row?.[k]));
  const x = pointX(index, h.slots);
  return (
    <article className="mon-card">
      <div className="mon-row">
        <strong>{label}</strong>
        {network ? (
          <small>采样均值</small>
        ) : (
          <div className="trend-switch">
            {["均值", "峰值"].map((v, i) => (
              <button
                type="button"
                key={v}
                aria-pressed={peak === !!i}
                onClick={() => setPeak(!!i)}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="trend-caption">
        {values.map((v, i) => (
          <b key={keys[i]} data-tone={["cpu", "memory", "disk"][i]}>
            {v}
          </b>
        ))}
        <time>
          {rangeAt(h, index)} · {row ? row.n + " 次采样" : "未采样"}
        </time>
      </div>
      <div className="trend-line">
        <div className="trend-ticks">
          <small>{format(max)}</small>
          <small>{format(max / 2)}</small>
          <small>{format(0)}</small>
        </div>
        <div>
          <div
            className="trend-svg"
            {...scrub(
              index,
              h.slots - 1,
              move,
              label + "历史",
              rangeAt(h, index) + " " + values.join(" "),
            )}
          >
            <svg
              viewBox="0 0 800 140"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {[10, 40, 70, 100, 130].map((y) => (
                <path
                  key={y}
                  d={"M0 " + y + " H800"}
                  stroke="var(--mon-line)"
                  strokeDasharray="5 4"
                />
              ))}
              <path
                d={"M" + x + " 0v140"}
                stroke="var(--mon-muted)"
                opacity=".45"
              />
              {keys.map((k, i) => {
                const points = curve(rows, k, max, deadline);
                return (
                  <g key={k} data-tone={["cpu", "memory", "disk"][i]}>
                    <path
                      d={points
                        .map((p) =>
                          p ? (p.start ? "M" : "L") + p.x + " " + p.y : "",
                        )
                        .join(" ")}
                      fill="none"
                      stroke="var(--tone)"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    {points.map((p, j) =>
                      p &&
                      (j === index ||
                        (p.start &&
                          (!points[j + 1] || points[j + 1]?.start))) ? (
                        <circle
                          key={j}
                          cx={p.x}
                          cy={p.y}
                          r={j === index ? 4 : 2.4}
                          fill="var(--tone)"
                        />
                      ) : null,
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          <Axis data={h} />
        </div>
      </div>
    </article>
  );
}
export function HostTrend({
  data,
  device,
}: {
  data: HistoryData;
  device: Device;
}) {
  if (!data.samples.length)
    return <div className="mon-empty">所选时间内暂无主机采样</div>;
  return (
    <div className="trend-stack">
      <LineCard data={data} deadline={device.deadlineSecs} />
      {data.samples.some((r) => r.rx != null || r.tx != null) ? (
        <LineCard data={data} network deadline={device.deadlineSecs} />
      ) : (
        <div className="mon-empty">此时段未记录网络速率</div>
      )}
    </div>
  );
}
function History({ device, hours }: { device: Device; hours: Span }) {
  const { id } = device;
  const load = useCallback(
    () =>
      request<HistoryData>(
        "/api/admin/fleet/" + encodeURIComponent(id) + "/trends?hours=" + hours,
      ),
    [id, hours],
  );
  const [data, receive] = useState<HistoryData>();
  const [failed, fail] = useState(false);
  const { reload, loading } = useAdminLoader(
    load,
    (value) => {
      receive(value);
      fail(false);
    },
    () => {
      fail(true);
      receive(undefined);
    },
  );
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) reload();
    };
    const timer = window.setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [reload]);
  if (failed)
    return (
      <div className="mon-empty">
        历史读取失败{" "}
        <button type="button" onClick={reload}>
          重试
        </button>
      </div>
    );
  if (!data) return <div className="mon-empty">正在读取历史…</div>;
  return (
    <>
      <div className="trend-note">
        <span>
          截至 {dateLabel(data.end)}
          {device.kind === "host" &&
            " · 每 " +
              data.step / 60 +
              " 分钟一组 · " +
              data.samples.reduce((n, r) => n + r.n, 0) +
              " 次采样"}
        </span>
        <button type="button" disabled={loading} onClick={reload}>
          刷新历史
        </button>
      </div>
      {device.kind === "backup" ? (
        <BackupTrend data={data} />
      ) : (
        <HostTrend device={device} data={data} />
      )}
    </>
  );
}
export function Trends({ devices }: { devices: Device[] }) {
  const [id, select] = useState("");
  const [range, choose] = useState<Span>();
  const device = devices.find((d) => d.id === id) ?? devices[0];
  if (!device)
    return <div className="mon-empty">暂无可查看历史的主机或备份任务</div>;
  const options: Span[] =
    device.kind === "host" ? [1, 24, 168] : [24, 168, 720];
  const hours =
    range && options.includes(range)
      ? range
      : device.kind === "host"
        ? 24
        : 720;
  return (
    <section className="trends">
      <div className="trend-tools">
        <select
          aria-label="趋势设备"
          value={device.id}
          onChange={(e) => {
            select(e.target.value);
            choose(undefined);
          }}
        >
          {(["host", "backup"] as const).map((kind) => {
            const group = devices.filter((d) => d.kind === kind);
            return group.length ? (
              <optgroup
                key={kind}
                label={kind === "host" ? "服务器" : "备份任务"}
              >
                {group.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
        <span
          className="mon-pill"
          data-tone={
            device.state === "waiting"
              ? "quiet"
              : device.state === "ok"
                ? "ok"
                : "warn"
          }
        >
          {states[device.state]}
        </span>
        <small>最后上报 · {dateLabel(device.lastSeen)}</small>
        <div className="trend-switch">
          {options.map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={hours === v}
              onClick={() => choose(v)}
            >
              {spans[v]}
            </button>
          ))}
        </div>
      </div>
      <History key={device.id + ":" + hours} device={device} hours={hours} />
    </section>
  );
}
