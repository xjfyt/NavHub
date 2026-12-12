import { ProjectIcon } from "../ProjectIcon";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { request } from "../../api";
import { Icon } from "../../components/Icon";
import { confirmDialog } from "../../components/Dialogs";
import { friendlyUiError } from "../../widgets/widgetErrors";
import type { Directory, Service } from "../api";
import { analyze, availability, status, type Edge } from "./graph";
import "./portal.css";

type Props = { directory: Directory; privileged: boolean };
type Publication = {
  id: string;
  revision: string;
  title: string;
  webhook: boolean;
  items: { entryId: string; alias: string }[];
  failures: number;
  sentAt: number | null;
};
type View = { page: Publication | null; hookAvailable: boolean };

function Node({
  service,
  targets,
  select,
  remove,
  busy,
}: {
  service: Service;
  targets: Directory["targets"];
  select?: (id: string) => void;
  remove?: () => void;
  busy?: boolean;
}) {
  const state = availability(service);
  const body = (
    <>
      <strong title={service.name}>
        <ProjectIcon service={service} targets={targets} />
        {service.name}
      </strong>
      <span data-state={state}>{status[state]}</span>
    </>
  );
  return (
    <div className={"p-node" + (select ? "" : " center")}>
      {select ? (
        <button type="button" onClick={() => select(service.id)}>
          {body}
        </button>
      ) : (
        <div>{body}</div>
      )}
      {remove && (
        <button
          type="button"
          className="p-remove"
          disabled={busy}
          onClick={remove}
          aria-label={"解除与" + service.name + "的依赖"}
          title="解除依赖"
        >
          <Icon name="close" size={15} />
        </button>
      )}
    </div>
  );
}

function Graph({ items, targets }: Pick<Directory, "items" | "targets">) {
  const [edges, setEdges] = useState<Edge[] | null>(null);
  const [id, select] = useState("");
  const [next, pick] = useState("");
  const [retry, reload] = useState(0);
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    request<Edge[]>("/api/portal/edges", { signal: c.signal })
      .then((data) => {
        if (!c.signal.aborted) {
          setEdges(data);
          fail("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(friendlyUiError(e, "读取依赖失败"));
      });
    return () => c.abort();
  }, [retry]);
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <button type="button" onClick={() => reload(retry + 1)}>
          重试
        </button>
      </div>
    );
  if (!edges) return <div role="status">正在读取依赖…</div>;
  const current = items.find((x) => x.id === id) ?? items[0];
  if (!current)
    return <div className="p-empty">添加服务后可以在这里设置依赖关系。</div>;
  const { providers, consumers, impaired, impacted, candidates } = analyze(
    items,
    edges,
    current.id,
  );
  const target = candidates.some((x) => x.id === next) ? next : "";
  const focus = (key: string) => {
    select(key);
    pick("");
  };
  const change = async (consumer: string, provider: string, add: boolean) => {
    if (!provider || busy) return;
    wait(true);
    try {
      await request<void>(
        "/api/portal/edges/" +
          encodeURIComponent(consumer) +
          "/" +
          encodeURIComponent(provider),
        { method: add ? "PUT" : "DELETE" },
      );
      const kept = edges.filter(
        (e) => e.provider !== provider || e.consumer !== consumer,
      );
      setEdges(add ? [...kept, { consumer, provider }] : kept);
      pick("");
    } catch (e) {
      toast.error(friendlyUiError(e, "修改依赖失败，请刷新后重试"));
      reload((v) => v + 1);
    } finally {
      wait(false);
    }
  };
  const options = (services: Service[]) =>
    services.map((item) => (
      <option key={item.id} value={item.id}>
        {item.name}
        {item.category && " · " + item.category}
      </option>
    ));
  return (
    <>
      <div className="p-actions">
        <select
          aria-label="当前服务"
          value={current.id}
          onChange={(e) => focus(e.target.value)}
        >
          {options(items)}
        </select>
        <span>依赖于</span>
        <select
          aria-label="新增上游服务"
          disabled={!candidates.length}
          value={target}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">
            {candidates.length ? "选择上游服务" : "没有可添加的上游"}
          </option>
          {options(candidates)}
        </select>
        <button
          className="p-primary"
          type="button"
          disabled={!target || busy}
          onClick={() => change(current.id, target, true)}
        >
          <Icon name="plus" size={16} />
          添加依赖
        </button>
      </div>
      <div className="p-map">
        <section>
          <h3>上游依赖 · {providers.length}</h3>
          <div className="p-list">
            {providers.length ? (
              providers.map((item) => (
                <Node
                  targets={targets}
                  key={item.id}
                  service={item}
                  select={focus}
                  busy={busy}
                  remove={() => change(current.id, item.id, false)}
                />
              ))
            ) : (
              <div className="p-empty">暂无上游</div>
            )}
          </div>
        </section>
        <Icon name="arrow-right" />
        <section>
          <h3>当前服务</h3>
          <Node targets={targets} service={current} />
        </section>
        <Icon name="arrow-right" />
        <section>
          <h3>下游服务 · {consumers.length}</h3>
          <div className="p-list">
            {consumers.length ? (
              consumers.map((item) => (
                <Node
                  targets={targets}
                  key={item.id}
                  service={item}
                  select={focus}
                  busy={busy}
                  remove={() => change(item.id, current.id, false)}
                />
              ))
            ) : (
              <div className="p-empty">暂无下游</div>
            )}
          </div>
        </section>
      </div>
      <div className="p-impact">
        {[
          { name: "需关注的上游", items: impaired },
          { name: "可能影响的下游", items: impacted },
        ].map((row) => (
          <div key={row.name}>
            <b>
              {row.name} · {row.items.length}
            </b>
            {row.items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => focus(item.id)}
              >
                <span>
                  <ProjectIcon service={item} targets={targets} />
                  {item.name}
                </span>
                <Icon name="chevron-right" size={13} />
              </button>
            ))}
          </div>
        ))}
      </div>
      <small>
        关系图仅自己可见。优先显示外网检查状态，影响范围包含间接依赖。
      </small>
    </>
  );
}

