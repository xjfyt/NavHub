import { canUseServices } from "../services/access";
import React, { useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { GroupView, Me } from "../types";
import { Icon } from "./Icon";
import { groupDroppableId } from "../utils/dragTarget";
import { useI18n } from "../i18n";

export const Sidebar = ({
  scenePicker,
  groups,
  activeGroup,
  setActiveGroup,
  user,
  onAvatar,
  showLaunchpad,
  showServices,
  sidebarMode,
  onContext,
  onAddCategory,
  onReorderGroup,
  dndActiveItemId = null,
}: {
  scenePicker?: React.ReactNode;
  groups: GroupView[];
  activeGroup: string;
  setActiveGroup: (id: string) => void;
  user: Me | null;
  onAvatar: () => void;
  showServices: () => void;
  showLaunchpad: () => void;
  sidebarMode: "pinned" | "autohide" | "hidden";
  onContext?: (e: React.MouseEvent, id: string) => void;
  onAddCategory: () => void;
  onReorderGroup: (old: string, to: string) => void;
  /**
   * UX-27：当前是否有图标/组件正被 @dnd-kit 拖拽(来自 Shell 的 useNavDnd)。
   * 非 null 时，分类按钮作为 @dnd-kit droppable 亮起，提示「可拖到这里移动到该分类」。
   */
  dndActiveItemId?: string | null;
}) => {
  const { t } = useI18n();
  const [dragId, setDragId] = useState<string | null>(null);
  if (sidebarMode === "hidden") return null;
  const cls =
    "sidebar glass" +
    (dndActiveItemId
      ? " nav-receiving"
      : sidebarMode === "autohide"
        ? " auto-hide"
        : "");

  const isGuest = user === null;
  const label = isGuest
    ? t("common.login")
    : user!.displayName || user!.username;
  const initials = isGuest
    ? "访"
    : (user!.displayName || user!.username).substring(0, 2).toUpperCase();

  return (
    <aside className={cls} aria-label="导航侧边栏">
      <div className="sidebar-top">
        {groups.map((g) => (
          <CategoryButton
            key={g.id}
            group={g}
            active={activeGroup === g.id}
            isGuest={isGuest}
            // 当前正被 @dnd-kit 拖拽的元素不在本分类时，本按钮才作为可投放目标亮起。
            dndDropActive={dndActiveItemId !== null && !g.readOnly}
            onDragStart={() => {
              if (!isGuest) setDragId(g.id);
            }}
            onDragOver={(e) => {
              if (dragId) e.preventDefault();
            }}
            onDragEnd={() => setDragId(null)}
            onDrop={() => {
              if (dragId && !isGuest && dragId !== g.id)
                onReorderGroup(dragId, g.id);
              setDragId(null);
            }}
            onClick={() => setActiveGroup(g.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isGuest) onContext?.(e, g.id);
            }}
          />
        ))}
        {!isGuest ? (
          <button className="side-btn add-cat" onClick={onAddCategory}>
            <Icon name="plus" size={18} />
            <span className="side-tip">新建分组</span>
          </button>
        ) : null}
      </div>
      <div className="sidebar-bottom">
        {scenePicker}
        {(canUseServices(user) || import.meta.env.MODE === "demo") && (
          <button
            type="button"
            className="side-btn sidebar-services"
            title="服务中心"
            aria-label="服务中心"
            onClick={showServices}
          >
            <Icon name="activity" size={19} />
          </button>
        )}
        <button
          type="button"
          className="side-btn sidebar-launchpad"
          onClick={showLaunchpad}
          aria-label="启动器"
          aria-haspopup="dialog"
          aria-keyshortcuts="Alt+L"
        >
          <Icon name="grid" size={20} />
          <span className="side-tip">启动器</span>
        </button>
        {!(isGuest && import.meta.env.MODE === "demo") && (
          <button
            className="side-btn avatar-btn"
            onClick={onAvatar}
            title={isGuest ? "点击登录" : label}
          >
            {!isGuest && user!.avatarUrl ? (
              <div className="side-avatar">
                <img
                  src={user!.avatarUrl}
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: "50%",
                    objectFit: "cover",
                  }}
                  alt=""
                />
              </div>
            ) : (
              <div
                className="side-avatar"
                style={{
                  background: isGuest
                    ? "linear-gradient(135deg,#6b7280,#374151)"
                    : "linear-gradient(135deg,#ffd7a5,#c98a68)",
                  color: "#fff",
                }}
              >
                {initials}
              </div>
            )}
            <span className="side-tip">{label}</span>
          </button>
        )}
      </div>
    </aside>
  );
};

// 分类自身原生重排，导航内容统一由 DndContext 协调。
const CategoryButton = ({
  group,
  active,
  isGuest,
  dndDropActive,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  onClick,
  onContextMenu,
}: {
  group: GroupView;
  active: boolean;
  isGuest: boolean;
  dndDropActive: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onDrop: (e: React.DragEvent) => void;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) => {
  // @dnd-kit droppable —— id 用 "group:<id>" 命名空间(见 utils/dragTarget)。
  const { setNodeRef, isOver } = useDroppable({
    id: groupDroppableId(group.id),
    data: { name: group.name },
    disabled: group.readOnly || isGuest,
  });
  const showDndTarget = dndDropActive && !active;
  return (
    <button
      ref={setNodeRef}
      data-group-id={group.id}
      className={
        "side-btn cat " +
        (active ? "active" : "") +
        (showDndTarget ? " dnd-drop-zone" : "") +
        (showDndTarget && isOver ? " dnd-drop-over" : "")
      }
      draggable={!isGuest}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDrop={onDrop}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      <Icon name={group.icon || "grid"} size={18} />
      <span className="side-tip">{group.name}</span>
    </button>
  );
};
