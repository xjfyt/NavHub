import { ProjectIcon } from "../ProjectIcon";
import { useRef, useState } from "react";
import { request } from "../../api";
import { Icon } from "../../components/Icon";
import { friendlyUiError } from "../../widgets/widgetErrors";
import { serviceApi, type Directory, type Draft } from "../api";
import { parseManifest, maxBytes, duplicates } from "./manifest";
import "./connectors.css";
import Inventory from "./Inventory";

const catalog = [
  [
    "openlist",
    "OpenList",
    "folder",
    "公开设置与服务端版本",
    "/api/public/settings",
  ],
  ["headscale", "Headscale", "shield", "控制平面与数据库连接", "/health"],
  [
    "casdoor",
    "Casdoor",
    "key",
    "OIDC 发现与响应类型数",
    "/.well-known/openid-configuration",
  ],
  ["outline", "Outline", "book", "知识库健康检查", "/_health"],
  ["navhub", "NavHub", "home", "服务与依赖就绪状态", "/api/readyz"],
  [
    "postgres",
    "PostgreSQL",
    "activity",
    "连接、数据库占用与累计死锁",
    "/metrics",
  ],
  ["redis", "Redis", "grid", "内存、客户端、键与累计淘汰", "/metrics"],
  [
    "rustfs",
    "RustFS",
    "cloud",
    "读写仲裁、容量与磁盘状态",
    "/health/ready 或 /metrics",
  ],
  ["minio", "MinIO", "cloud", "S3 节点就绪检查", "/minio/health/ready"],
  [
    "proxmox",
    "Proxmox VE",
    "grid",
    "在线节点、虚拟机和容器",
    "/api2/json/cluster/resources",
  ],
  [
    "beszel",
    "Beszel",
    "activity",
    "在线、离线、暂停与待接入",
    "/api/collections/systems/records",
  ],
  [
    "prometheus",
    "Prometheus",
    "activity",
    "活跃目标与采集状态",
    "/api/v1/targets",
  ],
  ["glances", "Glances", "cloud", "NAS 文件系统与最高使用率", "/api/4/fs"],
  [
    "syncthing",
    "Syncthing",
    "refresh",
    "运行时间、内存与协程",
    "/rest/system/status",
  ],
  [
    "qbittorrent",
    "qBittorrent",
    "download",
    "上传下载速率与流量",
    "/api/v2/transfer/info",
  ],
  ["kuma", "Uptime Kuma", "heart", "监控总数与可用情况", "/metrics"],
  ["jellyfin", "Jellyfin", "video", "媒体服务器版本", "/System/Info/Public"],
  [
    "immich",
    "Immich",
    "image",
    "照片、视频与空间占用",
    "/api/server/statistics",
  ],
];

const templates: Record<string, { url: string; note: string }> = {
  postgres: {
    url: "http://postgres-exporter:9187/metrics",
    note: "使用 postgres_exporter 采集监控账号可见的数据。只有数据库端口访问权限时，使用 TCP 检查连接。",
  },
  redis: {
    url: "http://redis-exporter:9121/metrics",
    note: "使用 redis_exporter 的单实例接口。无需读取键值，数据库口令只配置在采集器中。",
  },
  rustfs: {
    url: "http://rustfs:9000/health/ready",
    note: "直连 S3 端口查看读写仲裁。查看容量与对象数时，将下方地址改为专用 OpenTelemetry Collector 的 http://otel-collector:8889/metrics。",
  },
};

