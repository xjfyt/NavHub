import { createContext } from "react";
import type { IconView } from "../types";
import { safeHttpUrl } from "./iconSources";

export const RecordDockVisit = createContext<(id: string) => void>(() => {});

export function isDockSite(icon: Pick<IconView, "isFolder" | "url">) {
  return !icon.isFolder && !!safeHttpUrl(icon.url);
}

type Activity = {
  visits: [string, number][];
  hidden: string[];
};

const MAX_RECORDS = 128;

function decode(value: string | null): Activity {
  const data = JSON.parse(value || "{}");
  const visits = Array.isArray(data?.visits)
    ? data.visits
        .filter(
          (row: unknown) =>
            Array.isArray(row) &&
            typeof row[0] === "string" &&
            Number.isSafeInteger(row[1]) &&
            row[1] > 0,
        )
        .slice(0, MAX_RECORDS)
    : [];
  const hidden = Array.isArray(data?.hidden)
    ? data.hidden
        .filter((id: unknown) => typeof id === "string")
        .slice(0, MAX_RECORDS)
    : [];
  return { visits, hidden };
}

// Keep usage local and scoped to the current user. No URL, title or browsing
// timestamp is stored. A disabled browser storage or demo uses memory only.
export function createDockActivity(
  user?: string,
  storage?: Pick<Storage, "getItem" | "setItem"> | null,
) {
  const key = "navhub_dock_v1:" + (user ? "user:" + user : "guest");
  let saved = storage;
  if (saved === undefined && import.meta.env.MODE !== "demo") {
    try {
      saved = window.localStorage;
    } catch {}
  }
  let data: Activity = { visits: [], hidden: [] };
  function read() {
    if (!saved) return;
    try {
      data = decode(saved.getItem(key));
    } catch {}
  }
  read();
  const subscribers = new Set<() => void>();
  function notify() {
    subscribers.forEach((fn) => fn());
  }
  function publish(next: Activity) {
    data = next;
    try {
      saved?.setItem(key, JSON.stringify(data));
    } catch {
      saved = null;
    }
    notify();
  }
  function onStorage(event: StorageEvent) {
    if (saved && (event.key === key || event.key === null)) {
      read();
      notify();
    }
  }
  return {
    snapshot: () => data,
    subscribe: (fn: () => void) => {
      subscribers.add(fn);
      if (subscribers.size === 1 && typeof window !== "undefined")
        window.addEventListener("storage", onStorage);
      return () => {
        subscribers.delete(fn);
        if (!subscribers.size && typeof window !== "undefined")
          window.removeEventListener("storage", onStorage);
      };
    },
    record: (id: string) => {
      read();
      if (data.hidden.includes(id)) return;
      const count = data.visits.find(([key]) => key === id)?.[1] ?? 0;
      const visits: Activity["visits"] = [
        [id, count + 1],
        ...data.visits.filter(([key]) => key !== id),
      ];
      publish({ ...data, visits: visits.slice(0, MAX_RECORDS) });
    },
    hide: (id: string) => {
      read();
      publish({
        visits: data.visits.filter(([key]) => key !== id),
        hidden: [...new Set([id, ...data.hidden])].slice(0, MAX_RECORDS),
      });
    },
    reset: () => publish({ visits: [], hidden: [] }),
  };
}

export type DockActivity = ReturnType<typeof createDockActivity>;

// Ranking only considers accessible links. Seed a mix of categories, avoiding
// duplicates when different groups reference the same URL.
export function dockSites(
  sites: IconView[],
  pins: IconView[],
  activity: Activity,
) {
  const output = pins.slice();
  const byId = new Map(sites.map((i) => [i.id, i]));
  const hidden = new Set(activity.hidden);
  const urls = new Set(pins.map((i) => i.url));
  function add(i: IconView | undefined) {
    if (i && !hidden.has(i.id) && !urls.has(i.url)) {
      output.push(i);
      urls.add(i.url);
    }
  }
  for (const [id] of [...activity.visits].sort((a, b) => b[1] - a[1])) {
    if (output.length >= 8) break;
    add(byId.get(id));
  }
  const groups = new Set<string>();
  for (const site of sites) {
    if (output.length >= 6) break;
    if (!groups.has(site.groupId)) {
      const size = output.length;
      add(site);
      if (output.length > size) groups.add(site.groupId);
    }
  }
  for (const site of sites) {
    if (output.length >= 6) break;
    add(site);
  }
  return output;
}
