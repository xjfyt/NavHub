import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api";
import { friendlyUiError } from "../widgets/widgetErrors";
import { serviceApi, type Directory } from "./api";

export function useDirectory() {
  const [directory, update] = useState<Directory | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setBusy] = useState(true);
  const request = useRef<AbortController | null>(null);
  const pending = useRef<number[]>([]);
  const mounted = useRef(false);
  const refresh = useCallback(async () => {
    if (!mounted.current || document.hidden) return;
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    try {
      const result = await serviceApi.list(c.signal);
      if (!c.signal.aborted) {
        update(result);
        setError("");
      }
    } catch (e) {
      if (!c.signal.aborted) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403))
          update(null);
        setError(friendlyUiError(e, "未能刷新服务状态"));
      }
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const tick = () => {
      if (document.hidden) request.current?.abort();
      else void refresh();
    };
    const interval = window.setInterval(tick, 30000);
    const runs = pending.current;
    document.addEventListener("visibilitychange", tick);
    void Promise.resolve().then(() => {
      if (mounted.current && !request.current) tick();
    });
    return () => {
      mounted.current = false;
      request.current?.abort();
      request.current = null;
      window.clearInterval(interval);
      runs.forEach((id) => window.clearTimeout(id));
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);
  const followUp = () => {
    if (!mounted.current) return;
    const runs = pending.current;
    runs.splice(0).forEach((id) => window.clearTimeout(id));
    for (const ms of [2000, 8000]) runs.push(window.setTimeout(refresh, ms));
  };
  return { directory, error, refreshing, refresh, followUp };
}
