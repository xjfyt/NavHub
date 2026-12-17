import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type MouseEvent,
} from "react";
import type { GroupView, IconView, Tweaks } from "../types";
import {
  launchGrid,
  launchItems,
  type LaunchItem,
  launchSlot,
  launchTarget,
  searchLaunchItems,
} from "../utils/launchpad";
import { toast } from "sonner";
import { ContextMenu, type CtxItem } from "./ContextMenu";
import {
  layout,
  flatten,
  folderPrefs,
  groupTiles,
  launchFolder,
  ungroup,
  type Tile,
} from "../utils/launchFolders";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import { ShortcutImage } from "./ShortcutDock";
import "./launchpad.css";

interface Props {
  icons: IconView[];
  groups: GroupView[];
  tweaks: Tweaks;
  updateTweaks: (patch: Partial<Tweaks>) => void;
  onOpen: (icon: IconView) => void;
  onClose: () => void;
  pinned: string[];
  onPin: (id: string) => void;
  onLocate: (group: string) => void;
}

type Gesture = {
  id: number;
  from: number;
  to: number;
  page: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  cell: HTMLElement | null;
  bounds: DOMRect;
  moved: boolean;
  edge: number;
  timer?: number;
  mergeTimer?: number;
  candidate?: number;
  merging?: boolean;
  radius: number;
  centerOffset: number;
};

function uniqueFolderId() {
  return "pad:" + crypto.getRandomValues(new Uint32Array(4)).join("-");
}
function viewportGrid() {
  return launchGrid(window.innerWidth, window.innerHeight);
}

