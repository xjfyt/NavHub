import { useState } from "react";
import { request } from "../api";
import { useAdminLoader } from "../components/admin/useAdminLoader";
import "./assets.css";

interface Snapshot {
  at: number;
  ok: boolean | null;
  value: string | null;
  changes: { at: number; previous: string }[];
}
type Reading = Snapshot | null;
interface Resources {
  domains: {
    host: string;
    expires: string | null;
    dns: Reading;
    cert: Reading;
  }[];
  images: {
    image: string;
    digest: string | null;
    remote: Reading;
    upstream: string | null;
    release: Reading;
  }[];
}
const demo = import.meta.env.MODE === "demo";
async function load(): Promise<Resources> {
  if (!demo) return request<Resources>("/api/services/resources");
  const at = Math.floor(Date.now() / 1000);
  const reading = (value: string, previous?: string) => ({
    at,
    ok: true,
    value,
    changes: previous ? [{ at: at - 90000, previous }] : [],
  });
  return {
    domains: [
      {
        host: "media.example.com",
        expires: new Date((at + 86400 * 25) * 1000).toISOString().slice(0, 10),
        dns: reading("203.0.113.10", "203.0.113.8"),
        cert: reading(String(at + 86400 * 87), String(at + 86400 * 4)),
      },
    ],
    images: [
      {
        image: "ghcr.io/xjfyt/navhub:latest",
        digest: "sha256:" + "8a".repeat(32),
        remote: reading(
          "sha256:" + "b2".repeat(32),
          "sha256:" + "8a".repeat(32),
        ),
        upstream: "xjfyt/NavHub",
        release: reading("v0.3.0"),
      },
    ],
  };
}
const date = (at: number) => new Date(at * 1000).toLocaleDateString();
const plain = (s: string) => s;
function Observation({
  label,
  data,
  format = plain,
}: {
  label: string;
  data: Reading;
  format?: (v: string) => string;
}) {
  return (
    <section>
      <span>{label}</span>
      <strong>{data?.value ? format(data.value) : "—"}</strong>
      <small>
        {data
          ? (data.ok ? "已检查 " : "检查失败，保留上次结果 ") +
            new Date(data.at * 1000).toLocaleString()
          : "等待首次检查"}
      </small>
      {data?.changes.length ? (
        <details>
          <summary>最近变更 · {data.changes.length}</summary>
          {data.changes.map(({ at, previous }) => (
            <p key={at}>
              {date(at)} · 此前为 {format(previous)}
            </p>
          ))}
        </details>
      ) : null}
    </section>
  );
}
function Renewal({ expires }: { expires: string }) {
  const [now] = useState(Date.now);
  const days = Math.ceil((Date.parse(expires + "T00:00:00Z") - now) / 86400000);
  return (
    <span
      className="mon-pill"
      data-tone={days <= 7 ? "bad" : days <= 30 ? "warn" : "ok"}
    >
      域名
      {days < 0
        ? "已到期"
        : days === 0
          ? "今日到期"
          : "剩余 " + days + " 天"} · {expires}
    </span>
  );
}
export default function Assets() {
  const [data, set] = useState<Resources>();
  const [error, fail] = useState(false);
  const { loading, reload } = useAdminLoader(
    load,
    (d) => {
      set(d);
      fail(false);
    },
    () => fail(true),
  );
  if (error)
    return (
      <p role="alert">
        无法读取资产 <button onClick={reload}>重试</button>
      </p>
    );
  if (!data) return <p className="mon-empty">正在读取资产…</p>;
  if (!data.domains.length && !data.images.length)
    return (
      <p className="mon-empty">
        当前账户没有资产。请在 config.toml 的 [services.resources]
        中指定管理员并登记域名或镜像。
      </p>
    );
  return (
    <>
      <div className="mon-row asset-head">
        <span>
          {demo ? "模拟数据 · " : ""}
          {data.domains.length} 个域名 · {data.images.length} 个镜像 ·
          每小时检查
        </span>
        <button disabled={loading} onClick={reload}>
          刷新记录
        </button>
      </div>
      <div className="mon-grid">
        {data.domains.map((d) => (
          <article key={d.host} className="mon-card asset-info">
            <h3>{d.host}</h3>
            {d.expires ? (
              <Renewal expires={d.expires} />
            ) : (
              <small>未登记域名到期日</small>
            )}
            <Observation label="DNS · 公网地址" data={d.dns} />
            <Observation
              label="TLS · 证书到期日"
              data={d.cert}
              format={(s) => date(Number(s))}
            />
          </article>
        ))}
        {data.images.map((i) => (
          <article key={i.image} className="mon-card asset-info">
            <h3>{i.image}</h3>
            {!i.remote?.ok || !i.digest ? (
              <small>{!i.remote?.ok ? "暂无有效检查" : "未登记部署摘要"}</small>
            ) : (
              <span
                className="mon-pill"
                data-tone={i.digest === i.remote.value ? "ok" : "warn"}
              >
                {i.digest === i.remote.value
                  ? "与登记版本一致"
                  : "远端摘要已变化"}
              </span>
            )}
            <Observation label="远端 Manifest" data={i.remote} />
            {i.digest && (
              <section>
                <span>登记的部署摘要</span>
                <strong>{i.digest}</strong>
              </section>
            )}
            {i.upstream && (
              <>
                <Observation label="上游最新发行版" data={i.release} />
                <a
                  href={"https://github.com/" + i.upstream + "/releases"}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看发行说明 ↗
                </a>
              </>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
