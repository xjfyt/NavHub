import { ProjectIcon } from "../ProjectIcon";
import { useState } from "react";
import { dateLabel } from "../fleet/model";
import { active, bytes, health, stateLabels, type Host } from "./data";
import "./containers.css";

function ImageRef({ image }: { image?: string }) {
  if (!image) return "—";
  // Keep the tag visible when a long registry path is ellipsized.
  const separator = image.includes("@")
    ? image.indexOf("@")
    : image.lastIndexOf(":");
  const end = separator > image.lastIndexOf("/") ? separator : image.length;
  return (
    <span className="mon-image" title={image}>
      <span>{image.slice(0, end)}</span>
      {end < image.length && <b>{image.slice(end)}</b>}
    </span>
  );
}

function ResourceValue({
  text,
  value,
  unit,
}: {
  text: string;
  value?: number | null;
  unit: string;
}) {
  return (
    <span
      className="mon-resource"
      title={value == null ? undefined : unit + " " + value.toFixed(2) + "%"}
    >
      {text}
      {value != null && (
        <i>
          <b style={{ width: Math.min(100, value) + "%" }} />
        </i>
      )}
    </span>
  );
}

type Sort =
  | "project"
  | "name"
  | "cpu"
  | "memoryBytes"
  | "restartCount"
  | "updateAvailable";

export function Containers({ hosts, query }: { hosts: Host[]; query: string }) {
  const [sort, order] = useState<Sort>("project");
  const [filter, show] = useState("all");
  const [project, choose] = useState("");
  const all = hosts.flatMap((h) =>
    (h.stats?.docker ?? []).map((c) => ({ h, c })),
  );
  const projects = [
    ...new Set(all.flatMap(({ c }) => (c.project ? [c.project] : []))),
  ].sort();
  const selection = projects.includes(project) ? project : "";
  const groupByProject = sort === "project" && projects.length > 0;
  const rows = all
    .filter(({ h, c }) => {
      if (selection && c.project !== selection) return false;
      if (
        ![c.name, c.project, c.image, c.service, h.name].some((x) =>
          x?.toLowerCase().includes(query),
        )
      )
        return false;
      if (filter === "updates") return c.updateAvailable;
      if (filter === "restarts") return (c.restartCount ?? 0) > 0;
      const tone = health(c).color;
      return (
        filter === "all" ||
        filter === tone ||
        (filter === "issues" && ["bad", "warn"].includes(tone))
      );
    })
    .sort(({ c: a }, { c: b }) => {
      if (sort !== "name" && sort !== "project") {
        const diff = Number(b[sort] ?? -1) - Number(a[sort] ?? -1);
        if (diff) return diff;
      }
      return a.name.localeCompare(b.name);
    });
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = groupByProject ? (row.c.project ?? "") : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }

  return (
    <section className="mon-card mon-table mon-containers">
      <div className="mon-row">
        <strong>容器 · {rows.length}</strong>
        {projects.length > 0 && (
          <select
            aria-label="Compose 项目"
            value={selection}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">全部项目</option>
            {projects.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="容器状态"
          value={filter}
          onChange={(e) => show(e.target.value)}
        >
          <option value="all">全部状态</option>
          <option value="issues">需要关注</option>
          <option value="ok">健康</option>
          <option value="quiet">未配置检查</option>
          <option value="updates">本地镜像有变更</option>
          <option value="restarts">发生过重启</option>
        </select>
        <select
          aria-label="容器排序"
          value={sort}
          onChange={(e) => order(e.target.value as Sort)}
        >
          <option value="project">按项目分组</option>
          <option value="name">名称</option>
          <option value="cpu">CPU 从高到低</option>
          <option value="memoryBytes">内存从高到低</option>
          <option value="restartCount">重启次数从高到低</option>
          <option value="updateAvailable">镜像变更优先</option>
        </select>
      </div>
      {rows.length ? (
        <div className="mon-scroll">
          <table aria-label="Docker 容器">
            <thead>
              <tr>
                {[
                  "容器 / 服务",
                  "主机",
                  "状态",
                  "镜像",
                  "CPU",
                  "内存",
                  "重启次数",
                  "最后上报",
                ].map((s) => (
                  <th key={s} scope="col">
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            {[...groups]
              .sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)))
              .map(([name, items]) => (
                <tbody key={name}>
                  {groupByProject && (
                    <tr>
                      <th colSpan={8} scope="rowgroup">
                        {name || "未分组"}{" "}
                        <small>
                          {
                            items.filter(({ c }) => c.state === "running")
                              .length
                          }{" "}
                          / {items.length} 运行
                        </small>
                      </th>
                    </tr>
                  )}
                  {items.map(({ h, c }) => {
                    const service = [!groupByProject && c.project, c.service]
                      .filter(Boolean)
                      .join(" / ");
                    const changed = c.updateAvailable;
                    return (
                      <tr key={h.id + c.name}>
                        <td>
                          <span title={c.name}>
                            <ProjectIcon name={c.name} image={c.image} />
                            {c.name}
                          </span>
                          {service && <small title={service}>{service}</small>}
                        </td>
                        <td>
                          <span title={h.name}>{h.name}</span>
                        </td>
                        <td>
                          <span
                            className="mon-pill"
                            data-tone={health(c).color}
                          >
                            {health(c).label}
                          </span>
                          {c.state === "running" && (
                            <small>{stateLabels[c.state]}</small>
                          )}
                        </td>
                        <td>
                          <ImageRef image={c.image} />
                          {changed != null && (
                            <small
                              className={changed ? "mon-changed" : undefined}
                              title={
                                changed
                                  ? "该标签在主机上指向不同镜像，请核对版本后决定是否重新部署"
                                  : "运行中的镜像与本机同名标签一致"
                              }
                            >
                              {changed ? "本地镜像有变更" : "与本地一致"}
                            </small>
                          )}
                        </td>
                        <td>
                          <ResourceValue
                            text={c.cpu == null ? "—" : c.cpu.toFixed(2) + "%"}
                            value={c.cpu}
                            unit="占单核"
                          />
                        </td>
                        <td>
                          <ResourceValue
                            text={bytes(c.memoryBytes)}
                            value={
                              h.stats?.memoryBytes && c.memoryBytes != null
                                ? (100 * c.memoryBytes) / h.stats.memoryBytes
                                : null
                            }
                            unit="占主机内存"
                          />
                        </td>
                        <td>{c.restartCount ?? "—"}</td>
                        <td>
                          {dateLabel(h.lastSeen)}
                          {!active(h) && <small>已逾期</small>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
          </table>
        </div>
      ) : (
        <p className="mon-empty">
          {hosts.some((h) => h.stats?.docker)
            ? "没有匹配的容器"
            : "尚未收到 Docker 数据，请在采集器中启用容器快照。"}
        </p>
      )}
    </section>
  );
}
