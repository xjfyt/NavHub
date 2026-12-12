import { useLayoutEffect, useRef } from "react";
import { CellSpan, GridLayout, packGrid } from "../utils/navLayout";

export interface MotionGrid {
  node: HTMLElement;
  layout: GridLayout;
}

export function prefersStill() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Read only the container when the order or the available space changes.
// Occupancy is independent from all the animations currently in flight.
function measure(node: HTMLElement, items: { id: string; span?: CellSpan }[]) {
  const css = getComputedStyle(node);
  const columns = css.gridTemplateColumns.split(" ");
  const width = parseFloat(columns[0]);
  const height = parseFloat(css.gridAutoRows);
  const gapX = parseFloat(css.columnGap) || 0;
  const gapY = parseFloat(css.rowGap) || 0;
  if (!(width > 0 && height > 0)) return null;
  const left = (node.clientWidth - (width + gapX) * columns.length + gapX) / 2;
  return packGrid(items, {
    columns: columns.length,
    width,
    height,
    gapX,
    gapY,
    left,
  });
}

const running = new WeakMap<Element, Animation>();

function shiftCells(
  node: HTMLElement,
  before: GridLayout,
  after: GridLayout,
  id: string,
) {
  if (prefersStill() || !node.animate) return;
  const rect = node.getBoundingClientRect();
  const top = -rect.top + node.scrollTop;
  const bottom = top + window.innerHeight;
  const changes: { element: Element; x: number; y: number }[] = [];
  for (const slot of after.slots.values()) {
    const previous = before.slots.get(slot.id);
    if (!previous || id === slot.id) continue;
    let x = previous.x - slot.x;
    let y = previous.y - slot.y;
    if (!x && !y) continue;
    if (
      Math.max(previous.y + previous.height, slot.y + slot.height) < top ||
      Math.min(previous.y, slot.y) > bottom
    )
      continue;
    const element = node.children[slot.index];
    if (!element) continue;
    if (running.get(element)?.playState === "running") {
      const transform = getComputedStyle(element).transform;
      if (transform !== "none") {
        const t = new DOMMatrix(transform);
        x += t.m41;
        y += t.m42;
      }
    }
    changes.push({ element, x, y });
  }
  // Separate reads and writes, preserving position on fast reversals.
  for (const { element, x, y } of changes) {
    running.get(element)?.cancel();
    // A row wrap should enter from the edge instead of flying diagonally
    // across all the other tiles in the row.
    const wrap = y && Math.abs(x) > rect.width / 2;
    const initial = wrap
      ? { transform: `translate3d(${-Math.sign(x) * 32}px,0,0)`, opacity: 0.35 }
      : { transform: `translate3d(${x}px,${y}px,0)` };
    const motion = element.animate(
      [initial, { transform: "none", opacity: 1 }],
      { duration: 185, easing: "cubic-bezier(.2,.78,.22,1)" },
    );
    running.set(element, motion);
  }
}

export function useGridMotion(
  register: (grid: MotionGrid | null) => void,
  items: { id: string; span?: CellSpan }[],
  groupId: string,
  dragId: string | null,
) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const previous = useRef<{
    groupId: string;
    dragId: string | null;
    layout: GridLayout;
  } | null>(null);

  useLayoutEffect(() => {
    const node = nodeRef.current;
    const old = previous.current;
    if (!node || (!dragId && !old?.dragId)) return;
    const refresh = () => {
      const layout = measure(node, items);
      if (!layout) return;
      if (dragId) register({ node, layout });
      previous.current = { groupId, dragId, layout };
      return layout;
    };
    const layout = refresh();
    const id = dragId || old?.dragId;
    if (old && layout && id && old.groupId === groupId) {
      shiftCells(node, old.layout, layout, id);
    }
    if (!dragId) {
      previous.current = null;
      return;
    }
    const observer = new ResizeObserver(refresh);
    observer.observe(node);
    return () => {
      observer.disconnect();
      register(null);
    };
  }, [register, items, groupId, dragId]);
  return nodeRef;
}
