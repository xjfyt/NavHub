import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Modal, ModalClose } from "../components/Modal";
import { useWorkspace } from "../hooks/useWorkspace";
import { launchItems, searchLaunchItems } from "../utils/launchpad";
import { validAddress } from "./network";
import { Icon } from "../components/Icon";
import type { Directory, Draft, Service } from "./api";
import { toDraft, fromSource, validate, type Source } from "./draft";
import { friendlyUiError } from "../widgets/widgetErrors";
import { confirmDialog } from "../components/Dialogs";

function DesktopSources({ select }: { select: (source: Source) => void }) {
  const { workspace } = useWorkspace();
  const [query, setQuery] = useState("");
  const [open, toggle] = useState(false);
  const entries = useMemo(
    () =>
      launchItems(workspace.groups, workspace.icons).filter(
        ({ icon }) => !!icon.url && validAddress(icon.url),
      ),
    [workspace.groups, workspace.icons],
  );
  if (!entries.length) return null;
  const options = searchLaunchItems(entries, query);
  return (
    <div className="svc-import">
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        <Icon name="grid-3x3" size={16} />
        从桌面网站填入
        <Icon name={open ? "chevron-up" : "chevron-down"} size={15} />
      </button>
      {open && (
        <div>
          <input
            type="search"
            aria-label="搜索桌面网站"
            placeholder="搜索网站、域名或文件夹"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="svc-import-list">
            {options.map(({ icon, path }) => (
              <button
                type="button"
                key={icon.id}
                onClick={() => {
                  select({
                    name: icon.name,
                    url: icon.url,
                    category:
                      workspace.groups.find((g) => g.id === icon.groupId)
                        ?.name ?? "",
                  });
                  toggle(false);
                }}
              >
                <b>{icon.name}</b>
                <span>
                  {path} · {new URL(icon.url!).host}
                </span>
              </button>
            ))}
            {!options.length && <small>没有匹配的网站</small>}
          </div>
        </div>
      )}
    </div>
  );
}