export default function Launchpad({
  icons,
  groups,
  tweaks,
  updateTweaks,
  onOpen,
  pinned,
  onPin,
  onLocate,
  onClose,
}: Props) {
  const all = useMemo(
    () => launchItems(groups, icons, tweaks.launchpadOrder),
    [groups, icons, tweaks.launchpadOrder],
  );
  const [query, setQuery] = useState("");
  const tiles = useMemo(() => layout(all, icons, tweaks), [all, icons, tweaks]);
  const [folderId, setFolderId] = useState("");
  const folder = tiles.find((t) => t.icon.id === folderId && t.children);
  const [editing, setEditing] = useState(false);
  const [ctx, setCtx] = useState<{
    x: number;
    y: number;
    items: CtxItem[];
  } | null>(null);
  const parentPage = useRef(0);
  const items: Tile[] = useMemo(() => {
    if (folder?.children) return folder.children;
    if (!query.trim()) return tiles;
    return searchLaunchItems(
      tiles.flatMap(
        (t) =>
          t.children?.map((c) => ({
            ...c,
            search: c.search + " " + t.icon.name.toLowerCase(),
          })) ?? [t],
      ),
      query,
    );
  }, [tiles, folder, query]);
  const [fullGrid, setGrid] = useState(viewportGrid);
  const columns = Math.min(fullGrid.columns, 5, Math.max(1, items.length));
  const rows = Math.min(
    fullGrid.rows,
    3,
    Math.max(1, Math.ceil(items.length / columns)),
  );
  const grid = folder ? { columns, rows, size: columns * rows } : fullGrid;
  const [requestedPage, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / grid.size));
  const page = Math.min(requestedPage, pages - 1);
  const [menu, setMenu] = useState(false);
  const [closing, setClosing] = useState(false);
  const [touchLayout] = useState(
    () => window.matchMedia("(pointer: coarse)").matches,
  );
  const exit = useRef<Animation | null>(null);
  const completeClose = useEffectEvent(onClose);
  useEffect(() => {
    const animation = exit.current;
    if (!closing || !animation) return;
    const finish = () => completeClose();
    if (animation.playState === "finished") finish();
    else animation.onfinish = finish;
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [closing]);

  function dismiss() {
    if (exit.current) return;
    const pad = surface.current?.parentElement;
    if (
      !pad?.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      onClose();
      return;
    }
    exit.current = pad.animate(
      { opacity: [getComputedStyle(pad).opacity, "0"] },
      { duration: 180, easing: "ease-in-out", fill: "forwards" },
    );
    setClosing(true);
  }
  const [drag, setDrag] = useState<{
    from: number;
    to: number;
    merging?: boolean;
  } | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const backdrop = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const ignoreClick = useRef(false);

  const cancel = () => {
    const g = gesture.current;
    if (!g) return;
    ignoreClick.current = true;
    window.clearTimeout(g.mergeTimer);
    window.clearTimeout(g.timer);
    gesture.current = null;
    setDrag(null);
  };

  function focusLauncher() {
    (touchLayout ? backdrop.current : search.current)?.focus({
      preventScroll: true,
    });
  }

  function turn(next: number) {
    if (next < 0 || next >= pages || next === page) return;
    setMenu(false);
    setPage(next);
    focusLauncher();
  }

  const onResize = useEffectEvent(() => {
    cancel();
    setGrid(viewportGrid());
  });
  const onBlur = useEffectEvent(cancel);
  // A wheel gesture may include a long tail of momentum events on a trackpad.
  const onTurn = useEffectEvent((direction: number) => {
    if (gesture.current || ctx || menu || editing) return;
    turn(page + direction);
  });

  useEffect(() => {
    let last = 0;
    let sum = 0;
    let turned = false;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      const delta =
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      if (e.timeStamp - last > 140 || delta * sum < 0) {
        sum = 0;
        turned = false;
      }
      last = e.timeStamp;
      sum += delta * (e.deltaMode === 0 ? 1 : 40);
      if (!turned && Math.abs(sum) >= 34) {
        turned = true;
        onTurn(Math.sign(sum));
      }
    }
    const pad = surface.current?.parentElement;
    const ref = gesture;
    pad?.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    return () => {
      pad?.removeEventListener("wheel", wheel);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(ref.current?.timer);
      window.clearTimeout(ref.current?.mergeTimer);
    };
  }, []);

  function save(from: number, to: number) {
    if (from === to || query.trim()) return;
    const sorted = items.slice();
    sorted.splice(to, 0, ...sorted.splice(from, 1));
    const next = folder
      ? tiles.map((t) => (t === folder ? { ...t, children: sorted } : t))
      : sorted;
    updateTweaks({ launchpadOrder: flatten(next).map((t) => t.icon.id) });
  }

  function enter(tile: Tile, rename = false) {
    if (closing) return;
    if (!tile.children) {
      open(tile.icon);
      return;
    }
    if (!folder) parentPage.current = page;
    setFolderId(tile.icon.id);
    setPage(0);
    setEditing(rename);
    if (!rename)
      requestAnimationFrame(() =>
        surface.current
          ?.querySelector<HTMLButtonElement>("button:enabled")
          ?.focus({ preventScroll: true }),
      );
  }
  function leave() {
    setFolderId("");
    setEditing(false);
    setPage(parentPage.current);
    requestAnimationFrame(focusLauncher);
  }
  function back() {
    if (gesture.current) cancel();
    else if (ctx) setCtx(null);
    else if (menu) setMenu(false);
    else if (editing) setEditing(false);
    else if (folder) leave();
    else dismiss();
  }
  function rename(value: string) {
    setEditing(false);
    const name = value.trim();
    if (!folder || !name || name === folder.icon.name) return;
    updateTweaks(
      folderPrefs(
        tiles.map((t) =>
          t === folder ? { ...t, icon: { ...t.icon, name } } : t,
        ),
        tweaks,
        [folder],
      ),
    );
    setFolderId(folder.icon.id.replace(/^desktop:/, "pad:desktop:"));
  }
  function removeChild(child: LaunchItem) {
    if (!folder) return;
    updateTweaks(folderPrefs(ungroup(tiles, folder, child), tweaks, [folder]));
    leave();
  }
  function showMenu(e: MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    e.stopPropagation();
    if (target.closest("input")) {
      setCtx(null);
      return;
    }
    e.preventDefault();
    if (closing || editing) return;
    cancel();
    setMenu(false);
    const index = target.closest<HTMLElement>("[data-index]")?.dataset.index;
    setCtx({
      x: e.clientX,
      y: e.clientY,
      items: menuItems(index === undefined ? undefined : items[Number(index)]),
    });
  }
  function menuItems(item?: Tile): CtxItem[] {
    if (!item) {
      if (folder)
        return [
          { label: "重命名", icon: "edit", onClick: () => setEditing(true) },
          { label: "返回启动器", icon: "arrow-left", onClick: leave },
        ];
      return [
        {
          label:
            (tweaks.dockEnabled === false ? "显示" : "隐藏") + "底部快捷栏",
          icon: "grid",
          onClick: () =>
            updateTweaks({ dockEnabled: tweaks.dockEnabled === false }),
        },
        { label: "返回桌面", icon: "home", onClick: dismiss },
      ];
    }
    if (item.children)
      return [
        { label: "打开文件夹", icon: "folder", onClick: () => enter(item) },
        { label: "重命名", icon: "edit", onClick: () => enter(item, true) },
        { divider: true },
        {
          label: "解散文件夹",
          icon: "grid",
          onClick: () =>
            updateTweaks(folderPrefs(ungroup(tiles, item), tweaks, [item])),
        },
      ];
    const { icon } = item;
    const options: CtxItem[] = [
      { label: "打开网站", icon: "external", onClick: () => open(icon) },
      {
        label: "复制链接",
        icon: "link",
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(icon.url!);
            toast.success("已复制链接");
          } catch {
            toast.error("无法写入剪贴板");
          }
        },
      },
      {
        label: pinned.includes(icon.id) ? "从快捷栏移除" : "固定到快捷栏",
        icon: pinned.includes(icon.id) ? "close" : "plus",
        onClick: () => onPin(icon.id),
      },
      {
        label: "前往所属分类",
        icon: "home",
        onClick: () => {
          onLocate(icon.groupId);
          dismiss();
        },
      },
    ];
    if (folder)
      options.push(
        { divider: true },
        {
          label: "移出文件夹",
          icon: "arrow-left",
          onClick: () => removeChild(item),
        },
      );
    else if (!query.trim())
      options.push(
        { divider: true },
        {
          label: "新建文件夹",
          icon: "folder",
          onClick: () => {
            const newFolder = launchFolder(uniqueFolderId(), "新文件夹", [
              item,
            ]);
            updateTweaks(
              folderPrefs(
                tiles.map((t) => (t === item ? newFolder : t)),
                tweaks,
                [],
              ),
            );
            enter(newFolder, true);
          },
        },
      );
    return options;
  }
  function start(e: PointerEvent<HTMLButtonElement>, index = -1) {
    if (!e.isPrimary || e.button !== 0 || !surface.current || gesture.current)
      return;
    ignoreClick.current = true;
    if (closing || menu || ctx || editing || e.ctrlKey) return;
    const iconRect = e.currentTarget
      .querySelector(".lp-icon")
      ?.getBoundingClientRect();
    const cellRect = e.currentTarget.parentElement!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = {
      id: e.pointerId,
      from: index,
      to: index,
      page,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      bounds: surface.current.getBoundingClientRect(),
      moved: false,
      cell: index < 0 ? null : e.currentTarget.parentElement,
      edge: 0,
      radius: (iconRect?.width ?? 0) * 0.36,
      centerOffset: iconRect
        ? iconRect.y + iconRect.height / 2 - cellRect.y - cellRect.height / 2
        : 0,
    };
  }

  function preview(g: Gesture) {
    const next = launchTarget(g.x, g.y, g.bounds, grid, g.page, items.length);
    const { left, top, width, height } = g.bounds;
    const x = left + (((next % grid.columns) + 0.5) * width) / grid.columns;
    const y =
      top +
      ((Math.floor((next % grid.size) / grid.columns) + 0.5) * height) /
        grid.rows +
      g.centerOffset;
    const candidate =
      !folder && next !== g.from && Math.hypot(g.x - x, g.y - y) < g.radius
        ? next
        : undefined;
    if (g.candidate !== candidate) {
      window.clearTimeout(g.mergeTimer);
      g.candidate = candidate;
      if (g.merging) setDrag({ from: g.from, to: next });
      g.merging = false;
      if (candidate !== undefined)
        g.mergeTimer = window.setTimeout(() => {
          if (gesture.current !== g) return;
          g.merging = true;
          setDrag({ from: g.from, to: candidate, merging: true });
        }, 440);
    }
    if (next !== g.to) {
      g.to = next;
      setDrag({ from: g.from, to: g.to });
    }
  }

  function move(e: PointerEvent) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    g.x = e.clientX;
    g.y = e.clientY;
    const dx = g.x - g.startX,
      dy = g.y - g.startY;
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    if (g.cell && query.trim()) {
      g.moved = true;
      return;
    }
    if (!g.moved && g.cell) setDrag({ from: g.from, to: g.to });
    g.moved = true;
    ignoreClick.current = true;
    if (!g.cell) return;
    // Pointer travel is compositor-only. React changes neighbours only on slot crossings.
    g.cell.style.setProperty("--dx", dx + "px");
    g.cell.style.setProperty("--dy", dy + "px");
    preview(g);
    const edge = g.x < 40 ? -1 : g.x > window.innerWidth - 40 ? 1 : 0;
    if (edge === g.edge) return;
    g.edge = edge;
    window.clearTimeout(g.timer);
    if (edge) {
      const advance = () => {
        const next = g.page + edge;
        if (gesture.current !== g || next < 0 || next >= pages) return;
        g.page = next;
        setPage(next);
        preview(g);
        g.timer = window.setTimeout(advance, 720);
      };
      g.timer = window.setTimeout(advance, 440);
    }
  }

  function end(e: PointerEvent) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    cancel();
    if (!g.moved) {
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      ignoreClick.current = g.cell
        ? !hit || !g.cell.contains(hit)
        : !hit?.closest(".lp-back");
      return;
    }
    if (g.cell) {
      if (query.trim()) return;
      const { left, right, top, bottom } = g.bounds;
      if (
        folder &&
        (e.clientX < left - 16 ||
          e.clientX > right + 16 ||
          e.clientY < top - 16 ||
          e.clientY > bottom + 16)
      )
        removeChild(items[g.from]);
      else if (g.merging && g.candidate === g.to) {
        const next = groupTiles(tiles, g.from, g.to, uniqueFolderId());
        updateTweaks(folderPrefs(next, tweaks, [tiles[g.from], tiles[g.to]]));
      } else save(g.from, g.to);
    } else {
      const dx = e.clientX - g.startX;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - g.startY))
        turn(page - Math.sign(dx));
    }
  }

  function open(icon: IconView) {
    if (closing) return;
    dismiss();
    onOpen(icon);
  }

  function key(e: KeyboardEvent<HTMLElement>) {
    if (
      e.nativeEvent.isComposing ||
      gesture.current ||
      closing ||
      ctx ||
      editing ||
      menu
    )
      return;
    const target = e.target as HTMLElement;
    const inSearch = target === search.current;
    const index = Number(target.dataset.index ?? -1);
    const offset = page * grid.size;
    if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      turn(page + (e.key === "PageDown" ? 1 : -1));
      return;
    }
    if (inSearch && e.key === "Enter" && items[offset]) {
      e.preventDefault();
      enter(items[offset]);
      return;
    }
    if (
      !inSearch &&
      !e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      e.key.length === 1 &&
      e.key !== " "
    ) {
      search.current?.focus();
      return;
    }
    const delta: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: grid.columns,
      ArrowUp: -grid.columns,
    };
    if (!(e.key in delta) || !items.length || (index < 0 && !inSearch)) return;
    if (inSearch && query && (e.key === "ArrowLeft" || e.key === "ArrowRight"))
      return;
    e.preventDefault();
    if (inSearch && e.key === "ArrowLeft" && page > 0) {
      turn(page - 1);
      return;
    }
    if (inSearch && e.key === "ArrowRight" && page + 1 < pages) {
      turn(page + 1);
      return;
    }
    const next = inSearch ? offset : index + delta[e.key];
    if (next < 0) {
      search.current?.focus();
      return;
    }
    if (next >= items.length) return;
    if (e.altKey && index >= 0 && !query.trim()) save(index, next);
    setPage(Math.floor(next / grid.size));
    requestAnimationFrame(() =>
      surface.current
        ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
        ?.focus({ preventScroll: true }),
    );
  }

  return (
    <Modal
      title="启动器"
      className={closing ? "launchpad lp-exit" : "launchpad"}
      renderOverlay={false}
      contentStyle={
        folder ? ({ "--folder-rows": rows } as CSSProperties) : undefined
      }
      onClose={back}
      contentProps={{
        onKeyDown: key,
        onContextMenu: showMenu,
        onClickCapture: (e: MouseEvent) => {
          const target = e.target as Element;
          if (
            (ctx && !target.closest(".ctx-menu")) ||
            (menu && !target.closest(".lp-search")) ||
            (editing && !target.closest(".lp-title"))
          ) {
            e.preventDefault();
            e.stopPropagation();
            back();
          }
        },
        onPointerMove: move,
        onPointerUp: end,
        onPointerCancel: cancel,
        onLostPointerCapture: cancel,
      }}
    >
      {ctx && (
        <ContextMenu
          x={ctx.x}
          y={ctx.y}
          items={ctx.items}
          onClose={() => setCtx(null)}
        />
      )}
      {folder ? (
        <div className="lp-title">
          <button type="button" aria-label="返回启动器" onClick={leave}>
            <Icon name="arrow-left" />
          </button>
          {editing ? (
            <input
              aria-label="文件夹名称"
              maxLength={40}
              defaultValue={folder.icon.name}
              ref={(el) => {
                el?.focus();
                el?.select();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  rename(e.currentTarget.value);
              }}
            />
          ) : (
            <button
              type="button"
              title="重命名"
              onClick={() => setEditing(true)}
            >
              {folder.icon.name}
              <Icon name="edit" size={15} />
            </button>
          )}
        </div>
      ) : (
        <div className="lp-search">
          <Icon name="search" size={19} />
          <input
            ref={search}
            data-initial-focus={!touchLayout || undefined}
            value={query}
            placeholder="搜索应用"
            aria-label="搜索应用"
            autoComplete="off"
            spellCheck={false}
            onFocus={() => setMenu(false)}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          {query ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setQuery("");
                setPage(0);
                search.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="启动器选项"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
            >
              <Icon name="more" size={19} />
            </button>
          )}
          {menu && (
            <div className="lp-options">
              <button
                type="button"
                onClick={() => {
                  updateTweaks({ dockEnabled: tweaks.dockEnabled === false });
                  setMenu(false);
                }}
              >
                {tweaks.dockEnabled !== false ? "隐藏" : "显示"}底部快捷栏
              </button>
              <button
                type="button"
                disabled={!tweaks.launchpadOrder?.length}
                onClick={() => {
                  updateTweaks({ launchpadOrder: [] });
                  setPage(0);
                  setMenu(false);
                }}
              >
                恢复分类顺序
              </button>
              {!!(
                tweaks.launchpadFolders?.length ||
                tweaks.launchpadDetached?.length
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    const { launchpadFolders, launchpadDetached } = tweaks;
                    updateTweaks({
                      launchpadFolders: [],
                      launchpadDetached: [],
                    });
                    setPage(0);
                    setMenu(false);
                    toast.success("已恢复桌面文件夹", {
                      action: {
                        label: "撤销",
                        onClick: () =>
                          updateTweaks({ launchpadFolders, launchpadDetached }),
                      },
                    });
                  }}
                >
                  恢复桌面文件夹
                </button>
              )}
              <button type="button" onClick={dismiss}>
                返回桌面
              </button>
            </div>
          )}
        </div>
      )}
      <button
        ref={backdrop}
        type="button"
        className="lp-back"
        data-initial-focus={touchLayout || undefined}
        aria-label={folder ? "关闭文件夹" : "关闭启动器"}
        onPointerDown={(e) => start(e)}
        onClick={(e) => {
          if (!e.detail || !ignoreClick.current) back();
        }}
      />
      <div
        ref={surface}
        key={folder?.icon.id ?? "desktop"}
        className={folder ? "lp-grid lp-folder-grid" : "lp-grid"}
        style={{ "--cols": grid.columns, "--rows": grid.rows } as CSSProperties}
      >
        {!items.length && (
          <p role="status">
            {all.length ? "没有匹配的应用" : "暂无可用的网站"}
          </p>
        )}
        {items.map(({ icon, path, children }, index) => {
          const active = drag?.from === index;
          const slot =
            drag && !drag.merging
              ? launchSlot(index, drag.from, drag.to)
              : index;
          const distance = Math.floor(slot / grid.size) - page;
          if (!active && Math.abs(distance) > 1) return null;
          const pos = active ? index : slot;
          return (
            <div
              key={icon.id}
              aria-hidden={!active && distance !== 0}
              className={
                "lp-cell" +
                (active
                  ? " lp-held"
                  : drag?.merging && drag.to === index
                    ? " lp-merge"
                    : "")
              }
              style={
                {
                  "--col": pos % grid.columns,
                  "--row": Math.floor((pos % grid.size) / grid.columns),
                  "--page": active ? 0 : distance,
                } as CSSProperties
              }
            >
              <button
                type="button"
                title={path + " · " + icon.name}
                aria-label={icon.name}
                data-index={index}
                disabled={!active && distance !== 0}
                onPointerDown={(e) => start(e, index)}
                onClick={(e) => {
                  if (!e.detail || !ignoreClick.current) enter(items[index]);
                }}
              >
                {children ? (
                  <span className="lp-icon lp-folder-icon" aria-hidden="true">
                    {children.slice(0, 9).map((c) => (
                      <span key={c.icon.id}>
                        <ShortcutImage item={c.icon} />
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="lp-icon">
                    <ShortcutImage item={icon} />
                  </span>
                )}
                <span className="lp-name">{icon.name}</span>
              </button>
            </div>
          );
        })}
      </div>
      <nav aria-label="启动器分页" className="lp-pages">
        {pages > 1 &&
          Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`第 ${i + 1} 页`}
              aria-current={i === page ? "page" : undefined}
              onClick={() => turn(i)}
            />
          ))}
      </nav>
    </Modal>
  );
}