export default function Connectors({
  directory,
  onRefresh,
}: {
  directory: Directory;
  onRefresh: () => void;
}) {
  const [rows, setRows] = useState<Draft[] | null>(null);
  const [selected, pick] = useState(new Set<number>());
  const [busy, loading] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [search, filter] = useState("");
  const [done, setDone] = useState(new Set<number>());
  const input = useRef<HTMLInputElement>(null);
  const duplicate = duplicates(rows ?? [], directory);
  const available = (rows ?? []).flatMap((_, i) =>
    duplicate[i] || done.has(i) ? [] : [i],
  );
  const indices = available.filter((i) => selected.has(i));
  async function load(file?: File) {
    if (busy) return;
    loading(true);
    setError("");
    setNotice("");
    setRows(null);
    pick(new Set());
    setDone(new Set());
    try {
      if (file && file.size > maxBytes) throw Error("发现清单不得超过 512 KiB");
      const payload: unknown = file
        ? JSON.parse(await file.text())
        : await request("/api/services/discovery");
      if (payload === null && !file) {
        setNotice(
          "服务器尚未设置 services.discovery_file，可选择本地 JSON 清单。",
        );
        return;
      }
      const drafts = parseManifest(payload);
      setRows(drafts);
      if (!drafts.length) setNotice("清单中没有可导入的服务");
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "文件不是有效的 JSON"
          : friendlyUiError(e, "无法读取清单，请检查文件路径、权限和格式"),
      );
    } finally {
      loading(false);
    }
  }
  async function save() {
    if (!rows || !indices.length || busy) return;
    loading(true);
    setError("");
    setNotice("");
    const completed = new Set(done);
    let imported = 0,
      skipped = 0;
    try {
      const latest = duplicates(rows, await serviceApi.list());
      for (const i of indices) {
        if (latest[i]) {
          skipped++;
        } else {
          await serviceApi.create(rows[i]);
          imported++;
        }
        completed.add(i);
        setDone(new Set(completed));
      }
      setNotice("已导入 " + imported + " 项，跳过 " + skipped + " 项。");
    } catch (e) {
      setError(
        "已导入 " +
          imported +
          " 项。" +
          friendlyUiError(e, "导入中断，可重试剩余项。"),
      );
    } finally {
      loading(false);
      onRefresh();
    }
  }
  const q = search.trim().toLowerCase();
  const results = catalog.filter((row) =>
    [...row, templates[row[0]]?.note, templates[row[0]]?.url]
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
  return (
    <div className="svc-connectors">
      {import.meta.env.MODE !== "demo" && (
        <section className="conn-source">
          <div className="conn-row">
            <div className="conn-intro">
              <span className="conn-icon">
                <ProjectIcon
                  kind="docker"
                  size={40}
                  fallback={<Icon name="grid" size={22} />}
                />
              </span>
              <div>
                <h3>Docker 服务发现</h3>
                <p>仅读取标记的入口。导入为私人服务，已有地址自动跳过。</p>
              </div>
            </div>
            <div className="conn-actions">
              <button disabled={busy} onClick={() => input.current?.click()}>
                <Icon name="file" size={15} />
                选择 JSON
              </button>
              <input
                hidden
                type="file"
                accept="application/json,.json"
                ref={input}
                aria-label="选择 Docker 清单"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void load(f);
                }}
              />
              <button
                disabled={busy}
                className="conn-main"
                onClick={() => void load()}
              >
                <Icon name="refresh" size={15} />
                读取发现清单
              </button>
            </div>
          </div>
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          {rows && rows.length > 0 && (
            <>
              <div className="conn-row conn-summary">
                <label>
                  <input
                    type="checkbox"
                    disabled={busy || !available.length}
                    checked={
                      indices.length > 0 && indices.length === available.length
                    }
                    onChange={(e) =>
                      pick(new Set(e.target.checked ? available : []))
                    }
                  />
                  全选可导入项
                </label>
                <span>
                  已选 {indices.length} / {available.length}
                </span>
                <button
                  disabled={!indices.length || busy}
                  className="conn-main"
                  onClick={save}
                >
                  导入所选
                </button>
              </div>
              <div className="conn-list">
                {rows.map((r, i) => {
                  const locked = done.has(i) || duplicate[i];
                  return (
                    <label key={i}>
                      <input
                        type="checkbox"
                        disabled={busy || locked}
                        checked={!locked && selected.has(i)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(i);
                          else next.delete(i);
                          pick(next);
                        }}
                      />
                      <span>
                        <b>
                          <ProjectIcon service={r} />
                          {r.name}
                        </b>{" "}
                        · {r.category}
                        {r.description && <small>{r.description}</small>}
                        {r.publicUrl && <small>外网 {r.publicUrl}</small>}
                        {r.localUrl && <small>内网 {r.localUrl}</small>}
                      </span>
                      <span>{locked ? "已处理或重复" : "可导入"}</span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
          <details>
            <summary>生成清单</summary>
            <p>
              在 Docker 主机为容器添加 navhub.enable=true、navhub.name 和
              navhub.url 标签，再运行项目脚本。定时同步可追加 --watch 60。
            </p>
            <code>
              python3 scripts/discover_docker.py --output services.json
            </code>
          </details>
          <Inventory />
        </section>
      )}
      <div className="conn-row">
        <h3>只读集成</h3>
        <input
          type="search"
          value={search}
          aria-label="搜索集成"
          onChange={(e) => filter(e.target.value)}
          placeholder="搜索应用或指标"
        />
      </div>
      <div className="conn-grid">
        {results.map(([kind, label, icon, desc, path]) => {
          // A plain HTTP target has no public URL metadata to identify its S3 provider.
          const storage = kind === "minio";
          const template = templates[kind];
          const targets = storage
            ? []
            : directory.targets.filter((t) => t.kind === kind);
          return (
            <details key={kind} data-kind={kind}>
              <summary>
                <span className="conn-icon">
                  <ProjectIcon
                    kind={kind}
                    size={40}
                    fallback={<Icon name={icon} size={20} />}
                  />
                </span>
                <span>
                  <b>
                    {label}
                    {targets.length > 0 && (
                      <span className="conn-configured">已配置</span>
                    )}
                  </b>
                  <small>{desc}</small>
                </span>
                <Icon name="chevron-down" size={15} />
              </summary>
              <div className="conn-meta">
                <code>
                  {storage ? "http / https" : kind} · {path}
                </code>
                {template && (
                  <>
                    <p>{template.note}</p>
                    <pre className="conn-template">
                      {[
                        "[[services.targets]]",
                        `id = "${kind}-main"`,
                        `label = "${label}"`,
                        `kind = "${kind}"`,
                        `url = "${template.url}"`,
                        "allow_private = true",
                      ].join("\n")}
                    </pre>
                  </>
                )}
                {storage ? (
                  <p>
                    在 services.targets 中使用通用 HTTP(S) 检查。填写 S3 API
                    地址并附上此路径，默认端口 9000。无需访问密钥或控制台权限。
                  </p>
                ) : targets.length ? (
                  targets.map((t) => (
                    <p key={t.id}>
                      {t.label} · {t.intervalSecs} 秒 · 已绑定{" "}
                      {
                        directory.items.filter(
                          (i) =>
                            i.publicTarget === t.id || i.localTarget === t.id,
                        ).length
                      }{" "}
                      项
                    </p>
                  ))
                ) : (
                  <p>
                    在服务器的 services.targets
                    中配置此类型，重启后即可在编辑服务时绑定。
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </div>
      {!results.length && <p role="status">没有匹配的集成</p>}
    </div>
  );
}