export function ServiceEditor({
  item,
  source,
  directory,
  privileged,
  onClose,
  onSave,
}: {
  item?: Service;
  source?: Source;
  directory: Directory;
  privileged: boolean;
  onClose: () => void;
  onSave: (draft: Draft) => Promise<void>;
}) {
  const [value, set] = useState(() =>
    item ? toDraft(item) : fromSource(source),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function patch(change: Partial<Draft>) {
    setError("");
    set((v) => ({ ...v, ...change }));
  }
  const title = item ? "编辑服务" : source ? "加入服务中心" : "添加服务";
  const categories = Array.from(
    new Set(directory.items.map((i) => i.category).filter(Boolean)),
  );
  const submit = async () => {
    const draft = toDraft(value);
    const msg = validate(draft);
    if (msg) {
      setError(msg);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (
        draft.shared &&
        (!item?.shared ||
          draft.publicUrl !== item?.publicUrl ||
          (draft.shareLocal &&
            (!item?.shareLocal || draft.localUrl !== item?.localUrl)))
      ) {
        const addresses = [
          draft.publicUrl,
          draft.shareLocal ? draft.localUrl : "",
        ]
          .filter(Boolean)
          .join("、");
        if (
          !(await confirmDialog(
            "所有登录成员都能看到服务名称、描述、状态和以下地址，请确认其中没有敏感信息。\n" +
              addresses,
            "确认共享服务",
          ))
        )
          return;
      }
      await onSave(draft);
    } catch (e) {
      setError(friendlyUiError(e, "保存失败，请检查服务配置"));
    } finally {
      setBusy(false);
    }
  };
  return createPortal(
    <Modal
      title={title}
      overlayClassName="service-overlay service-edit-layer"
      className="service-window service-edit"
      onClose={() => {
        if (!busy) onClose();
      }}
      closeOnBackdrop={false}
    >
      <header className="service-title">
        <h2>{title}</h2>
        <ModalClose aria-label="关闭编辑" disabled={busy}>
          <Icon name="close" size={18} />
        </ModalClose>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={busy}>
          {!source && !item && (
            <DesktopSources
              select={async (s) => {
                if (
                  (value.name ||
                    value.category ||
                    value.publicUrl ||
                    value.publicTarget) &&
                  !(await confirmDialog(
                    "将替换名称、分类和外网地址，并清除已选的外网检查目标。",
                    "从桌面网站填入",
                  ))
                )
                  return;
                const { name, category, publicUrl } = fromSource(s);
                patch({ name, category, publicUrl, publicTarget: "" });
              }}
            />
          )}
          <div className="service-fields">
            <label>
              服务名称
              <input
                required
                maxLength={80}
                data-initial-focus
                value={value.name}
                placeholder="家庭相册"
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              分类
              <input
                maxLength={40}
                list="service-categories"
                placeholder="影音与照片"
                value={value.category}
                onChange={(e) => patch({ category: e.target.value })}
              />
            </label>
            <datalist id="service-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <label>
            描述
            <input
              maxLength={300}
              value={value.description}
              placeholder="可选"
              onChange={(e) => patch({ description: e.target.value })}
            />
          </label>
          {(["public", "local"] as const).map((k) => {
            const urlKey = k === "public" ? "publicUrl" : "localUrl",
              targetKey = k === "public" ? "publicTarget" : "localTarget";
            const scope = k === "public" ? "外网" : "内网";
            const target = value[targetKey];
            const missing =
              target && !directory.targets.some((t) => t.id === target);
            return (
              <div key={k} className="service-fields service-address">
                <label>
                  {scope}地址
                  <input
                    type="url"
                    placeholder={
                      k === "public"
                        ? "https://photos.example.com"
                        : "http://nas.lan:2283"
                    }
                    maxLength={2048}
                    autoComplete="off"
                    spellCheck={false}
                    value={value[urlKey]}
                    onChange={(e) => patch({ [urlKey]: e.target.value })}
                  />
                </label>
                {privileged && (directory.targets.length > 0 || target) && (
                  <label>
                    {scope}探测
                    <select
                      aria-label={scope + "探测"}
                      value={target}
                      disabled={!value[urlKey].trim()}
                      onChange={(e) => patch({ [targetKey]: e.target.value })}
                    >
                      <option value="">不探测</option>
                      {missing && (
                        <option value={target} disabled>
                          原目标已移除
                        </option>
                      )}
                      {directory.targets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label} · {t.kind.toUpperCase()} · {t.intervalSecs}s
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            );
          })}
          {source && source.url?.match(/[?#]/) && (
            <small>已移除原链接的查询参数和锚点，请核对地址。</small>
          )}
          {privileged && !directory.targets.length && (
            <small>添加健康检查需在服务器配置 services.targets。</small>
          )}
          <div className="service-toggles">
            <label>
              <input
                type="checkbox"
                checked={value.maintenance}
                onChange={(e) => patch({ maintenance: e.target.checked })}
              />
              维护中
            </label>
            {privileged && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={value.shared}
                    onChange={(e) =>
                      patch({ shared: e.target.checked, shareLocal: false })
                    }
                  />
                  共享给登录成员
                </label>
                {value.shared && value.localUrl.trim() && (
                  <label>
                    <input
                      type="checkbox"
                      checked={value.shareLocal}
                      onChange={(e) => patch({ shareLocal: e.target.checked })}
                    />
                    同时共享内网入口
                  </label>
                )}
              </>
            )}
          </div>
        </fieldset>
        {error && (
          <div className="service-error" role="alert">
            {error}
          </div>
        )}
        <footer>
          <ModalClose disabled={busy}>取消</ModalClose>
          <button className="service-primary" type="submit" disabled={busy}>
            {busy ? "保存中…" : "保存服务"}
          </button>
        </footer>
      </form>
    </Modal>,
    document.body,
  );
}
