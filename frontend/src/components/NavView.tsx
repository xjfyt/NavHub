import React, { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { DragOverlay, useDraggable } from "@dnd-kit/core";
import { createPortal } from "react-dom";
import { useGridMotion, prefersStill } from "../hooks/useGridMotion";
import "./navMotion.css";
import { useDesktopMotion } from "../hooks/useDesktopMotion";
import { GroupView, IconView, Tweaks, WidgetView } from "../types";
import { opensInPlace } from "../utils/nativeClient";
import { isDockSite } from "../utils/dockActivity";
import { IconTile } from "./IconTile";
import { Icon } from "./Icon";
import { pickEmptyState } from "../utils/emptyState";
import { shouldUseContentVisibility } from "../utils/navVirtualization";
import { WIDGET_REGISTRY } from "../widgets";
import { useI18n } from "../i18n";
import type { NavGridItem, UseNavDndResult } from "../hooks/useNavDnd";

// The grid is always in its projected DOM order. The motion layer only
// animates the visual difference and never changes the hit geometry.
export const NavView = ({
  activeGroup,
  groups,
  icons,
  widgets,
  tweaks,
  setActiveGroup,
  onOpenIcon,
  onCtxTile,
  onAddClick,
  onExpandWidget,
  editable = false,
  onAddCategory,
  onGuestLogin,
  onAddIcon,
  dnd,
}: {
  activeGroup: string;
  groups: GroupView[];
  icons: IconView[];
  widgets: WidgetView[];
  tweaks: Tweaks;
  setActiveGroup: (id: string) => void;
  onOpenIcon: (
    e: React.MouseEvent | React.DragEvent | null,
    icon: IconView,
  ) => void;
  onCtxTile: (e: React.MouseEvent, item: IconView | WidgetView) => void;
  onAddClick: (e: React.MouseEvent) => void;
  onExpandWidget?: (w: WidgetView) => void;
  /** 当前用户能否在当前分类做写操作(非访客 + 分类可编辑)。决定空状态是否给「添加」入口。 */
  editable?: boolean;
  /** 打开「新建分类」弹窗(空工作区时引导)。 */
  onAddCategory?: () => void;
  onGuestLogin?: () => void;
  /** 打开「添加图标」弹窗(空分类时引导)。 */
  onAddIcon?: () => void;
  /** 拖拽协调结果，来自 Shell 层的 useNavDnd(与侧边栏共处同一 DndContext)。 */
  dnd: UseNavDndResult;
}) => {
  const { t } = useI18n();
  const { gridItems, activeItem } = dnd;
  const gridRef = useGridMotion(
    dnd.desktop,
    gridItems,
    activeGroup,
    dnd.activeId,
  );
  // ----- 滚轮翻页 -----
  const wheelLockRef = useRef(0);
  const wheelAccumRef = useRef(0);
  // 记录最近一次「本分类还能继续滚动」的时间，用于边界冷却：
  // 触控板惯性滑动在到达边缘的瞬间仍会持续发事件，没有冷却就会立刻跨页。
  const lastNativeScrollRef = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if (dnd.isDragging || tweaks.wheelPage === false) return;
    const ay = Math.abs(e.deltaY),
      ax = Math.abs(e.deltaX);
    if (ay < ax) return;
    // 1) 子元素自带滚动条 → 让子元素吃滚轮
    let el = e.target as HTMLElement | null;
    while (el && el !== e.currentTarget) {
      const s = getComputedStyle(el);
      if (
        (s.overflowY === "auto" || s.overflowY === "scroll") &&
        el.scrollHeight > el.clientHeight
      )
        return;
      el = el.parentElement;
    }
    // 2) 当前分类自身还能滚 → 走原生滚动，重置翻页累积
    const container = e.currentTarget as HTMLDivElement;
    const canScrollDown =
      container.scrollTop + container.clientHeight < container.scrollHeight - 1;
    const canScrollUp = container.scrollTop > 0;
    if ((e.deltaY > 0 && canScrollDown) || (e.deltaY < 0 && canScrollUp)) {
      wheelAccumRef.current = 0;
      lastNativeScrollRef.current = Date.now();
      return;
    }
    // 3) 已到顶/底：边界后 280ms 内的惯性事件忽略，防止"刚到边就被甩到下一分类"
    const now = Date.now();
    if (now - lastNativeScrollRef.current < 280) return;
    if (now < wheelLockRef.current) return;
    wheelAccumRef.current += e.deltaY;
    const threshold = tweaks.wheelSensitivity ?? 40;
    if (Math.abs(wheelAccumRef.current) < threshold) return;
    const dir = wheelAccumRef.current > 0 ? 1 : -1;
    const idx = groups.findIndex((g) => g.id === activeGroup);
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= groups.length) {
      wheelAccumRef.current = 0;
      wheelLockRef.current = now + 150;
      return;
    }
    wheelAccumRef.current = 0;
    wheelLockRef.current = now + 520;
    setActiveGroup(groups[nextIdx].id);
  };

  const currentIcons = useMemo(
    () => icons.filter((i) => i.groupId === activeGroup),
    [icons, activeGroup],
  );
  const currentWidgets = useMemo(
    () => widgets.filter((w) => w.groupId === activeGroup),
    [widgets, activeGroup],
  );

  const areaRef = useDesktopMotion(
    activeGroup,
    groups,
    currentIcons,
    dnd.isDragging,
  );
  // 拆分悬浮条小组件（独立渲染于顶部）和参与排序的网格元素。
  const floatingBars = useMemo(
    () =>
      currentWidgets
        .filter((w) => WIDGET_REGISTRY[w.widget]?.floatingBar)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [currentWidgets],
  );

  // 引导空状态：整个工作区没有分类 / 当前分类没有任何 icon&widget 时,
  // 给一张友好的引导卡片(而不是一片空白)。写操作入口只在 editable 时出现。
  const emptyState = pickEmptyState({
    hasGroups: groups.length > 0,
    hasItems: gridItems.length > 0,
    editable,
  });

  // 大网格的离屏节点无需参与逐帧几何检测。
  const starterGrid =
    !editable &&
    gridItems.length === 8 &&
    currentIcons.length === 8 &&
    currentIcons.every(
      (i) => i.size === "sq" && i.imageUrl?.startsWith("/brands/"),
    );
  const useContentVisibility = shouldUseContentVisibility(gridItems.length);

  // PERF-2: 把来自 Shell 的回调(onOpenIcon/onCtxTile/onExpandWidget,均为内联箭头、
  // 每次 Shell 渲染换引用)镜像进 ref,再用 useCallback([]) 暴露恒稳的包装回调。
  // 这样传给每个磁贴/单元格的 handler 引用永不变,React.memo 的浅比较才真正生效——
  // 拖拽/编辑某一项时,其余项的 props 全等不变,不再重渲染。
  const handlersRef = useRef({ onOpenIcon, onCtxTile, onExpandWidget });
  useLayoutEffect(() => {
    handlersRef.current = { onOpenIcon, onCtxTile, onExpandWidget };
  });
  const handleOpenIcon = useCallback(
    (e: React.MouseEvent, x: IconView) =>
      handlersRef.current.onOpenIcon(e as React.MouseEvent, x),
    [],
  );
  const handleCtxTile = useCallback(
    (e: React.MouseEvent, item: IconView | WidgetView) =>
      handlersRef.current.onCtxTile(e, item),
    [],
  );
  const handleExpandWidget = useCallback((w: WidgetView) => {
    handlersRef.current.onExpandWidget?.(w);
  }, []);

  const newTab = !opensInPlace(tweaks.iconOpen);
  // 保留原门控:仅当父级提供了 onExpandWidget 时,带 renderDetail 的小组件才「可展开」。
  const widgetsExpandable = !!onExpandWidget;

  // DragOverlay 用的一次性内容渲染(单个、瞬时,不进入 memo 网格,无需稳定化)。
  const renderItemContent = (item: NavGridItem) => (
    <NavCellContent
      item={item}
      newTab={newTab}
      widgetsExpandable={widgetsExpandable}
      onOpenIcon={handleOpenIcon}
      onCtxTile={handleCtxTile}
      onExpandWidget={handleExpandWidget}
    />
  );

  return (
    <div
      className="content nav-content"
      onWheel={onWheel}
      data-dragging={dnd.isDragging || undefined}
    >
      <div
        ref={areaRef}
        className={"nav-area" + (starterGrid ? " starter-area" : "")}
        style={{
          maxWidth:
            tweaks.iconAreaWidth === 0 || tweaks.iconAreaWidth === undefined
              ? "100%"
              : tweaks.iconAreaWidth,
        }}
      >
        {/* 顶部保留区：永远渲染，用 min-height 把搜索条空间撑开。
            分类内即使没有搜索小组件，这块区域也是空白保留，不允许图标进入。 */}
        <div
          className={
            "nav-top-reserve" + (floatingBars.length > 0 ? " has-bar" : "")
          }
        >
          {floatingBars.map((fb) => {
            const r = WIDGET_REGISTRY[fb.widget];
            if (!r) return null;
            return (
              <div
                key={fb.id}
                className="floating-bar-slot"
                role="presentation"
                data-nav-item-id={fb.id}
                data-nav-item-type="widget"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCtxTile(e, fb);
                }}
              >
                {r.render(fb)}
              </div>
            );
          })}
        </div>
        {emptyState && !dnd.isDragging ? (
          <div className="nav-empty">
            <div className="nav-empty-glyph">
              <Icon
                name={emptyState === "no-groups" ? "grid" : "plus"}
                size={30}
              />
            </div>
            {emptyState === "no-groups" ? (
              <>
                <div className="nav-empty-title">
                  {t("nav.empty.noGroupsTitle")}
                </div>
                <div className="nav-empty-desc">
                  {editable
                    ? t("nav.empty.noGroupsDescEditable")
                    : t("nav.empty.noGroupsDescReadonly")}
                </div>
                {onGuestLogin && (
                  <button
                    type="button"
                    className="nav-empty-btn primary"
                    onClick={onGuestLogin}
                  >
                    {t("common.login")}
                  </button>
                )}
                {editable && onAddCategory ? (
                  <div className="nav-empty-actions">
                    <button
                      type="button"
                      className="nav-empty-btn primary"
                      onClick={onAddCategory}
                    >
                      <Icon name="plus" size={16} />
                      {t("nav.empty.addFirstGroup")}
                    </button>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="nav-empty-title">
                  {t("nav.empty.noItemsTitle")}
                </div>
                <div className="nav-empty-desc">
                  {editable
                    ? t("nav.empty.noItemsDescEditable")
                    : t("nav.empty.noItemsDescReadonly")}
                </div>
                {editable && onAddIcon ? (
                  <div className="nav-empty-actions">
                    <button
                      type="button"
                      className="nav-empty-btn primary"
                      onClick={onAddIcon}
                    >
                      <Icon name="plus" size={16} />
                      {t("nav.empty.addFirstIcon")}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}
        <div
          ref={gridRef}
          className={"nav-grid" + (useContentVisibility ? " nav-grid-cv" : "")}
        >
          {gridItems.map((item) => (
            <NavGridCell
              key={item.id}
              item={item}
              disabled={
                item.kind === "icon"
                  ? (!editable || item.icon.readOnly) &&
                    !(dnd.dockEnabled && isDockSite(item.icon))
                  : !editable || item.widget.readOnly
              }
              dockPlaceholder={dnd.fromDock && item.id === dnd.activeId}
              merge={
                item.id === dnd.mergeId
                  ? dnd.armed
                    ? "armed"
                    : "pending"
                  : undefined
              }
              dropLabel={
                item.id !== dnd.mergeId || item.kind !== "icon"
                  ? undefined
                  : item.icon.isFolder
                    ? activeItem?.kind === "icon" && activeItem.icon.isFolder
                      ? "合并文件夹"
                      : "放入文件夹"
                    : "新建文件夹"
              }
              newTab={newTab}
              widgetsExpandable={widgetsExpandable}
              onOpenIcon={handleOpenIcon}
              onCtxTile={handleCtxTile}
              onExpandWidget={handleExpandWidget}
            />
          ))}
          {!tweaks.hideAddIcon && (
            <button
              type="button"
              className="nav-cell w-1 h-1 nav-add-cell"
              onClick={(e) => onAddClick(e)}
            >
              <span className="nav-add-square">
                <Icon name="plus" size={28} />
              </span>
              <span className="nav-add-label">{t("nav.add")}</span>
            </button>
          )}
        </div>
        {createPortal(
          <DragOverlay
            zIndex={100001}
            className="nav-motion-overlay"
            style={{ pointerEvents: "none" }}
            dropAnimation={
              dnd.armed || prefersStill()
                ? null
                : {
                    duration: 155,
                    easing: "cubic-bezier(.2,.78,.22,1)",
                  }
            }
          >
            {activeItem ? (
              <div
                className={`nav-cell w-${activeItem.span.w} h-${activeItem.span.h} nav-motion-tile`}
                data-armed={dnd.armed || undefined}
                aria-hidden="true"
              >
                {renderItemContent(activeItem)}
              </div>
            ) : null}
          </DragOverlay>,
          document.body,
        )}
      </div>
    </div>
  );
};

// PERF-2: 单元格内容(widget 槽 / 图标磁贴)。所有交互回调由父级以恒稳引用传入,
// item 来自 gridItems memo 逐项稳定,newTab 为基元 —— 故可安全 React.memo,
// 拖拽/编辑某一项时其余单元格 props 全等不变,跳过重渲染。
const NavCellContentImpl = ({
  item,
  newTab,
  widgetsExpandable,
  onOpenIcon,
  onCtxTile,
  onExpandWidget,
}: {
  item: NavGridItem;
  newTab: boolean;
  widgetsExpandable: boolean;
  onOpenIcon: (e: React.MouseEvent, icon: IconView) => void;
  onCtxTile: (e: React.MouseEvent, item: IconView | WidgetView) => void;
  onExpandWidget: (w: WidgetView) => void;
}) => {
  if (item.kind === "widget") {
    const w = item.widget;
    const r = WIDGET_REGISTRY[w.widget];
    if (!r) {
      return (
        <div
          className="widget-slot widget-invalid"
          data-nav-item-id={w.id}
          data-nav-item-type="widget"
        >
          无效小组件
        </div>
      );
    }
    const canExpand = !!r.renderDetail && widgetsExpandable;
    return (
      <div
        role="presentation"
        className={"widget-slot" + (canExpand ? " expandable" : "")}
        data-nav-item-id={w.id}
        data-nav-item-type="widget"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onCtxTile(e, w);
        }}
      >
        <div
          className="widget-content"
          role="presentation"
          onClick={
            canExpand
              ? (e) => {
                  if (
                    (e.target as HTMLElement).closest(
                      "a, button, input, textarea, select, [data-nobubble]",
                    )
                  )
                    return;
                  onExpandWidget(w);
                }
              : undefined
          }
        >
          {canExpand && (
            <button
              type="button"
              className="sr-only"
              onClick={() => onExpandWidget(w)}
            >
              展开{r.name}
            </button>
          )}
          {r.render(w)}
        </div>
      </div>
    );
  }
  const ic = item.icon;
  return (
    <div
      className="icon-cell-inner"
      data-nav-item-id={ic.id}
      data-nav-item-type="icon"
      data-nav-item-folder={ic.isFolder ? "true" : undefined}
    >
      <IconTile
        icon={ic}
        newTab={newTab}
        onClick={onOpenIcon}
        onContext={onCtxTile}
      />
    </div>
  );
};
const NavCellContent = React.memo(NavCellContentImpl);

// Draggable only. Registering hundreds of droppables here would request
// their layout and trigger sortable context updates on every pointer move.
const NavGridCell = React.memo(function Cell({
  disabled,
  dockPlaceholder,
  merge,
  dropLabel,
  ...content
}: React.ComponentProps<typeof NavCellContent> & {
  disabled: boolean;
  dockPlaceholder: boolean;
  merge?: "armed" | "pending";
  dropLabel?: string;
}) {
  const { item } = content;
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: item.id,
    disabled: disabled || dockPlaceholder,
  });

  const canStart = (target: EventTarget) =>
    item.kind !== "widget" ||
    !(
      target instanceof Element &&
      target.closest(
        "a, button, input, textarea, select, [contenteditable=true], [data-nobubble]",
      )
    );
  return (
    <div
      ref={setNodeRef}
      data-drop={merge}
      data-drop-label={dropLabel}
      className={
        `nav-cell w-${item.span.w} h-${item.span.h}` +
        (isDragging || dockPlaceholder ? " is-dragging" : "")
      }
      role="presentation"
      onMouseDown={(e) => {
        if (e.button === 0 && canStart(e.target)) listeners?.onMouseDown(e);
      }}
      onTouchStart={(e) => {
        if (canStart(e.target)) listeners?.onTouchStart(e);
      }}
    >
      <NavCellContent {...content} />
    </div>
  );
});
