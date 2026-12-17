import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragMoveEvent,
  type DragStartEvent,
  type DndContextProps,
} from "@dnd-kit/core";
import { useI18n } from "../i18n";
import { IconView, WidgetView } from "../types";
import { isDockSite } from "../utils/dockActivity";
import {
  mouseActivationConstraint,
  touchActivationConstraint,
} from "../utils/dndSensors";
import { MERGE_DWELL_MS } from "../utils/mergeDecision";
import {
  childAsIcon,
  previewFolderFor,
  type LayoutDrop,
  type LayoutOrder,
} from "../utils/layoutUpdate";
import {
  approachIndex,
  edgeSpeed,
  inspectSlot,
  project,
  type CellSpan,
} from "../utils/navLayout";
import type { MotionGrid } from "./useGridMotion";
import { WIDGET_REGISTRY, WidgetSizeId, snapWidgetSize } from "../widgets";
function spanForIcon(icon: IconView): CellSpan {
  if (icon.isFolder) {
    if (icon.size === "lg-4" || icon.size === "lg-9" || icon.size === "lg")
      return { w: 2, h: 2 };
    if (icon.size === "pill-size") return { w: 3, h: 1 };
    return { w: 1, h: 1 };
  }
  if (icon.size === "lg") return { w: 2, h: 2 };
  if (icon.size === "pill-size") return { w: 3, h: 1 };
  return { w: 1, h: 1 };
}

function spanForWidget(widget: WidgetView): CellSpan {
  const reg = WIDGET_REGISTRY[widget.widget];
  const sizeKey = (snapWidgetSize(widget.wSpan, widget.wRow) ||
    reg?.defaultSize ||
    "medium") as WidgetSizeId;
  if (sizeKey === "small") return { w: 3, h: 1 };
  if (sizeKey === "large") return { w: 4, h: 2 };
  return { w: 2, h: 2 };
}

export type NavGridItem =
  | {
      kind: "icon";
      id: string;
      icon: IconView;
      sortOrder: number;
      span: CellSpan;
    }
  | {
      kind: "widget";
      id: string;
      widget: WidgetView;
      sortOrder: number;
      span: CellSpan;
    };

export type NavDrop = LayoutDrop & {
  kind: "icon" | "widget" | "folder-item";
  index: number;
};
export interface UseNavDndArgs {
  activeGroup: string;
  icons: IconView[];
  widgets: WidgetView[];
  openedFolder: IconView | null;
  setOpenedFolder: (folder: IconView | null) => void;
  setActiveGroup: (id: string) => void;
  canEditGroup: (id: string) => boolean;
  onReorderGroupItems: (groupId: string, items: LayoutOrder) => void;
  onReorderFolderItems: (folderId: string, order: string[]) => void;
  onDropItem: (drop: NavDrop) => void;
  dockEnabled: boolean;
  onPinDockIcon: (id: string) => boolean;
}

type Point = { x: number; y: number };
interface Preview {
  item: NavGridItem;
  index: number;
  groupId: string;
  folderId?: string;
  mergeId?: string;
  armed?: boolean;
  fromDock?: boolean;
  pinOnly?: boolean;
}

interface DragSession {
  sourceGroupId: string;
  sourceFolder: IconView | null;
  fromDock: boolean;
  pinOnly: boolean;
  pinToDock?: boolean;
  item: NavGridItem;
  point: Point;
  origin: Point;
  nativeMove: boolean;
  frame?: number;
  timer?: number;
  abort: AbortController;
  // Dwell confirmation always belongs to one particular target.
  dwell?: { key: string; since: number };
  entrance?: { id: string; point: Point; index: number };
  lastShift?: Point;
  previousScroll: number;
  landing?: NavDrop;
}

const SWITCH_MS = 380;
const OPEN_MS = 720;
const LEAVE_MS = 145;

function pointOf(event: Event) {
  const p =
    "changedTouches" in event
      ? (event as TouchEvent).changedTouches[0]
      : (event as MouseEvent);
  return { x: p.clientX, y: p.clientY };
}

function stop(session: DragSession) {
  session.abort.abort();
  if (session.frame != null) cancelAnimationFrame(session.frame);
  clearTimeout(session.timer);
}

