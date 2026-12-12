import { ProjectIcon } from "./ProjectIcon";
import { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { Modal, ModalClose } from "../components/Modal";
import { Icon } from "../components/Icon";
import { confirmDialog } from "../components/Dialogs";
import { friendlyUiError } from "../widgets/widgetErrors";
import { serviceApi, type Directory, type Space, type Portable } from "./api";
import {
  presets,
  presetIds,
  downloadFile,
  readTemplate,
  portable,
} from "./workbench";

export function SpaceEditor({
  directory,
  privileged,
  space,
  close,
  done,
}: {
  directory: Directory;
  privileged: boolean;
  space?: Space;
  close: () => void;
  done: (id: string) => void;
}) {
  const [name, rename] = useState(space?.name ?? "");
  const [readers, invite] = useState(space?.readers.join(", ") ?? "");
  const [ids, choose] = useState(space?.serviceIds ?? []);
  const [restore, setRestore] = useState<Portable[]>([]);
  const [search, filter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const inventory = new Map(directory.items.map((s) => [s.id, s]));
  const selected = ids.flatMap((id) => inventory.get(id) ?? []);
  const rest = directory.items.filter((s) => !ids.includes(s.id));
  const query = search.trim().toLowerCase();
  const title = space ? "管理空间" : "新建空间";
  const reorder = (index: number, step: number) => {
    const next = [...ids];
    const dest = index + step;
    if (dest < 0 || dest >= ids.length) return;
    [next[index], next[dest]] = [next[dest], next[index]];
    choose(next);
  };
  async function load(input: File) {
    setError("");
    setBusy(true);
    try {
      if (input.size > 2 * 1024 * 1024)
        throw new Error("空间模板不能超过 2 MiB");
      const data = readTemplate(await input.text());
      rename(data.name);
      invite("");
      choose([]);
      setRestore(data.items);
    } catch (e) {
      setError(friendlyUiError(e, "模板解析失败"));
    } finally {
      setBusy(false);
    }
  }
  async function save(remove = false) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      if (remove && space) {
        if (
          !(await confirmDialog(
            "删除「" +
              space.name +
              "」后成员将失去这个空间，原服务和检查记录保留。",
            "删除空间",
            { danger: true },
          ))
        )
          return;
        await serviceApi.deleteSpace(space);
        done("");
        return;
      }
      const members = readers.split(/[\s,，]+/).filter(Boolean);
      if (!name.trim()) throw new Error("请填写空间名称");
      if (members.length && selected.some((s) => !s.shared))
        throw new Error("有私有服务，请移除这些条目或清空协作成员");
      if (
        restore.length &&
        !(await confirmDialog(
          "新建 " +
            restore.length +
            " 项私人服务。不会覆盖同名服务，不恢复共享权限或检查目标。",
          "恢复空间模板",
        ))
      )
        return;
      if (
        members.length &&
        members.some((r) => !space?.readers.includes(r)) &&
        !(await confirmDialog(
          "以下成员将看到本空间名称及已共享服务的排列。\n" + members.join("、"),
          "确认空间成员",
        ))
      )
        return;
      const result = await serviceApi.saveSpace(
        {
          name,
          serviceIds: ids,
          revision: space?.revision ?? 0,
          readers: members,
          restore,
        },
        space?.id,
      );
      done(result.id);
    } catch (e) {
      setError(friendlyUiError(e, "保存失败，请核对空间内容"));
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    if (
      !(await confirmDialog(
        "模板包含所选服务的名称、描述和完整访问地址，可能含有内网信息或链接参数。请妥善保管。",
        "导出空间模板",
      ))
    )
      return;
    downloadFile(
      "navhub-space.json",
      JSON.stringify(
        { format: "navhub.space/1", name, items: portable(selected) },
        null,
        2,
      ),
      "application/json",
    );
  }
  return createPortal(
    <Modal
      className="service-window service-edit wb-editor"
      overlayClassName="service-overlay service-edit-layer"
      title={title}
      onClose={() => {
        if (!busy) close();
      }}
      closeOnBackdrop={false}
    >
      <header className="service-title">
        <h2>{title}</h2>
        <ModalClose disabled={busy} aria-label="关闭空间编辑">
          <Icon name="close" size={18} />
        </ModalClose>
      </header>
      <fieldset disabled={busy}>
        {!space && !restore.length && (
          <div className="wb-actions">
            {presets.map((p, i) => (
              <button
                key={p.name}
                type="button"
                className="wb-button"
                onClick={() => {
                  rename(p.name);
                  choose(presetIds(directory.items, i));
                  filter("");
                }}
              >
                {p.name}
              </button>
            ))}
            <input
              type="file"
              ref={file}
              hidden
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void load(f);
              }}
            />
            <button
              className="wb-button"
              type="button"
              onClick={() => file.current?.click()}
            >
              <Icon name="file" size={15} />
              导入模板
            </button>
          </div>
        )}
        <label>
          空间名称
          <input
            data-initial-focus
            maxLength={48}
            placeholder="如家庭实验室"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {restore.length ? (
          <>
            <div className="wb-line">
              将新建 {restore.length} 项私人服务
              <button
                type="button"
                className="wb-button"
                onClick={() => setRestore([])}
              >
                取消导入
              </button>
            </div>
            <div className="wb-list">
              {restore.map((s, i) => (
                <div className="wb-preview" key={i}>
                  <strong>
                    <ProjectIcon name={s.name} />
                    {s.name}
                  </strong>
                  <span>{s.publicUrl}</span>
                  <span>{s.localUrl}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            {privileged && (
              <label>
                只读成员
                <input
                  placeholder="留空为私人空间，多个用户名用逗号分隔"
                  value={readers}
                  onChange={(e) => invite(e.target.value)}
                />
              </label>
            )}
            {readers.trim() && (
              <small>
                协作空间仅可包含已共享服务。移除成员只影响空间，不会撤回原服务的共享。
              </small>
            )}
            <div className="wb-line">
              <b>已选 {ids.length} 项</b>
              <input
                aria-label="筛选空间服务"
                placeholder="筛选名称或分类"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </div>
            <div className="wb-list">
              {directory.items.length === 0 && (
                <small>可先保存空白空间，再添加服务。</small>
              )}
              {[...selected, ...rest]
                .filter((s) =>
                  (s.name + " " + s.category).toLowerCase().includes(query),
                )
                .map((s) => {
                  const idx = ids.indexOf(s.id);
                  return (
                    <div className="wb-option" key={s.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={idx >= 0}
                          onChange={() =>
                            choose(
                              idx >= 0
                                ? ids.filter((id) => id !== s.id)
                                : [...ids, s.id],
                            )
                          }
                        />
                        <span>
                          <ProjectIcon
                            service={s}
                            targets={directory.targets}
                          />
                          {s.name}
                        </span>
                        <small>
                          {s.category} · {s.shared ? "共享" : "私有"}
                        </small>
                      </label>
                      {idx >= 0 && (
                        <>
                          {[-1, 1].map((step) => (
                            <button
                              key={step}
                              type="button"
                              className="wb-button"
                              aria-label={
                                (step === -1 ? "上移 " : "下移 ") + s.name
                              }
                              onClick={() => reorder(idx, step)}
                              disabled={
                                idx + step < 0 || idx + step >= ids.length
                              }
                            >
                              <Icon
                                name={
                                  step === -1 ? "chevron-up" : "chevron-down"
                                }
                                size={15}
                              />
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  );
                })}
            </div>
          </>
        )}
      </fieldset>
      {error && (
        <div role="alert" className="service-error">
          {error}
        </div>
      )}
      <footer>
        {space && (
          <>
            <button
              className="wb-danger"
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
            >
              删除空间
            </button>
            <button
              disabled={!selected.length || busy}
              type="button"
              onClick={() => void download()}
            >
              导出模板
            </button>
          </>
        )}
        <ModalClose disabled={busy}>取消</ModalClose>
        <button
          className="service-primary"
          type="button"
          disabled={busy}
          onClick={() => void save()}
        >
          {restore.length ? "确认导入" : "保存空间"}
        </button>
      </footer>
    </Modal>,
    document.body,
  );
}
