import { useSyncExternalStore, type MouseEvent } from "react";
import { useDraggable } from "@dnd-kit/core";
import {
  dockSites,
  isDockSite,
  type DockActivity,
} from "../utils/dockActivity";
import type { CtxItem } from "./ContextMenu";
import type { IconView } from "../types";
import { parseBuiltinIconUrl } from "../utils/iconSources";
import { SiteImage } from "./SiteImage";
import { Icon } from "./Icon";
import "./shortcuts.css";

export function collectPins(icons: IconView[], ids?: string[]) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const byId = new Map(icons.map((i) => [i.id, i]));
  return [...new Set(ids)]
    .flatMap((id) => {
      const i = byId.get(id);
      return i && isDockSite(i) ? [i] : [];
    })
    .slice(0, 10);
}

export function ShortcutImage({ item }: { item: IconView }) {
  const builtin = parseBuiltinIconUrl(item.imageUrl);
  if (item.isFolder || builtin)
    return <Icon name={builtin || "folder"} size={24} />;
  return <SiteImage item={item} className="shortcut-image" />;
}

function subscribeWidth(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function dockCapacity() {
  return Math.max(1, Math.floor((window.innerWidth - 112) / 59) - 1);
}

export function Dock({
  showLaunchpad,
  sites,
  pins,
  activity,
  open,
  openCtx,
  pin,
  changePins,
  hideDock,
  receiving = false,
}: {
  showLaunchpad: () => void;
  sites: IconView[];
  pins: IconView[];
  activity: DockActivity;
  open: (i: IconView) => void;
  openCtx: (x: number, y: number, items: CtxItem[]) => void;
  pin: (id: string) => void;
  changePins: (ids: string[]) => void;
  hideDock: () => void;
  receiving?: boolean;
}) {
  const usage = useSyncExternalStore(
    activity.subscribe,
    activity.snapshot,
    activity.snapshot,
  );
  const capacity = useSyncExternalStore(subscribeWidth, dockCapacity, () => 10);
  const links = dockSites(sites, pins, usage);
  const limit =
    links.length > capacity ? Math.max(1, capacity - 1) : links.length;
  function options(e: MouseEvent, site?: IconView) {
    e.preventDefault();
    e.stopPropagation();
    const items: CtxItem[] = [];
    if (!site)
      items.push({
        icon: "grid",
        label: "打开启动器",
        onClick: showLaunchpad,
        shortcut: "Alt L",
      });
    if (site) {
      items.push(
        { icon: "external", label: "打开网站", onClick: () => open(site) },
        { divider: true },
      );
      const ids = pins.map((i) => i.id);
      const index = ids.indexOf(site.id);
      const move = (by: number) => {
        ids.splice(index, 1);
        ids.splice(index + by, 0, site.id);
        changePins(ids);
      };
      if (index > 0)
        items.push({
          icon: "arrow-left",
          label: "左移",
          onClick: () => move(-1),
        });
      if (index >= 0 && index + 1 < pins.length)
        items.push({
          icon: "arrow-right",
          label: "右移",
          onClick: () => move(1),
        });
      if (index < 0)
        items.push({
          icon: "plus",
          label: "固定到快捷栏",
          onClick: () => pin(site.id),
        });
      items.push(
        {
          icon: "close",
          label: "从快捷栏移除",
          onClick: () => (index < 0 ? activity.hide(site.id) : pin(site.id)),
        },
        { divider: true },
      );
    }
    if (usage.hidden.length || usage.visits.length)
      items.push({
        icon: "repeat",
        label: "重置本机常用网站",
        onClick: activity.reset,
      });
    items.push({ icon: "close", label: "隐藏快捷栏", onClick: hideDock });
    openCtx(e.clientX, e.clientY, items);
  }
  return (
    <nav
      className="shortcut-dock"
      aria-label="快捷栏"
      data-dock-drop
      data-receiving={receiving || undefined}
    >
      <button
        type="button"
        className="shortcut-launchpad"
        title="启动器"
        aria-label="启动器"
        aria-haspopup="dialog"
        onClick={showLaunchpad}
        onContextMenu={(e) => options(e)}
      >
        <span className="dock-glyph" aria-hidden="true">
          {[
            "#ec664e",
            "#eeaf2d",
            "#27b88e",
            "#4095fe",
            "#9676ef",
            "#ee688b",
            "#36bfd8",
            "#51b745",
            "#4d67ca",
          ].map((color) => (
            <i key={color} style={{ background: color }} />
          ))}
        </span>
      </button>
      {links.slice(0, limit).map((i, index) => (
        <DockLink
          key={i.id}
          site={i}
          section={index === 0 || index === pins.length}
          pinned={index < pins.length}
          open={open}
          onContextMenu={(e) => options(e, i)}
        />
      ))}
      {links.length > limit && (
        <button
          type="button"
          className="shortcut-more"
          aria-label="更多网站"
          aria-haspopup="menu"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            openCtx(
              rect.left,
              rect.top - 12,
              links.slice(limit).map((i) => ({
                label: i.name,
                icon: "external",
                onClick: () => open(i),
              })),
            );
          }}
          onContextMenu={(e) => options(e)}
        >
          <Icon name="more" size={24} />
        </button>
      )}
    </nav>
  );
}

function DockLink({
  site,
  section,
  pinned,
  open,
  onContextMenu,
}: {
  site: IconView;
  section: boolean;
  pinned: boolean;
  open: (site: IconView) => void;
  onContextMenu: (event: MouseEvent) => void;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id: "dock:" + site.id,
    data: { dockSiteId: site.id },
  });
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      className={section ? "dock-section" : undefined}
      data-pinned={pinned}
      data-dragging={isDragging || undefined}
      type="button"
      aria-label={site.name}
      title={site.name}
      onClick={() => open(site)}
      onContextMenu={onContextMenu}
    >
      <ShortcutImage item={site} />
    </button>
  );
}
