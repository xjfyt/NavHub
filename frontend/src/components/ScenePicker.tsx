import { useState } from "react";
import { createPortal } from "react-dom";
import { useWorkspace } from "../hooks/useWorkspace";
import { scenes, selectedScene } from "../utils/scenes";
import { Modal, ModalClose } from "./Modal";
import { Icon } from "./Icon";
import "./scenes.css";

export function SceneList({
  onPick,
  onEdit,
}: {
  onPick?: () => void;
  onEdit?: (key: string) => void;
}) {
  const { fullWorkspace, updateTweaks, setActiveGroup } = useWorkspace();
  const { tweaks: t } = fullWorkspace.preferences;
  const active = selectedScene(t)?.key ?? "";
  const choices = [
    {
      key: "",
      scene: {
        name: "默认桌面",
        style: t,
        groupIds: fullWorkspace.groups.map((g) => g.id),
      },
    },
    ...scenes(t),
  ];
  return (
    <div className="scene-list">
      {choices.map(({ key, scene }) => {
        const ids = scene.groupIds.filter((id) =>
          fullWorkspace.groups.some((g) => g.id === id),
        );
        const theme =
          typeof scene.style.theme === "string" ? scene.style.theme : "dawn";
        return (
          <div key={key} className="scene-entry">
            <button
              type="button"
              className="scene-choice"
              aria-pressed={active === key}
              disabled={!!key && !ids.length}
              onClick={() => {
                if (active !== key) {
                  updateTweaks({ activeScene: key || undefined });
                  if (ids[0]) setActiveGroup(ids[0]);
                }
                onPick?.();
              }}
            >
              <span className={"tw-theme-swatch theme-" + theme} />
              <span>{scene.name}</span>
              <small>
                {ids.length ? ids.length + " 个分类" : "未选择分类"}
              </small>
              {active === key && <Icon name="check" size={16} />}
            </button>
            {key && onEdit && (
              <button
                type="button"
                aria-label={"编辑 " + scene.name}
                onClick={() => onEdit(key)}
              >
                编辑
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ScenePicker() {
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  if (!scenes(workspace.preferences.tweaks).length) return null;
  return (
    <>
      <button
        type="button"
        className="side-btn"
        aria-label="切换桌面场景"
        aria-haspopup="dialog"
        title="切换桌面场景"
        onClick={() => setOpen(true)}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />
        </svg>
      </button>
      {open &&
        createPortal(
          <Modal
            title="桌面场景"
            overlayClassName="scene-overlay"
            className="scene-dialog"
            onClose={() => setOpen(false)}
          >
            <div className="scene-bar">
              <strong>桌面场景</strong>
              <ModalClose aria-label="关闭">
                <Icon name="close" />
              </ModalClose>
            </div>
            <SceneList onPick={() => setOpen(false)} />
          </Modal>,
          document.body,
        )}
    </>
  );
}
