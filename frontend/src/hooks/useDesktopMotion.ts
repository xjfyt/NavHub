import { useLayoutEffect, useRef } from "react";
import { prefersStill } from "./useGridMotion";

// Only animate the contents of a cell. The wrapper is the hit rectangle for
// sensors and belongs exclusively to useGridMotion during drag and drop.
export function useDesktopMotion(
  group: string,
  groups: readonly { id: string }[],
  icons: readonly { id: string }[],
  dragging: boolean,
) {
  const area = useRef<HTMLDivElement>(null);
  const previous = useRef<{
    group: string;
    ids: Set<string>;
    dragging: boolean;
  } | null>(null);
  const running = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const old = previous.current;
    const changed = old?.group !== group;
    const ids = new Set(icons.map((i) => i.id));
    previous.current = { group, ids, dragging };
    const root = area.current;
    if (!root) return;
    if (changed && root.parentElement) root.parentElement.scrollTop = 0;
    if (dragging || changed) {
      for (const a of running.current) a.cancel();
      running.current = [];
    }
    if (dragging || old?.dragging || !root.animate || prefersStill()) return;
    const direction =
      old &&
      groups.findIndex((g) => g.id === old.group) >
        groups.findIndex((g) => g.id === group)
        ? -1
        : 1;
    const added = !changed && icons.some((i) => !old?.ids.has(i.id));
    if (!changed && !added) return;
    const targets = root.querySelectorAll<HTMLElement>(
      ".floating-bar-slot,.nav-cell > .icon-cell-inner,.nav-cell > .widget-slot,.nav-add-cell",
    );
    running.current = running.current.filter((a) => a.playState === "running");
    targets.forEach((el, i) => {
      if (changed && i >= 48) return;
      if (
        !changed &&
        (!el.dataset.navItemId ||
          !ids.has(el.dataset.navItemId) ||
          old?.ids.has(el.dataset.navItemId))
      )
        return;
      const start = changed
        ? {
            opacity: 0.26,
            translate: "0 " + direction * (old ? 22 : 12) + "px",
            scale: "0.975",
          }
        : { opacity: 0, translate: "0 5px", scale: "0.78" };
      running.current.push(
        el.animate([start, { opacity: 1, translate: "0 0", scale: "1" }], {
          duration: changed ? 300 : 255,
          delay: changed ? Math.min(i * 7, 63) : 0,
          fill: "backwards",
          easing: changed
            ? "cubic-bezier(.18,.84,.22,1)"
            : "cubic-bezier(.2,.84,.32,1.22)",
        }),
      );
    });
  }, [group, groups, icons, dragging]);
  return area;
}
