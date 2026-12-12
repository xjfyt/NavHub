import { useState } from "react";
import type { MonitorPlan } from "../../types";
import { request } from "../../api";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import { useWorkspace } from "../../hooks/useWorkspace";
import { bytes, type Host } from "./data";
import {
  readPlan,
  bill,
  periods,
  dayKeys,
  type Report,
  type Day,
} from "./billing";
const load = () => request<Report>("/api/admin/fleet/usage");

function PlanEditor({
  plan,
  onSave,
  cancel,
}: {
  plan: MonitorPlan;
  onSave: (p: MonitorPlan) => void;
  cancel: () => void;
}) {
  return (
    <form
      className="meter-form"
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        onSave({
          ...plan,
          configured: true,
          quota: Number(values.get("quota")),
          base: Number(values.get("base")),
          overage: Number(values.get("overage")),
          direction: values.get("direction") === "out" ? "out" : "both",
        });
      }}
    >
      <label>
        计费方向
        <select name="direction" defaultValue={plan.direction}>
          <option value="both">双向合计</option>
          <option value="out">仅上行</option>
        </select>
      </label>
      {(
        [
          ["quota", "月含流量 · GiB"],
          ["base", "月租 · 元"],
          ["overage", "超额 · 元/GiB"],
        ] as const
      ).map(([key, label]) => (
        <label key={key}>
          {label}
          <input
            name={key}
            type="number"
            min="0"
            max="1000000000"
            step="any"
            required
            defaultValue={plan[key]}
          />
        </label>
      ))}
      <div>
        <button type="button" onClick={cancel}>
          取消
        </button>
        <button type="submit">保存套餐</button>
      </div>
    </form>
  );
}
function Daily({ month, days }: { month: string; days: Day[] }) {
  const [hover, set] = useState("");
  const keys = dayKeys(month);
  const max = Math.max(1, ...days.map((d) => d.rx + d.tx));
  const selected = hover || days.at(-1)?.day;
  const value = days.find((d) => d.day === selected);
  return (
    <div className="meter-days">
      <div className="mon-values">
        <b>{selected?.slice(5)} 流量</b>
        {value ? (
          <>
            <span className="mon-in">↓ {bytes(value.rx)}</span>
            <span className="mon-out">↑ {bytes(value.tx)}</span>
          </>
        ) : (
          <small>未采样</small>
        )}
      </div>
      <div className="meter-bars" onMouseLeave={() => set("")}>
        {keys.map((day) => {
          const row = days.find((d) => d.day === day);
          return (
            <button
              key={day}
              type="button"
              aria-label={
                day +
                (row
                  ? " 下行 " + bytes(row.rx) + " 上行 " + bytes(row.tx)
                  : " 未采样")
              }
              aria-pressed={selected === day}
              onFocus={() => set(day)}
              onClick={() => set(day)}
              onMouseEnter={() => set(day)}
            >
              {row && (
                <>
                  <i style={{ height: (100 * row.tx) / max + "%" }} />
                  <i style={{ height: (100 * row.rx) / max + "%" }} />
                </>
              )}
            </button>
          );
        })}
      </div>
      <div className="mon-values">
        <small>01</small>
        <small>08</small>
        <small>15</small>
        <small>22</small>
        <small>{keys.length}</small>
      </div>
    </div>
  );
}
export function Usage({ hosts }: { hosts: Host[] }) {
  const { workspace, updateTweaks } = useWorkspace();
  const plans = workspace.preferences.tweaks.monitorPlans ?? {};
  const [data, receive] = useState<Report>();
  const [error, fail] = useState(false);
  const [chosen, select] = useState("");
  const [editing, edit] = useState("");
  const { reload, loading } = useAdminLoader(
    load,
    (d) => {
      receive(d);
      fail(false);
    },
    () => {
      fail(true);
      receive(undefined);
    },
  );
  if (error)
    return (
      <div className="mon-empty">
        流量记录读取失败{" "}
        <button type="button" onClick={reload}>
          重试
        </button>
      </div>
    );
  if (!data) return <p className="mon-empty">读取流量记录中…</p>;
  const month = chosen || data.today.slice(0, 7);
  const rows = data.rows.filter((d) => d.day.startsWith(month));
  return (
    <>
      <div className="mon-row meter-summary">
        <select
          aria-label="账单月份"
          value={month}
          onChange={(e) => select(e.target.value)}
        >
          {periods(data.today).map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <small>北京时间 · 按已采集流量和当前套餐估算，缺测不补算</small>
        <button type="button" onClick={reload} disabled={loading}>
          刷新用量
        </button>
      </div>
      <div className="mon-grid">
        {hosts.map((h) => {
          const plan = readPlan(plans[h.id]);
          const days = rows.filter((d) => d.deviceId === h.id);
          const { rx, tx, percent, cost } = bill(days, plan);
          return (
            <article className="mon-card meter" key={h.id}>
              <div className="mon-row">
                <strong>{h.name}</strong>
                <button type="button" onClick={() => edit(h.id)}>
                  设置套餐
                </button>
              </div>
              {editing === h.id && (
                <PlanEditor
                  plan={plan}
                  cancel={() => edit("")}
                  onSave={(p) => {
                    updateTweaks({ monitorPlans: { ...plans, [h.id]: p } });
                    edit("");
                  }}
                />
              )}
              <div className="meter-total">
                <b>
                  {days.length
                    ? bytes(plan.direction === "out" ? tx : rx + tx)
                    : "—"}
                </b>
                <small>
                  {plan.direction === "out" ? "上行" : "双向"}
                  {plan.quota ? " / " + plan.quota + " GiB" : ""}
                </small>
              </div>
              {percent != null && days.length > 0 && (
                <div className="meter-quota">
                  <i
                    style={{
                      width: Math.min(100, percent) + "%",
                      background:
                        percent >= 100
                          ? "var(--mon-bad)"
                          : percent >= 80
                            ? "var(--mon-amber)"
                            : "var(--mon-blue)",
                    }}
                  />
                </div>
              )}
              <div className="mon-values">
                <small>↓ {days.length ? bytes(rx) : "—"}</small>
                <small>↑ {days.length ? bytes(tx) : "—"}</small>
                <small>
                  {days.length && percent != null
                    ? percent.toFixed(1) + "%"
                    : " "}
                </small>
              </div>
              {days.length ? (
                <Daily key={month} month={month} days={days} />
              ) : (
                <p className="mon-nodata">暂无有效计数区间</p>
              )}
              <footer>
                有效采样 {days.length} 天{" "}
                <strong>
                  {days.length && plan.configured
                    ? "预计 ¥ " + cost.toFixed(2)
                    : "费用未估算"}
                </strong>
              </footer>
            </article>
          );
        })}
      </div>
    </>
  );
}
