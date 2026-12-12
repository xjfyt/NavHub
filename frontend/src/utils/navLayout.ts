/**
 * Mirror CSS Grid's auto-placement for our span-only, row-dense grid. Each
 * distinct rectangle has its own forward-only cursor: a slot that didn't fit
 * that shape can never become free while building this layout.
 */
export interface CellSpan {
  w: number;
  h: number;
}

interface Entry {
  id: string;
  span?: CellSpan;
}

export interface GridMetrics {
  columns: number;
  width: number;
  height: number;
  gapX: number;
  gapY: number;
  left: number;
}

export interface Slot {
  id: string;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function packGrid(items: readonly Entry[], metrics: GridMetrics) {
  const { columns, width, height, gapX, gapY, left } = metrics;
  const stepX = width + gapX;
  const stepY = height + gapY;
  const slots = new Map<string, Slot>();
  const cells: Slot[] = [];
  const cursors = new Map<number, number>();
  items.forEach(({ id, span }, index) => {
    const w = Math.min(columns, span?.w ?? 1);
    const h = span?.h ?? 1;
    const shape = h * columns + w;
    let i = cursors.get(shape) ?? 0;
    search: for (; ; i++) {
      if ((i % columns) + w > columns) continue;
      for (let r = 0; r < h; r++) {
        for (let c = 0; c < w; c++) {
          if (cells[i + columns * r + c]) continue search;
        }
      }
      break;
    }
    cursors.set(shape, i + 1);
    const slot: Slot = {
      id,
      index,
      x: left + (i % columns) * stepX,
      y: Math.floor(i / columns) * stepY,
      width: stepX * w - gapX,
      height: stepY * h - gapY,
    };
    slots.set(id, slot);
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w; c++) cells[i + columns * r + c] = slot;
    }
  });

  // Split each gap at its midpoint, including the gap along a multi-cell tile.
  const at = (x: number, y: number) => {
    const col = Math.floor((x - left + gapX / 2) / stepX);
    const row = Math.floor((y + gapY / 2) / stepY);
    if (col < 0 || col >= columns || row < 0) return undefined;
    return cells[row * columns + col];
  };
  return { slots, at, metrics, mixed: cursors.size > 1 };
}

export type GridLayout = ReturnType<typeof packGrid>;

/**
 * Keep a prospective merge target still. Initially append an external tile.
 * In a uniform grid we can move the gap right up to the target without
 * changing its position. A dense grid can backfill multiple earlier holes.
 */
export function approachIndex(layout: GridLayout, from: number, to: number) {
  if (from < 0) return layout.slots.size;
  if (layout.mixed) return from;
  return to - Math.sign(to - from);
}

export function project<T extends { id: string }>(
  items: T[],
  dragged: T,
  index: number,
): T[] {
  const next = items.filter((item) => item.id !== dragged.id);
  next.splice(Math.max(0, index), 0, dragged);
  return next;
}

/**
 * Prefer the side the pointer enters. Sliding across the center of a neighbour
 * doesn't move that neighbour away from under a finger before a dwell can arm.
 * A quick release in the center retains the familiar move-to-this-index action.
 */
export function inspectSlot(
  slot: Slot,
  x: number,
  y: number,
  from: number,
  margin = 0,
) {
  const dx = x - slot.x - slot.width / 2;
  const dy = y - slot.y - slot.height / 2;
  const center =
    Math.abs(dx) <= slot.width * 0.29 + margin &&
    Math.abs(dy + Math.min(10, slot.height * 0.08)) <=
      slot.height * 0.3 + margin;
  const after =
    Math.abs(dx / slot.width) >= Math.abs(dy / slot.height) ? dx > 0 : dy > 0;
  const index =
    slot.index + Number(after) - Number(from >= 0 && from < slot.index);
  return { center, index: slot.index === from ? from : index };
}

export function edgeSpeed(y: number, height: number) {
  if (y < 0 || y > height) return 0;
  const edge = Math.min(64, height / 4);
  const distance = Math.min(y, height - y);
  if (edge === 0 || distance >= edge) return 0;
  return Math.sign(y - height / 2) * Math.ceil(16 * (1 - distance / edge) ** 2);
}