function Publisher({
  directory,
  view,
  update,
}: {
  directory: Directory;
  view: View;
  update: (v: View) => void;
}) {
  const { page, hookAvailable } = view;
  const [title, setTitle] = useState(page?.title ?? "服务状态");
  const [webhook, enable] = useState(!!page?.webhook && hookAvailable);
  const [busy, wait] = useState(false);
  const [names, rename] = useState<Record<string, string>>(() =>
    Object.fromEntries((page?.items ?? []).map((i) => [i.entryId, i.alias])),
  );
  const eligible = directory.items.filter(
    (s) =>
      s.canEdit &&
      s.shared &&
      s.publicUrl &&
      s.publicTarget &&
      directory.targets.some((t) => t.id === s.publicTarget),
  );
  const items = eligible
    .filter((s) => names[s.id] !== undefined)
    .map((s) => ({ entryId: s.id, alias: names[s.id].trim() }));
  const url = page ? window.location.origin + "/status/" + page.id : "";
  async function submit(revoke: boolean) {
    if (busy) return;
    if (!revoke && (items.some((s) => !s.alias) || !title.trim())) {
      toast.error("请填写标题和各服务的公开名称");
      return;
    }
    if (
      !(await confirmDialog(
        revoke
          ? "现有链接会立即失效，重新发布将获得新地址。"
          : "任何持有链接的人均可看到标题、选中服务的公开名称和外网状态。" +
              (webhook ? "同时将这些内容推送至部署者指定的接收端。" : ""),
        revoke ? "撤销状态页" : "确认发布状态页",
        { danger: revoke },
      ))
    )
      return;
    wait(true);
    try {
      if (revoke) {
        await request<void>("/api/portal", { method: "DELETE" });
        update({ ...view, page: null });
      } else
        update(
          await request<View>("/api/portal", {
            method: "PUT",
            body: JSON.stringify({
              title,
              items,
              webhook,
              revision: page?.revision ?? null,
            }),
          }),
        );
      toast.success(revoke ? "已撤销状态页" : "状态页已发布");
    } catch (e) {
      toast.error(friendlyUiError(e, "操作失败，请重新读取配置"));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {page && (
        <div className="p-actions">
          {page.items.length ? (
            <>
              <a href={url} target="_blank" rel="noreferrer">
                查看状态页 <Icon name="external" size={15} />
              </a>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    toast.success("已复制状态页链接");
                  } catch {
                    await confirmDialog(url, "状态页地址");
                  }
                }}
              >
                复制链接
              </button>
            </>
          ) : (
            <span>没有公开服务，链接已暂停。</span>
          )}
          <button
            className="p-danger"
            type="button"
            disabled={busy}
            onClick={() => submit(true)}
          >
            撤销发布
          </button>
        </div>
      )}
      <label className="p-field">
        公开标题
        <input
          value={title}
          maxLength={50}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <small>
        仅限已共享并绑定外网检查的可管理服务。公开名称需另行填写，访问地址、指标和依赖关系保持私密。
      </small>
      <div className="p-public">
        {eligible.map((s) => (
          <div key={s.id}>
            <label>
              <input
                type="checkbox"
                checked={names[s.id] !== undefined}
                onChange={(e) => {
                  const copy = { ...names };
                  if (e.target.checked) copy[s.id] = "";
                  else delete copy[s.id];
                  rename(copy);
                }}
              />
              {s.name}
            </label>
            {names[s.id] !== undefined && (
              <input
                type="text"
                aria-label={s.name + " 的公开名称"}
                value={names[s.id]}
                maxLength={50}
                placeholder="对外显示的名称"
                onChange={(e) => rename({ ...names, [s.id]: e.target.value })}
              />
            )}
          </div>
        ))}
        {!eligible.length && (
          <div className="p-empty">暂无符合条件的共享服务</div>
        )}
      </div>
      {(hookAvailable || page?.webhook) && (
        <div>
          <label>
            <input
              type="checkbox"
              checked={webhook}
              disabled={!hookAvailable}
              onChange={(e) => enable(e.target.checked)}
            />
            发布及状态变化时发送 Webhook
          </label>
          <small>
            {!hookAvailable
              ? "接收端未配置"
              : page?.webhook
                ? page.failures
                  ? "最近连续失败 " + page.failures + " 次，将自动重试"
                  : page.sentAt
                    ? "上次送达 " +
                      new Date(page.sentAt * 1000).toLocaleString()
                    : "等待首次投递"
                : ""}
          </small>
        </div>
      )}
      <div className="p-actions">
        <span>已选择 {items.length} / 32</span>
        <button
          className="p-primary"
          type="button"
          disabled={busy || !items.length || items.length > 32}
          onClick={() => submit(false)}
        >
          {page ? "更新发布" : "发布状态页"}
        </button>
      </div>
    </>
  );
}

