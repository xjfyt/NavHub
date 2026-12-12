import { useState } from "react";
import { toast } from "sonner";
import { request } from "../../api";
import { useAdminLoader } from "../../components/admin/useAdminLoader";
import { dateLabel } from "../fleet/model";
import {
  beijingHour,
  channels,
  example,
  intents,
  type Channel,
  type Intent,
  type Overview,
  type Review,
} from "./model";
import "../monitor/monitor.css";
import "./style.css";

const base = "/api/admin/integrations";
const demo = import.meta.env.MODE === "demo";
const load = () =>
  demo ? Promise.resolve(example()) : request<Overview>(base);
function post<T>(path: string, body: object) {
  return request<T>(base + "/" + path, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function Snapshot({ data: s }: { data: Overview["summary"] }) {
  return (
    <article className="mon-card auto-snapshot">
      <div className="auto-row">
        <strong>巡检概览</strong>
        <small>当前账号 · 最近 24 小时峰值</small>
      </div>
      <div className="auto-grid">
        <div>
          <small>正常上报</small>
          <strong>
            {s.active} / {s.hosts}
          </strong>
        </div>
        <div>
          <small>备份异常</small>
          <strong>
            {s.failedBackups} / {s.backups}
          </strong>
        </div>
        <div>
          <small>进行中</small>
          <strong>{s.open}</strong>
        </div>
        <div>
          <small>24 小时恢复</small>
          <strong>{s.recoveries}</strong>
        </div>
      </div>
      {(
        [
          ["CPU", s.peakCpu, "cpu"],
          ["内存", s.peakMemory, "memory"],
          ["磁盘", s.peakDisk, "disk"],
        ] as const
      ).map(([name, value, tone]) => (
        <div className="auto-scale" key={name} data-tone={tone}>
          <span>{name}</span>
          <div>
            <i style={{ width: (value ?? 0) + "%" }} />
          </div>
          <span>{value === null ? "无样本" : value + "%"}</span>
        </div>
      ))}
      <small>
        紧急 {s.urgent} · 中断 {s.outages} · 证书 {s.certificate} · 容器{" "}
        {s.docker} · 最多统计 200 条可见事件
      </small>
    </article>
  );
}

function Assistant({ assistant }: { assistant: Overview["assistant"] }) {
  const [pending, setPending] = useState(false);
  const [review, setReview] = useState<Review>();
  const [answer, setAnswer] = useState("");
  async function preview(intent: Intent) {
    setPending(true);
    setAnswer("");
    setReview(undefined);
    try {
      setReview(
        demo
          ? {
              nonce: "demo",
              host: "example.invalid",
              model: "演示模型",
              prompt:
                intents[intent] +
                "\n4 台主机正常上报，3 个备份任务中有 1 个异常，内存峰值 81%。",
            }
          : await post<Review>("preview", { intent }),
      );
    } catch {
      toast.error("无法准备预览，请检查助手配置");
    } finally {
      setPending(false);
    }
  }
  async function ask() {
    if (!review) return;
    setPending(true);
    setReview(undefined);
    try {
      setAnswer(
        demo
          ? "演示建议 · 先核对异常备份最近一次成功时间，再检查内存峰值是否持续。未调用外部模型。"
          : (
              await post<{ answer: string }>("ask", {
                nonce: review.nonce,
                confirmed: true,
              })
            ).answer,
      );
    } catch {
      toast.error("分析未完成，请检查模型配置，30 秒后重新预览");
    } finally {
      setPending(false);
    }
  }
  return (
    <article className="mon-card auto-ai">
      <div className="auto-row">
        <strong>AI 运维助手</strong>
        <small>
          {assistant?.ready
            ? assistant.model
            : assistant
              ? "缺少密钥"
              : "未启用"}
        </small>
      </div>
      <p>
        {assistant?.ready
          ? "先预览汇总，再决定是否发送至 " +
            assistant.host +
            "。回复仅供参考，不执行操作。"
          : "由部署者在服务端配置模型和授权账号。助手只接收汇总数字，无法访问主机名、地址、日志或凭据。"}
      </p>
      <div className="auto-tools">
        {(Object.keys(intents) as Intent[]).map((i) => (
          <button
            type="button"
            key={i}
            disabled={!assistant?.ready || pending}
            onClick={() => void preview(i)}
          >
            {intents[i]}
          </button>
        ))}
      </div>
      {pending && <p role="status">正在处理…</p>}
      {review && (
        <div className="auto-review">
          <strong>
            发送预览 · {review.host} / {review.model}
          </strong>
          <p>{review.prompt}</p>
          <div className="auto-tools">
            <button
              type="button"
              className="auto-primary"
              onClick={() => void ask()}
            >
              {demo ? "模拟发送" : "确认发送"}
            </button>
            <button type="button" onClick={() => setReview(undefined)}>
              取消
            </button>
            <small>预览 5 分钟内有效</small>
          </div>
        </div>
      )}
      {answer && (
        <p className="auto-review" role="status">
          {answer}
        </p>
      )}
    </article>
  );
}

export default function Integrations() {
  const [data, set] = useState<Overview>();
  const [failed, fail] = useState(false);
  const [pending, save] = useState(false);
  const [selected, choose] = useState<Channel>();
  const { loading, reload } = useAdminLoader(
    load,
    (x) => {
      set(x);
      fail(false);
    },
    () => fail(true),
  );
  async function change(kind: Channel, enabled: boolean) {
    if (!data) return;
    save(true);
    try {
      if (demo)
        set({
          ...data,
          channels: data.channels.map((c) =>
            c.kind === kind ? { ...c, enabled } : c,
          ),
        });
      else {
        await post<void>("channel", { kind, enabled });
        reload();
      }
      choose(undefined);
    } catch {
      toast.error("渠道设置未保存，请检查服务端配置");
    } finally {
      save(false);
    }
  }
  async function schedule(hourUtc: number) {
    if (!data) return;
    save(true);
    try {
      if (demo) {
        const next = new Date();
        next.setUTCHours(hourUtc, 0, 0, 0);
        if (next.getTime() <= Date.now())
          next.setUTCDate(next.getUTCDate() + 1);
        set({
          ...data,
          daily:
            hourUtc === -1
              ? null
              : {
                  hourUtc,
                  nextAt: next.getTime() / 1000,
                  lastSent: null,
                  report: null,
                },
        });
      } else {
        await post<void>("daily", { hourUtc });
        reload();
      }
    } catch {
      toast.error("巡检计划未保存，请重试");
    } finally {
      save(false);
    }
  }
  if (failed)
    return (
      <div className="mon-empty" role="alert">
        读取巡检配置失败{" "}
        <button type="button" onClick={reload}>
          重试
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="mon-empty" role="status">
        正在读取巡检数据…
      </div>
    );
  const busy = pending || loading;
  return (
    <section className="mon-root auto-page" aria-label="运维自动化">
      <div className="auto-row">
        <strong>运维自动化</strong>
        {demo ? (
          <small>离线演示 · 不会实际发送或保存</small>
        ) : (
          <button type="button" disabled={busy} onClick={reload}>
            刷新
          </button>
        )}
      </div>
      <div className="mon-grid">
        <div className="auto-stack">
          <Snapshot data={data.summary} />
          <article className="mon-card">
            <div className="auto-row">
              <strong>每日巡检</strong>
              <select
                disabled={busy}
                value={data.daily?.hourUtc ?? -1}
                aria-label="巡检时间（北京时间）"
                onChange={(e) => void schedule(Number(e.target.value))}
              >
                <option value={-1}>关闭</option>
                {Array.from({ length: 24 }, (_, i) => (i + 16) % 24).map(
                  (h) => (
                    <option key={h} value={h}>
                      {beijingHour(h)} 北京时间
                    </option>
                  ),
                )}
              </select>
            </div>
            <p>
              定时更新本页报告，通过站内信提醒。不会调用模型或发送到外部渠道。
            </p>
            {data.daily && (
              <small>下次巡检（本地时间） {dateLabel(data.daily.nextAt)}</small>
            )}
            {data.daily?.report && (
              <details>
                <summary>上次报告 · {dateLabel(data.daily.lastSent)}</summary>
                <p>{data.daily.report}</p>
              </details>
            )}
          </article>
        </div>
        <div className="auto-stack">
          <article className="mon-card">
            <div className="auto-row">
              <strong>告警通知</strong>
              <small>按渠道合并 · 包含恢复</small>
            </div>
            <p>
              在服务端为当前账号配置收件人。启用后只发送事件类别和数量，已静默事件跳过。
            </p>
            {(Object.keys(channels) as Channel[]).map((kind) => {
              const c = data.channels.find((item) => item.kind === kind);
              return (
                <div key={kind} className="auto-row auto-channel">
                  <div>
                    {channels[kind]}
                    <small>
                      {!c
                        ? "未配置"
                        : !c.ready
                          ? "凭据无效"
                          : c.failures
                            ? "连续失败 " + c.failures + " 次"
                            : c.lastSent
                              ? "最近发送 " + dateLabel(c.lastSent)
                              : c.enabled
                                ? "等待事件"
                                : "已配置"}
                    </small>
                  </div>
                  {selected === kind ? (
                    <div className="auto-tools">
                      <button
                        type="button"
                        className="auto-primary"
                        disabled={busy}
                        onClick={() => void change(kind, true)}
                      >
                        确认启用
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => choose(undefined)}
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={
                        (c?.enabled ? "停用" : "启用") + channels[kind]
                      }
                      disabled={!c?.ready || busy}
                      onClick={() =>
                        c?.enabled ? void change(kind, false) : choose(kind)
                      }
                    >
                      {c?.enabled ? "停用" : "启用"}
                    </button>
                  )}
                </div>
              );
            })}
          </article>
          <Assistant assistant={data.assistant} />
        </div>
      </div>
    </section>
  );
}