// A drop back on the source link can still fire the anchor's native default
// action. dnd-kit stops click propagation but cannot prevent navigation.
function suppressDropClick() {
  const controller = new AbortController();
  const options = { capture: true, once: true, signal: controller.signal };
  window.addEventListener(
    "click",
    (event) => {
      if (
        event.detail &&
        event.target instanceof Element &&
        event.target.closest(".nav-cell, .folder-motion-cell, .shortcut-dock")
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    options,
  );
  window.addEventListener("pointerdown", () => controller.abort(), options);
  window.setTimeout(() => controller.abort(), 350);
}

function fromIcon(icon: IconView): NavGridItem {
  return {
    kind: "icon",
    icon,
    id: icon.id,
    sortOrder: icon.sortOrder,
    span: spanForIcon(icon),
  };
}

function groupItems({
  icons,
  widgets,
  activeGroup,
}: Pick<UseNavDndArgs, "icons" | "widgets" | "activeGroup">) {
  const items: NavGridItem[] = [];
  for (const w of widgets) {
    if (w.groupId === activeGroup && !WIDGET_REGISTRY[w.widget]?.floatingBar) {
      items.push({
        kind: "widget",
        widget: w,
        id: w.id,
        sortOrder: w.sortOrder,
        span: spanForWidget(w),
      });
    }
  }
  for (const icon of icons)
    if (icon.groupId === activeGroup) items.push(fromIcon(icon));
  return items.sort((a, b) => a.sortOrder - b.sortOrder);
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function useNavDnd(args: UseNavDndArgs) {
  const { icons, widgets, activeGroup } = args;
  const [draftFolder, setDraftFolder] = useState<IconView | null>(null);
  const openedFolder = draftFolder ?? args.openedFolder;
  function setOpenedFolder(folder: IconView | null) {
    setDraftFolder(null);
    args.setOpenedFolder(folder);
  }
  const { lang } = useI18n();
  const spoken = useRef({ name: "", outcome: "" });
  // dnd-kit otherwise reads database identifiers and announces keyboard
  // shortcuts for its default sensors, which this grid does not use.
  const accessibility = useMemo<DndContextProps["accessibility"]>(() => {
    const zh = lang === "zh";
    const cancelled = () =>
      zh ? "已取消拖动，位置未改变。" : "Drag cancelled. Position unchanged.";
    return {
      screenReaderInstructions: {
        draggable: zh
          ? "拖动可调整位置。触屏请长按后拖动。按 Esc 取消。"
          : "Drag to reposition. On touchscreens, press and hold first. Press Escape to cancel.",
      },
      announcements: {
        onDragStart: () =>
          zh
            ? `开始拖动“${spoken.current.name}”。`
            : `Dragging ${spoken.current.name}.`,
        onDragOver: ({ over }) => {
          const group = over?.data.current?.name;
          if (group)
            return zh
              ? `松开移至分类“${group}”，停留可预览。`
              : `Release to move to ${group}. Hold to preview.`;
        },
        onDragEnd: () => spoken.current.outcome || cancelled(),
        onDragCancel: cancelled,
      },
    };
  }, [lang]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: mouseActivationConstraint }),
    useSensor(TouchSensor, { activationConstraint: touchActivationConstraint }),
  );
  const session = useRef<DragSession | null>(null);
  const desktop = useRef<MotionGrid | null>(null);
  const folderGrid = useRef<MotionGrid | null>(null);
  const registerDesktop = useCallback((grid: MotionGrid | null) => {
    desktop.current = grid;
  }, []);
  const registerFolder = useCallback((grid: MotionGrid | null) => {
    folderGrid.current = grid;
  }, []);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [overDock, setOverDock] = useState(false);
  const base = useMemo(
    () => groupItems({ icons, widgets, activeGroup }),
    [icons, widgets, activeGroup],
  );
  const item = preview?.item;
  const index = preview?.index;
  const previewGroup = preview?.groupId;
  const previewFolder = preview?.folderId;
  const gridItems = useMemo(() => {
    if (
      !item ||
      previewGroup !== activeGroup ||
      previewFolder ||
      index == null ||
      index < 0
    )
      return base;
    return project(base, item, index);
  }, [item, base, activeGroup, previewGroup, previewFolder, index]);

  const folderItems = useMemo(() => {
    const entries = openedFolder?.folderItems ?? [];
    if (
      !openedFolder ||
      openedFolder.id !== previewFolder ||
      item?.kind !== "icon" ||
      index == null ||
      index < 0
    )
      return entries;
    return project(entries, item.icon, index);
  }, [openedFolder, previewFolder, item, index]);

  // Timers and frame callbacks may outlive a category / overlay transition.
  const latest = useRef({ args, base, gridItems, preview });
  useLayoutEffect(() => {
    latest.current = {
      args: { ...args, openedFolder, setOpenedFolder },
      base,
      gridItems,
      preview,
    };
  });
  useEffect(
    () => () => {
      if (session.current) stop(session.current);
    },
    [],
  );

  function schedule(s: DragSession) {
    if (s.frame != null || session.current !== s) return;
    s.frame = requestAnimationFrame(() => {
      s.frame = undefined;
      if (session.current === s) advance(s, false);
    });
  }

  function advance(s: DragSession, release: boolean) {
    const { args: a, gridItems: grid, preview: shown } = latest.current;
    const { canEditGroup, activeGroup: group, openedFolder: folder } = a;
    const { item: active, point, sourceFolder, sourceGroupId } = s;
    const { x, y } = point;
    const start = {
      id: active.id,
      kind: sourceFolder ? ("folder-item" as const) : active.kind,
      sourceGroupId,
      sourceFolderId: sourceFolder?.id,
    };
    const show = (next: Preview) => {
      if (
        release ||
        (shown &&
          shown.index === next.index &&
          shown.groupId === next.groupId &&
          shown.folderId === next.folderId &&
          shown.mergeId === next.mergeId &&
          shown.armed === next.armed)
      )
        return;
      setPreview({ ...next, fromDock: s.fromDock });
    };
    const now = performance.now();
    clearTimeout(s.timer);
    const dwell = (key: string, ms: number) => {
      if (s.dwell?.key !== key) s.dwell = { key, since: now };
      const rest = ms - (now - s.dwell.since);
      if (rest <= 0) return true;
      if (!release) s.timer = window.setTimeout(() => schedule(s), rest);
      return false;
    };
    const clearCue = () => {
      s.dwell = undefined;
      if (shown?.mergeId)
        show({ ...shown, mergeId: undefined, armed: undefined });
    };

    s.landing = undefined;
    const under = document.elementFromPoint(x, y);
    const pinToDock =
      !s.fromDock &&
      a.dockEnabled &&
      active.kind === "icon" &&
      isDockSite(active.icon) &&
      !!under?.closest("[data-dock-drop]");
    if (pinToDock !== !!s.pinToDock) {
      s.pinToDock = pinToDock;
      setOverDock(pinToDock);
    }
    if (pinToDock || s.pinOnly || !canEditGroup(sourceGroupId)) {
      clearCue();
      return;
    }
    if (s.fromDock && !under?.closest(".nav-content")) return;
    const button = under?.closest<HTMLElement>("[data-group-id]");
    const dest = button?.dataset.groupId;
    if (dest) {
      if (!canEditGroup(dest)) {
        clearCue();
        return;
      }
      if (dest !== sourceGroupId || sourceFolder) {
        s.landing = { ...start, targetGroupId: dest, index: 0 };
      }
      if (folder) {
        s.entrance = undefined;
        a.setOpenedFolder(null);
      }
      if (dest === group) s.dwell = undefined;
      if (dest !== group && dwell("group:" + dest, SWITCH_MS) && !release) {
        s.lastShift = undefined;
        s.dwell = undefined;
        a.setActiveGroup(dest);
        show({ item: active, groupId: dest, index: 0 });
      } else if (shown?.mergeId) {
        show({ ...shown, mergeId: undefined, armed: undefined });
      }
      return;
    }

    // When a folder opens, a stationary pointer should still append even
    // if the new overlay happens to place a child under that pointer.
    if (
      folder &&
      s.entrance?.id === folder.id &&
      distance(point, s.entrance.point) < 16
    ) {
      s.landing = {
        ...start,
        targetGroupId: group,
        targetId: folder.id,
        index: s.entrance.index,
      };
      return;
    }
    if (folder && !under?.closest(".folder-overlay-content")) {
      if (!release && !dwell("leave:" + folder.id, s.entrance ? 520 : LEAVE_MS))
        return;
      s.entrance = undefined;
      s.dwell = undefined;
      s.lastShift = undefined;
      a.setOpenedFolder(null);
      if (!release) {
        schedule(s);
        return;
      }
    }

    const inside =
      folder && under?.closest(".folder-overlay-content") ? folder : null;
    if (inside) s.entrance = undefined;
    const surface = inside ? folderGrid.current : desktop.current;
    if (!surface || !canEditGroup(group)) {
      clearCue();
      return;
    }
    const { node, layout } = surface;
    const scroller = inside ? node : node.closest<HTMLElement>(".nav-content");
    if (!scroller) return;
    const bounds = scroller.getBoundingClientRect();
    if (
      !inside &&
      (x < bounds.left ||
        x > bounds.right ||
        y < bounds.top ||
        y > bounds.bottom ||
        under?.closest(".sidebar"))
    ) {
      clearCue();
      return;
    }
    if (!release) {
      const rate = edgeSpeed(y - bounds.top, bounds.height);
      if (
        rate &&
        ((rate < 0 && scroller.scrollTop > 0) ||
          (rate > 0 &&
            scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight))
      ) {
        scroller.scrollTop += rate;
        s.lastShift = undefined;
        schedule(s);
      }
    }
    const origin = node.getBoundingClientRect();
    const px = x - origin.left + node.scrollLeft;
    const py = y - origin.top + node.scrollTop;
    const slot = layout.at(px, py);
    const from = layout.slots.get(active.id)?.index ?? -1;
    const count = layout.slots.size - Number(from !== -1);
    const target = !inside && slot ? grid[slot.index] : null;
    const hit =
      slot &&
      inspectSlot(slot, px, py, from, shown?.mergeId === slot.id ? 6 : 0);
    const mergeable =
      !s.fromDock &&
      hit?.center &&
      target?.kind === "icon" &&
      !target.icon.readOnly &&
      active.kind === "icon" &&
      target.id !== active.id;
    if (slot && mergeable) {
      const destIcon = target.icon;
      const key = "merge:" + destIcon.id;
      const armed = dwell(key, MERGE_DWELL_MS);
      const returning = destIcon.id === sourceFolder?.id;
      if (armed || returning) {
        const end = returning
          ? destIcon.folderItems.findIndex((entry) => entry.id === active.id)
          : destIcon.isFolder
            ? destIcon.folderItems.length
            : 1;
        if (end < 0) return;
        s.landing = {
          ...start,
          targetGroupId: group,
          targetId: destIcon.id,
          index: end,
        };
        if (armed && !active.icon.isFolder && dwell(key, OPEN_MS) && !release) {
          s.entrance = { id: destIcon.id, point, index: end };
          s.lastShift = undefined;
          s.dwell = undefined;
          if (destIcon.isFolder) a.setOpenedFolder(destIcon);
          else setDraftFolder(previewFolderFor(destIcon));
          show({
            item: active,
            index: end,
            groupId: group,
            folderId: destIcon.id,
          });
          return;
        }
      } else {
        s.landing = { ...start, targetGroupId: group, index: slot.index };
      }
      show({
        item: active,
        index: approachIndex(layout, from, slot.index),
        groupId: group,
        mergeId: destIcon.id,
        armed,
      });
      return;
    }
    s.dwell = undefined;
    if (
      !inside &&
      !slot &&
      (py < -layout.metrics.gapY || px < 0 || px > origin.width)
    ) {
      clearCue();
      return;
    }
    let next = count;
    if (slot && hit) {
      next = hit.center ? slot.index : hit.index;
    } else if (py < 0) {
      next = 0;
    } else if (
      px < layout.metrics.left ||
      px > origin.width - layout.metrics.left
    ) {
      // Horizontal whitespace is not a request to move to the last row.
      next = from >= 0 ? from : count;
    }
    next = Math.min(next, count);
    if (
      from !== -1 &&
      next !== from &&
      s.lastShift &&
      distance(s.lastShift, point) < 8
    )
      next = from;
    if (next !== from) s.lastShift = point;
    s.landing = {
      ...start,
      targetGroupId: group,
      targetId: inside?.id,
      index: next,
    };
    show({ item: active, index: next, groupId: group, folderId: inside?.id });
  }

  function cancel() {
    const s = session.current;
    if (!s) return;
    stop(s);
    session.current = null;
    setPreview(null);
    setOverDock(false);
    if (s.fromDock) return;
    const { args: a } = latest.current;
    if (a.activeGroup !== s.sourceGroupId) a.setActiveGroup(s.sourceGroupId);
    if (a.openedFolder?.id !== s.sourceFolder?.id)
      a.setOpenedFolder(s.sourceFolder);
    const scroller = desktop.current?.node.closest<HTMLElement>(".nav-content");
    if (scroller && a.activeGroup !== s.sourceGroupId)
      requestAnimationFrame(() => {
        scroller.scrollTop = s.previousScroll;
      });
  }

  function onDragStart(e: DragStartEvent) {
    const dockSiteId = e.active.data.current?.dockSiteId;
    const fromDock = typeof dockSiteId === "string";
    const id = fromDock ? dockSiteId : String(e.active.id);
    const { args: a, base: original } = latest.current;
    const group = a.activeGroup;
    const folder = fromDock
      ? (a.icons.find((icon) => icon.folderItems?.some((it) => it.id === id)) ??
        null)
      : a.openedFolder;
    const index = (folder?.folderItems ?? original).findIndex(
      (it) => it.id === id,
    );
    let item: NavGridItem | undefined;
    if (folder) {
      const child = folder.folderItems[index];
      if (child) item = fromIcon(childAsIcon(child, folder.groupId));
    } else if (fromDock) {
      const icon = a.icons.find((it) => it.id === id);
      if (icon && isDockSite(icon)) item = fromIcon(icon);
    } else {
      item = original[index];
    }
    if (!item) return;
    const entry = item.kind === "icon" ? item.icon : item.widget;
    const sourceGroupId = entry.groupId;
    const movable =
      a.canEditGroup(sourceGroupId) && !(folder?.readOnly ?? entry.readOnly);
    if (fromDock && (!movable || !a.canEditGroup(group))) return;
    if (
      !movable &&
      (!a.dockEnabled || item.kind !== "icon" || !isDockSite(item.icon))
    )
      return;
    const origin = pointOf(e.activatorEvent);
    spoken.current = {
      name:
        item.kind === "icon"
          ? item.icon.name
          : WIDGET_REGISTRY[item.widget.widget]?.name ||
            (lang === "zh" ? "小组件" : "widget"),
      outcome: "",
    };
    const abort = new AbortController();
    const s: DragSession = {
      sourceGroupId,
      sourceFolder: folder,
      fromDock,
      pinOnly: !movable,
      item,
      point: origin,
      origin,
      abort,
      nativeMove: false,
      previousScroll: document.querySelector(".nav-content")?.scrollTop ?? 0,
    };
    session.current = s;
    setPreview({
      item,
      index: fromDock || !movable ? -1 : index,
      groupId: group,
      folderId: folder?.id,
      fromDock,
      pinOnly: !movable,
    });
    // Native client coordinates remain stable while auto-scrolling. Capture
    // the release itself, even if it precedes the next animation frame.
    const track = (event: Event) => {
      s.nativeMove = true;
      s.point = pointOf(event);
      schedule(s);
    };
    const options = { capture: true, passive: true, signal: abort.signal };
    const touch = "changedTouches" in e.activatorEvent;
    // A touch stays bound to its original element, even after closing its
    // parent folder or switching groups detaches that element from the DOM.
    const target = touch ? (e.activatorEvent.target ?? window) : window;
    target.addEventListener(touch ? "touchmove" : "mousemove", track, options);
    // A complete gesture can fit between two paints. dnd-kit then detaches
    // its sensor before it has an active rect and skips onDragEnd. Only
    // finish a session that the normal end/cancel handlers didn't consume.
    const release = (event: Event) => {
      s.nativeMove = true;
      s.point = pointOf(event);
      if (s.frame != null) cancelAnimationFrame(s.frame);
      const finish = () => {
        if (session.current === s) onDragEnd();
      };
      s.frame = requestAnimationFrame(() => {
        if (session.current !== s) return;
        if (desktop.current || folderGrid.current) finish();
        else s.frame = requestAnimationFrame(finish);
      });
    };
    target.addEventListener(touch ? "touchend" : "mouseup", release, options);
    // Moving the focused tile in the DOM fires a non-bubbling element
    // blur. Only cancel when the browser window itself loses focus.
    window.addEventListener("blur", cancel, { signal: abort.signal });
    document.addEventListener("scroll", () => schedule(s), options);
  }

  function onDragMove(e: DragMoveEvent) {
    const s = session.current;
    if (!s || s.nativeMove) return;
    s.point = { x: s.origin.x + e.delta.x, y: s.origin.y + e.delta.y };
    schedule(s);
  }

  function onDragEnd() {
    const s = session.current;
    if (!s) return;
    suppressDropClick();
    advance(s, true);
    const drop = s.landing;
    const { args: a, base: original } = latest.current;
    const source = s.item.kind === "icon" ? a.icons : a.widgets;
    const origin = source.find(
      (it) =>
        it.id === (s.sourceFolder?.id ?? s.item.id) &&
        it.groupId === s.sourceGroupId,
    );
    const entries = origin && "folderItems" in origin ? origin.folderItems : [];
    const child = s.sourceFolder && entries.find((it) => it.id === s.item.id);
    if (s.pinToDock && origin && (!s.sourceFolder || child)) {
      cancel();
      if (a.onPinDockIcon(s.item.id))
        spoken.current.outcome =
          lang === "zh"
            ? `已将“${spoken.current.name}”固定到快捷栏。`
            : `Pinned ${spoken.current.name} to the Dock.`;
      return;
    }
    if (!drop || !origin || origin.readOnly || (s.sourceFolder && !child)) {
      cancel();
      return;
    }
    stop(s);
    session.current = null;
    setPreview(null);
    setOverDock(false);
    const name = spoken.current.name;
    const target =
      drop.targetId && a.icons.find((it) => it.id === drop.targetId);
    if (draftFolder) {
      a.setOpenedFolder(target && target.id === draftFolder.id ? target : null);
    }
    spoken.current.outcome = target
      ? lang === "zh"
        ? target.isFolder
          ? `已将“${name}”放入“${target.name}”。`
          : `已将“${name}”与“${target.name}”合并为文件夹。`
        : target.isFolder
          ? `Placed ${name} in ${target.name}.`
          : `Grouped ${name} and ${target.name} in a folder.`
      : lang === "zh"
        ? `已将“${name}”放在第 ${drop.index + 1} 位。`
        : `Placed ${name} at position ${drop.index + 1}.`;
    if (drop.targetGroupId !== a.activeGroup)
      a.setActiveGroup(drop.targetGroupId);
    if (child && drop.sourceFolderId && drop.sourceFolderId === drop.targetId) {
      const reordered = project(entries, child, drop.index);
      if (entries.some((it, i) => it.id !== reordered[i].id)) {
        a.onReorderFolderItems(
          drop.sourceFolderId,
          reordered.map((it) => it.id),
        );
      }
    } else if (
      drop.sourceGroupId === drop.targetGroupId &&
      !drop.sourceFolderId &&
      !drop.targetId
    ) {
      const reordered = project(original, s.item, drop.index);
      if (original.some((it, i) => it.id !== reordered[i].id)) {
        a.onReorderGroupItems(
          drop.targetGroupId,
          reordered.map((it) => ({
            id: it.id,
            type: it.kind,
            x: null,
            y: null,
          })),
        );
      }
    } else {
      a.onDropItem(drop);
    }
  }

  return {
    openedFolder,
    activeId: item?.id ?? null,
    activeItem: item,
    gridItems,
    folderItems,
    desktop: registerDesktop,
    folderGrid: registerFolder,
    mergeId: preview?.mergeId,
    armed: preview?.armed,
    isDragging: !!item,
    fromDock: !!preview?.fromDock,
    movingDesktopItem: !!preview && !preview.fromDock && !preview.pinOnly,
    dockEnabled: args.dockEnabled,
    overDock,
    sensors,
    accessibility,
    collisionDetection: pointerWithin,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel: cancel,
  };
}
export type UseNavDndResult = ReturnType<typeof useNavDnd>;