function PublishPanel({ directory }: { directory: Directory }) {
  const [view, update] = useState<View | null>(null);
  const [error, fail] = useState("");
  const [retry, reload] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    request<View>("/api/portal", { signal: c.signal })
      .then((v) => {
        if (!c.signal.aborted) {
          update(v);
          fail("");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(friendlyUiError(e, "读取配置失败"));
      });
    return () => c.abort();
  }, [retry]);
  return (
    <>
      {error ? (
        <div role="alert">{error}</div>
      ) : view ? (
        <Publisher
          key={view.page?.revision ?? "empty"}
          view={view}
          directory={directory}
          update={update}
        />
      ) : (
        <div role="status">正在读取发布配置…</div>
      )}
      <div>
        <button
          type="button"
          onClick={() => {
            update(null);
            reload(retry + 1);
          }}
        >
          重新读取配置
        </button>
      </div>
    </>
  );
}

export default function Portal({ directory, privileged }: Props) {
  const [publish, choose] = useState(false);
  return (
    <div className="p-root">
      <div className="p-head">
        <h2>{privileged && publish ? "公开状态页" : "个人依赖图"}</h2>
        {privileged && (
          <button type="button" onClick={() => choose(!publish)}>
            <Icon name={publish ? "activity" : "globe"} size={16} />
            {publish ? "查看依赖图" : "管理公开状态页"}
          </button>
        )}
      </div>
      {privileged && publish ? (
        <PublishPanel directory={directory} />
      ) : (
        <Graph targets={directory.targets} items={directory.items} />
      )}
    </div>
  );
}
