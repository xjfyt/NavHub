import { useState, useRef } from "react";
import { toast } from "sonner";
import { useWorkspace } from "../../hooks/useWorkspace";
import {
  buildLayouts,
  exportRecipe,
  MAX_RECIPE,
  parseRecipe,
  portableStyle,
  scenes,
  sceneKey,
  sceneStyle,
  templates,
  type Recipe,
  type Scene,
} from "../../utils/scenes";
import { SceneList } from "../ScenePicker";

type Draft = { key?: string; name: string; ids: string[]; recipe?: Recipe };

export function ScenesSection() {
  const {
    workspace,
    fullWorkspace,
    me,
    updateTweaks,
    syncPreferences,
    setActiveGroup,
  } = useWorkspace();
  const t = workspace.preferences.tweaks;
  const groups = fullWorkspace.groups;
  const list = scenes(t);
  const [draft, edit] = useState<Draft>();
  const [confirm, ask] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [syncing, busy] = useState(false);
  const start = (name = "", recipe?: Recipe) => {
    edit({ name, ids: workspace.groups.map((g) => g.id), recipe });
    ask(false);
  };
  const save = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (
      !name ||
      name === "默认桌面" ||
      list.some((s) => s.key !== draft.key && s.scene.name === name)
    ) {
      toast.error("请填写不重复的场景名称");
      return;
    }
    const selected = draft.ids.flatMap(
      (id) => groups.find((g) => g.id === id) ?? [],
    );
    if (!selected.length) {
      toast.error("请至少选择一个分类");
      return;
    }
    const key = draft.key || sceneKey();
    const old = list.find((s) => s.key === key)?.scene;
    if (draft.key && !old) {
      toast.error("场景已从其他设备删除");
      edit(undefined);
      return;
    }
    const layouts = buildLayouts(fullWorkspace, selected, draft.recipe);
    if (!draft.recipe) {
      const visible = buildLayouts(workspace, workspace.groups);
      for (const { id } of selected) {
        layouts[id] = old?.layouts[id] ?? visible[id] ?? layouts[id];
      }
    }
    const scene: Scene = {
      name,
      groupIds: selected.map((g) => g.id),
      style: old?.style ?? draft.recipe?.style ?? sceneStyle(t),
      layouts,
    };
    updateTweaks({ [key]: scene, activeScene: key });
    setActiveGroup(scene.groupIds[0]);
    edit(undefined);
  };
  const remove = () => {
    const key = draft?.key;
    if (!key) return;
    updateTweaks({
      [key]: undefined,
      ...(t.activeScene === key ? { activeScene: undefined } : {}),
    });
    edit(undefined);
  };
  const share = async (copy: boolean) => {
    const text = exportRecipe(workspace, fullWorkspace);
    if (text.length > MAX_RECIPE) {
      toast.error("布局过大，请选择分类较少的场景");
      return;
    }
    if (copy) {
      try {
        await navigator.clipboard.writeText(text);
        toast.success("布局已复制");
      } catch {
        toast.error("剪贴板不可用，请导出文件");
      }
      return;
    }
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "navhub-layout.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const load = async (source?: File) => {
    try {
      if (source && source.size > MAX_RECIPE)
        throw new Error("仅支持 128 KB 以内的布局");
      const text = source
        ? await source.text()
        : await navigator.clipboard.readText();
      start("导入布局", parseRecipe(text));
    } catch (err) {
      toast.error(
        err instanceof DOMException
          ? "读取失败，请使用文件导入"
          : err instanceof Error
            ? err.message
            : "无法导入布局",
      );
    }
  };
  if (draft)
    return (
      <div className="tw-content scene-content">
        <div className="scene-bar">
          <strong>{draft.key ? "编辑场景" : "创建场景"}</strong>
          <button type="button" onClick={() => edit(undefined)}>
            返回
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label>
            场景名称
            <input
              className="scene-name"
              placeholder="工作、阅读、家庭影音…"
              required
              maxLength={24}
              value={draft.name}
              onChange={(e) => edit({ ...draft, name: e.target.value })}
            />
          </label>
          <div className="scene-bar">
            显示的分类
            <button
              type="button"
              onClick={() =>
                edit({
                  ...draft,
                  ids:
                    draft.ids.length === groups.length
                      ? []
                      : groups.map((g) => g.id),
                })
              }
            >
              {draft.ids.length === groups.length ? "清空" : "全选"}
            </button>
          </div>
          <div className="scene-groups">
            {groups.map((g) => (
              <button
                type="button"
                key={g.id}
                aria-pressed={draft.ids.includes(g.id)}
                onClick={() =>
                  edit({
                    ...draft,
                    ids: draft.ids.includes(g.id)
                      ? draft.ids.filter((id) => id !== g.id)
                      : [...draft.ids, g.id],
                  })
                }
              >
                {g.name}
              </button>
            ))}
          </div>
          <p>
            {draft.recipe
              ? "将模板应用到新场景，保留默认桌面。"
              : "每个场景单独保存壁纸、分类顺序、桌面布局、Dock 和启动器。"}{" "}
            分类中的链接、文件夹和小组件内容共享。
          </p>
          <div className="scene-bar">
            <button
              className="scene-save"
              type="submit"
              disabled={!draft.name.trim() || !draft.ids.length}
            >
              保存并切换
            </button>
            {draft.key && (
              <button
                type="button"
                className="scene-remove"
                onClick={() => (confirm ? remove() : ask(true))}
              >
                {confirm ? "确认删除场景，保留分类" : "删除场景"}
              </button>
            )}
          </div>
        </form>
      </div>
    );
  return (
    <div className="tw-content scene-content">
      <div className="scene-bar">
        <strong>我的场景</strong>
        <button type="button" onClick={() => start()}>
          ＋ 新建场景
        </button>
      </div>
      <SceneList
        onEdit={(key) => {
          const scene = list.find((s) => s.key === key)?.scene;
          if (scene) {
            edit({
              key,
              name: scene.name,
              ids: scene.groupIds.filter((id) =>
                groups.some((g) => g.id === id),
              ),
            });
            ask(false);
          }
        }}
      />
      <div className="scene-bar">
        <small>
          {me && fullWorkspace.preferences.ownerId
            ? "桌面偏好随账号同步"
            : me
              ? "当前版本仅支持保存偏好"
              : import.meta.env.MODE === "demo"
                ? "演示偏好仅在当前页面生效"
                : "访客偏好仅保留在本地"}
        </small>
        {me && fullWorkspace.preferences.ownerId && (
          <button
            disabled={syncing}
            type="button"
            onClick={async () => {
              busy(true);
              try {
                await syncPreferences();
              } finally {
                busy(false);
              }
            }}
          >
            {syncing ? "同步中…" : "立即同步"}
          </button>
        )}
      </div>
      <strong>从模板创建</strong>
      <div className="scene-presets">
        {templates.map((item) => (
          <button
            type="button"
            key={item.theme}
            onClick={() =>
              start(item.name, { style: portableStyle(item), slots: [] })
            }
          >
            <span className={"tw-theme-swatch theme-" + item.theme}>
              <i />
              <i />
              <i />
              <i />
            </span>
            {item.name}
          </button>
        ))}
      </div>
      <strong>分享主题与布局</strong>
      <p>
        只包含外观与网格位置。私有壁纸、链接、名称和账号信息不会导出。导入时按分类与图标的原有顺序匹配。
      </p>
      <div className="scene-tools">
        <button type="button" onClick={() => void share(false)}>
          导出文件
        </button>
        <button type="button" onClick={() => file.current?.click()}>
          导入文件
        </button>
        <button type="button" onClick={() => void share(true)}>
          复制布局
        </button>
        <button type="button" onClick={() => void load()}>
          粘贴布局
        </button>
        <input
          type="file"
          hidden
          ref={file}
          accept=".json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
