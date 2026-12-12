import { useState, useEffect } from "react";
import { api } from "../api";
import { useWorkspace } from "../hooks/useWorkspace";
import groups from "../constants/starterGroups.json";
import { ShortcutImage } from "./ShortcutDock";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import "./organizer.css";

const modes = { batch: "批量整理", starter: "精选导航", history: "整理记录" };
const names: Record<string, string> = {
  order: "桌面排序",
  "folder-order": "文件夹排序",
  drop: "拖动整理",
  delete: "移除文件夹内图标",
  edit: "编辑文件夹内图标",
  merge: "合并为文件夹",
  move: "批量移动",
};
type History = Awaited<ReturnType<typeof api.layoutHistory>>;
export default function DesktopTools({
  mode,
  id,
  onClose,
}: {
  mode: keyof typeof modes;
  id?: string;
  onClose: () => void;
}) {
  const { workspace, activeGroup, canEditGroup, importStarter, organize } =
    useWorkspace();
  const choices = workspace.groups.filter(
    (g) => g.id !== activeGroup && canEditGroup(g.id),
  );
  const [tab, setTab] = useState(mode);
  const [selected, setSelected] = useState<string[]>(id ? [id] : []);
  const [target, setTarget] = useState(choices[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<History>();
  const [attempt, setAttempt] = useState(0);
  const icons = workspace.icons
    .filter(
      (i) =>
        i.groupId === activeGroup &&
        [i.name, i.url]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);
  useEffect(() => {
    if (tab !== "history") return;
    let cancelled = false;
    api
      .layoutHistory()
      .then((list) => {
        if (!cancelled) setHistory(list);
      })
      .catch(() => {
        if (!cancelled) setError("整理记录加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, [tab, attempt]);

  const run = async (fn: () => Promise<boolean | void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await fn();
      if (result !== false) onClose();
      else
        setError(
          tab === "history"
            ? "无法撤销，桌面已变化或记录已过期。"
            : "整理失败，请检查所选图标和目标分类。",
        );
    } catch {
      setError("添加失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  };
  const apply = (merge: boolean) =>
    run(() =>
      organize(
        () =>
          api.batch({
            sourceGroupId: activeGroup,
            targetGroupId: merge ? activeGroup : target,
            ids: selected,
            merge,
          }),
        merge ? "已合并为文件夹" : "已移动到目标分类",
      ),
    );
  const all = icons.length > 0 && icons.every((i) => selected.includes(i.id));
  return (
    <Modal
      title={modes[tab]}
      overlayClassName="organizer-backdrop"
      className="organizer"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <header>
        {(Object.keys(modes) as (keyof typeof modes)[])
          .filter((k) => k !== "batch" || canEditGroup(activeGroup))
          .map((k) => (
            <button
              key={k}
              aria-pressed={k === tab}
              disabled={busy}
              onClick={() => {
                if (k === tab) return;
                setTab(k);
                setError("");
                setHistory(undefined);
              }}
            >
              {modes[k]}
            </button>
          ))}
        <button aria-label="关闭" onClick={onClose} disabled={busy}>
          <Icon name="close" size={17} />
        </button>
      </header>
      {tab === "batch" && (
        <>
          <div className="organizer-filter">
            <input
              type="search"
              placeholder="搜索名称或网址"
              aria-label="搜索名称或网址"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              onClick={() =>
                setSelected(
                  all
                    ? selected.filter((id) => !icons.some((i) => i.id === id))
                    : [
                        ...new Set([...selected, ...icons.map((i) => i.id)]),
                      ].slice(0, 100),
                )
              }
            >
              {all ? "取消全选" : "全选"}
            </button>
          </div>
          <div className="organizer-body organizer-grid">
            {icons.map((i) => (
              <button
                disabled={
                  busy || (!selected.includes(i.id) && selected.length >= 100)
                }
                key={i.id}
                aria-pressed={selected.includes(i.id)}
                onClick={() =>
                  setSelected((old) =>
                    old.includes(i.id)
                      ? old.filter((x) => x !== i.id)
                      : [...old, i.id],
                  )
                }
              >
                <span className="organizer-image">
                  <ShortcutImage item={i} />
                </span>
                <span>{i.name}</span>
              </button>
            ))}
            {!icons.length && <p>没有匹配的图标</p>}
          </div>
          <footer>
            <span>已选 {selected.length}</span>
            <button
              disabled={busy || selected.length < 2}
              onClick={() => apply(true)}
            >
              合并为文件夹
            </button>
            {choices.length > 0 && (
              <>
                <select
                  aria-label="目标分类"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  {choices.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <button
                  className="strong"
                  disabled={busy || !selected.length || !target}
                  onClick={() => apply(false)}
                >
                  移动
                </button>
              </>
            )}
          </footer>
        </>
      )}
      {tab === "starter" && (
        <div className="organizer-body">
          {groups.map((g) => (
            <div className="organizer-row" key={g.name}>
              <div>
                <strong>{g.name}</strong>
                <div className="organizer-logos">
                  {g.sites.map((i) => (
                    <img
                      key={i.id}
                      alt={i.name}
                      title={i.name}
                      src={"/brands/" + i.id + ".svg"}
                    />
                  ))}
                </div>
              </div>
              <button
                disabled={busy}
                onClick={() => run(() => importStarter(g.name))}
              >
                添加为个人分类
              </button>
            </div>
          ))}
        </div>
      )}
      {tab === "history" && (
        <div className="organizer-body">
          {!history && !error && <p>正在加载…</p>}
          {history?.length === 0 && <p>最近 30 分钟内没有整理记录</p>}
          {history?.map((h, index) => {
            const blocked = history
              .slice(0, index)
              .some((newer) =>
                newer.groupIds.some((g) => h.groupIds.includes(g)),
              );
            return (
              <div className="organizer-row" key={h.undoId}>
                <div>
                  <strong>{names[h.operation] || "桌面整理"}</strong>
                  <small>
                    {new Date(h.createdAt).toLocaleTimeString()} ·{" "}
                    {h.groupIds
                      .map(
                        (id) =>
                          workspace.groups.find((g) => g.id === id)?.name ||
                          "已移除分类",
                      )
                      .join(" / ")}
                  </small>
                </div>
                <button
                  title={blocked ? "请先撤销该分类更新的操作" : undefined}
                  disabled={blocked || busy}
                  onClick={() =>
                    run(() => organize(() => api.undoDrop(h.undoId), "已撤销"))
                  }
                >
                  撤销
                </button>
              </div>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          {tab === "history" && (
            <button
              onClick={() => {
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              刷新
            </button>
          )}
        </p>
      )}
    </Modal>
  );
}
