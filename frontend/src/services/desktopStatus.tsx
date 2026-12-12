import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { serviceApi, type Service, type Sample } from "./api";
import { canUseServices } from "./access";
import type { Me } from "../types";
type Health = Sample["state"] | "maintenance";
const labels = {
  maintenance: "维护中",
  up: "正常",
  slow: "响应缓慢",
  down: "不可用",
  stale: "数据过期",
  unknown: "未知",
};
const Status = createContext(new Map<string, Health>());
function key(url: string) {
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
      return "";
    return u.origin + u.pathname.replace(/\/$/, "") + u.search + u.hash;
  } catch {
    return "";
  }
}
export function statusMap(items: Service[]) {
  const map = new Map<string, Health>();
  for (const item of items) {
    for (const [url, sample] of [
      [item.publicUrl, item.external],
      [item.localUrl, item.internal],
    ] as const) {
      const id = key(url);
      if (id && (item.maintenance || sample))
        map.set(
          id,
          item.maintenance ? "maintenance" : (sample?.state ?? "unknown"),
        );
    }
  }
  return map;
}
export function DesktopStatus({
  me,
  children,
}: {
  me: Me | null;
  children: ReactNode;
}) {
  const id = canUseServices(me) ? me?.id : undefined;
  const [state, set] = useState<{ id: string; map: Map<string, Health> }>();
  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    let pending = false;
    const update = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const { items } = await serviceApi.list(ctrl.signal);
        if (!ctrl.signal.aborted) set({ id, map: statusMap(items) });
      } catch {
        if (!ctrl.signal.aborted) set(undefined);
      } finally {
        pending = false;
      }
    };
    void update();
    const timer = setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      ctrl.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [id]);
  return (
    <Status value={state && state.id === id ? state.map : empty}>
      {children}
    </Status>
  );
}
const empty = new Map<string, Health>();
export function Indicator({ url }: { url?: string | null }) {
  const map = useContext(Status);
  const health = url && map.size ? map.get(key(url)) : undefined;
  if (!health) return null;
  return (
    <span
      role="img"
      aria-label={"服务" + labels[health]}
      className="tile-status"
      data-state={health}
    />
  );
}
