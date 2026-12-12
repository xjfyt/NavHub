import { ProjectIcon } from "../ProjectIcon";
import { useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { maxBytes } from "./manifest";
import { parseSnapshot, statuses } from "./snapshot";
import "./inventory.css";

export default function Inventory() {
  const input = useRef<HTMLInputElement>(null);
  const [snapshot, setSnapshot] = useState<ReturnType<
    typeof parseSnapshot
  > | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function read(file: File) {
    setSnapshot(null);
    setError("");
    if (file.size > maxBytes) {
      setError("快照不得超过 512 KiB");
      return;
    }
    setBusy(true);
    try {
      setSnapshot(parseSnapshot(JSON.parse(await file.text())));
    } catch {
      setError(
        "无法读取快照。请选择 docker_inventory.py --snapshot 生成的 JSON，最多 2048 个容器。",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="conn-inventory">
      <div className="conn-row">
        <div>
          <b>容器状态 · 离线快照</b>
          <small>仅在本页查看，不上传、不保存。状态以采集时为准。</small>
        </div>
        <div className="conn-actions">
          {snapshot && (
            <button type="button" onClick={() => setSnapshot(null)}>
              清除快照
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Icon name="activity" size={15} />
            {busy ? "读取中" : "选择快照"}
          </button>
          <input
            hidden
            ref={input}
            type="file"
            accept="application/json,.json"
            aria-label="选择 Docker 状态快照"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void read(file);
            }}
          />
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {snapshot && (
        <p role="status">
          {snapshot.length
            ? snapshot.length +
              " 台主机 · " +
              snapshot.reduce((sum, group) => sum + group.rows.length, 0) +
              " 个运行中容器"
            : "快照中没有运行中的容器"}
        </p>
      )}
      {snapshot && (
        <div className="inv-hosts">
          {snapshot.map(({ host, rows, counts }) => (
            <details key={host}>
              <summary>
                <b>
                  {host} · {rows.length}
                </b>
                {Object.entries(counts).map(
                  ([key, count]) =>
                    count > 0 && (
                      <span data-health={key} key={key}>
                        {statuses[key as keyof typeof statuses]} {count}
                      </span>
                    ),
                )}
              </summary>
              {rows.map((row) => (
                <div className="inv-row" key={row.name}>
                  <span>
                    <b>
                      <ProjectIcon
                        name={row.app === "未知镜像" ? row.name : row.app}
                      />
                      {row.name}
                    </b>
                    <small>
                      {row.app} · {row.category}
                    </small>
                  </span>
                  <span>{row.status}</span>
                  <span data-health={row.health}>{statuses[row.health]}</span>
                </div>
              ))}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
