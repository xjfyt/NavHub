import { RecordDockVisit } from "../utils/dockActivity";
import React, { useEffect, useState } from "react";
import { FolderItemView, IconView } from "../types";
import { DEFAULT_ICON_COLORS } from "../constants/design";
import { Icon } from "./Icon";
import { SiteImage } from "./SiteImage";
import { parseBuiltinIconUrl, safeHttpUrl } from "../utils/iconSources";
import { useDraggable } from "@dnd-kit/core";
import { useGridMotion } from "../hooks/useGridMotion";
import type { UseNavDndResult } from "../hooks/useNavDnd";

export const FolderOverlay = ({
  folder,
  onClose,
  dnd,
  onRename,
  onItemContext,
}: {
  folder: IconView;
  onClose: () => void;
  dnd: UseNavDndResult;
  onRename?: (newName: string) => void;
  onItemContext?: (e: React.MouseEvent, item: FolderItemView) => void;
}) => {
  const [anim, setAnim] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(folder.name || "");
  const gridRef = useGridMotion(
    dnd.folderGrid,
    dnd.folderItems,
    folder.id,
    dnd.activeId,
  );
  const closeTimer = React.useRef<number | undefined>(undefined);
  const nameInput = React.useRef<HTMLInputElement>(null);
  const dialog = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    if (editingName) nameInput.current?.select();
    else if (!dnd.isDragging) dialog.current?.focus({ preventScroll: true });
  }, [editingName, dnd.isDragging]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setAnim(true));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(closeTimer.current);
    };
  }, []);

  const close = () => {
    if (dnd.isDragging) return;
    setAnim(false);
    clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(onClose, 190);
  };

  const renderGlyph = (item: FolderItemView) => {
    const builtin = parseBuiltinIconUrl(item.imageUrl);
    const plain = !!item.imageUrl && (item.imageStyle || "plain") === "plain";
    const shapeClass =
      item.imageRadius === "square" ? "radius-square" : "radius-rounded";
    if (builtin) {
      return (
        <span
          className={"tile-image-glyph " + shapeClass + (plain ? " plain" : "")}
        >
          <Icon name={builtin} size="100%" stroke={1.8} />
        </span>
      );
    }
    if (item.imageUrl) {
      return (
        <SiteImage
          key={item.imageUrl}
          item={item}
          className={
            "tile-image " + shapeClass + (plain ? " plain" : " framed")
          }
        />
      );
    }
    return item.letter || item.name?.[0] || "?";
  };

  return (
    <div
      className={"folder-overlay " + (anim ? "open" : "")}
      data-dragging={dnd.isDragging || undefined}
      ref={dialog}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={folder.name || "文件夹"}
      onKeyDownCapture={(e) => {
        if (
          e.key === "Escape" &&
          !editingName &&
          !dnd.isDragging &&
          !e.nativeEvent.isComposing
        )
          close();
      }}
      style={{
        position: "fixed",
        pointerEvents: dnd.isDragging ? "none" : undefined,
        inset: 0,
        zIndex: 99999,
        background: "rgba(0,0,0,0.4)",
        backdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        opacity: anim ? 1 : 0,
        transition: "opacity 250ms ease",
      }}
    >
      <button
        aria-label="关闭文件夹"
        type="button"
        disabled={dnd.isDragging}
        onClick={close}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          position: "absolute",
          inset: 0,
          background: "transparent",
          border: "none",
        }}
      />
      <div
        className="folder-overlay-content"
        style={{
          position: "relative",
          width: "min(90vw, 420px)",
          pointerEvents: "auto",
          background: "var(--glass-bg-strong)",
          backdropFilter: "blur(20px) saturate(150%)",
          borderRadius: "32px",
          padding: "28px 24px",
          boxShadow:
            "0 24px 48px rgba(0,0,0,0.2), 0 0 0 1px rgba(255,255,255,0.1) inset",
          display: "flex",
          flexDirection: "column",
          gap: "24px",
          transform: anim ? "scale(1)" : "scale(0.95)",
          transition: "transform 250ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            fontSize: "20px",
            fontWeight: 600,
            color: "var(--text)",
            textShadow: "0 2px 4px rgba(0,0,0,0.2)",
          }}
        >
          {editingName ? (
            <input
              ref={nameInput}
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onBlur={() => {
                setEditingName(false);
                if (onRename && nameValue.trim() !== folder.name)
                  onRename(nameValue.trim());
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  setEditingName(false);
                  if (onRename && nameValue.trim() !== folder.name)
                    onRename(nameValue.trim());
                } else if (e.key === "Escape") {
                  // UX-23:Esc 取消内联重命名,恢复原名且不触发保存
                  e.stopPropagation();
                  setNameValue(folder.name || "");
                  setEditingName(false);
                }
              }}
              onClick={(e) => e.stopPropagation()}
              aria-label="文件夹名称"
              style={{
                background: "transparent",
                border: "none",
                borderBottom: "1px dashed rgba(255,255,255,0.4)",
                color: "var(--text)",
                fontSize: "20px",
                fontWeight: 600,
                textAlign: "center",
                outline: "none",
                width: "100%",
                maxWidth: "200px",
              }}
            />
          ) : (
            <>
              <button
                type="button"
                disabled={!onRename}
                onClick={(e) => {
                  if (onRename) {
                    e.stopPropagation();
                    setNameValue(folder.name || "");
                    setEditingName(true);
                  }
                }}
                style={{
                  cursor: onRename ? "pointer" : "default",
                  font: "inherit",
                  color: "inherit",
                  background: "none",
                  border: "none",
                  padding: 0,
                }}
                title={onRename ? "重命名" : undefined}
              >
                {folder.name || "文件夹"}
              </button>
              {onRename && (
                <button
                  type="button"
                  className="folder-rename-btn"
                  aria-label="重命名文件夹"
                  title="重命名"
                  onClick={(e) => {
                    e.stopPropagation();
                    setNameValue(folder.name || "");
                    setEditingName(true);
                  }}
                  style={{
                    background: "transparent",
                    border: 0,
                    padding: 4,
                    borderRadius: 6,
                    display: "grid",
                    placeItems: "center",
                    color: "var(--text-soft)",
                    cursor: "pointer",
                  }}
                >
                  <Icon name="edit" size={15} />
                </button>
              )}
            </>
          )}
        </div>
        <div
          ref={gridRef}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gridAutoRows: "94px",
            overflowY: "auto",
            overscrollBehavior: "contain",
            maxHeight: "min(60vh, 540px)",
            gap: "20px",
          }}
        >
          {dnd.folderItems.map((it) => {
            const c =
              DEFAULT_ICON_COLORS[it.color % DEFAULT_ICON_COLORS.length] ||
              DEFAULT_ICON_COLORS[0];
            const plain =
              !!it.imageUrl && (it.imageStyle || "plain") === "plain";
            const shapeClass =
              it.imageRadius === "square" ? "radius-square" : "radius-rounded";

            return (
              <FolderCell
                key={it.id}
                item={it}
                disabled={
                  (!onRename || folder.readOnly) &&
                  !(dnd.dockEnabled && safeHttpUrl(it.url))
                }
                placeholder={
                  it.id === dnd.activeId &&
                  !folder.folderItems.some((child) => child.id === it.id)
                }
                onItemContext={onItemContext}
              >
                <div
                  className={
                    "fi-icon " + shapeClass + (plain ? " has-plain-image" : "")
                  }
                  style={{
                    background: plain ? "transparent" : c.bg,
                    width: "64px",
                    height: "64px",
                    borderRadius: "16px",
                    display: "grid",
                    placeItems: "center",
                    fontSize: "28px",
                    fontWeight: 600,
                    color: "#fff",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                  }}
                >
                  {renderGlyph(it)}
                </div>
                <div
                  style={{
                    fontSize: "13px",
                    color: "var(--text)",
                    fontWeight: 500,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "80px",
                    textAlign: "center",
                  }}
                >
                  {it.name}
                </div>
              </FolderCell>
            );
          })}
        </div>
      </div>
    </div>
  );
};

function FolderCell({
  item,
  placeholder,
  disabled,
  children,
  onItemContext,
}: {
  item: FolderItemView;
  placeholder: boolean;
  disabled: boolean;
  children: React.ReactNode;
  onItemContext?: (e: React.MouseEvent, item: FolderItemView) => void;
}) {
  const recordVisit = React.useContext(RecordDockVisit);
  // A grid tile hovering in the folder is still registered in the desktop.
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: placeholder ? "preview:" + item.id : item.id,
    disabled: disabled || placeholder,
  });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={
        "folder-motion-cell" + (isDragging || placeholder ? " is-dragging" : "")
      }
      {...listeners}
      onClick={() => {
        const url = safeHttpUrl(item.url);
        if (url) {
          recordVisit(item.id);
          window.open(url, "_blank", "noopener,noreferrer");
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onItemContext?.(e, item);
      }}
    >
      {children}
    </button>
  );
}
