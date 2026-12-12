import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import { api } from "../api";
import type { Tweaks, Workspace } from "../types";
import { patchScene, tweakDelta } from "../utils/scenes";

type Snapshot = {
  current: Tweaks;
  saved: Tweaks;
  owner?: string;
  guest: boolean;
  delta: boolean;
  pending: Promise<void>;
};

function snapshot(ws: Workspace, owner?: string): Snapshot {
  const current = ws.preferences.tweaks;
  return {
    current,
    saved: current,
    owner,
    guest: !owner,
    delta: !!ws.preferences.ownerId,
    pending: Promise.resolve(),
  };
}

export function useSyncedTweaks(
  initial: Workspace,
  owner: string | undefined,
  setWorkspace: Dispatch<SetStateAction<Workspace>>,
) {
  const ref = useRef<Snapshot | null>(null);
  useLayoutEffect(() => {
    const bound = initial.preferences.ownerId;
    // A boot response can race an account change in another browser tab.
    ref.current = !bound || bound === owner ? snapshot(initial, owner) : null;
    return () => {
      ref.current = null;
    };
  }, [initial, owner]);
  const apply = useCallback(
    (next: Tweaks) => {
      setWorkspace((ws) => ({
        ...ws,
        preferences: { ...ws.preferences, tweaks: next },
      }));
    },
    [setWorkspace],
  );

  const save = useCallback(
    (s: Snapshot) => {
      s.pending = s.pending.then(async () => {
        const next = s.current;
        if (ref.current !== s || s.saved === next) return;
        try {
          const payload = s.delta
            ? { ownerId: s.owner, ...tweakDelta(s.saved, next) }
            : { tweaks: next };
          const fresh = await api.patchPrefs(payload);
          if (ref.current !== s) return;
          if (s.delta && fresh.ownerId !== s.owner)
            throw new Error("session changed");
          // Newer local changes are relative to the payload we just committed.
          // They must not include or overwrite unrelated fields from another tab.
          s.saved = next;
          if (
            s.delta &&
            s.current === next &&
            JSON.stringify(fresh.tweaks) !== JSON.stringify(next)
          ) {
            s.saved = s.current = fresh.tweaks;
            apply(s.current);
          }
        } catch {
          if (ref.current === s)
            toast.error("偏好未保存，联网后可在桌面场景中重试", {
              id: "sync-preferences",
            });
        }
      });
      return s.pending;
    },
    [apply],
  );

  const updateTweaks = useCallback(
    async (patch: Tweaks) => {
      const s = ref.current;
      if (!s) return;
      const next = patchScene(s.current, patch);
      s.current = next;
      apply(next);
      if (s.guest) {
        if (import.meta.env.MODE !== "demo") {
          try {
            localStorage.setItem("navhub_guest_tweaks", JSON.stringify(next));
          } catch {
            /* optional guest cache */
          }
        }
        return;
      }
      await save(s);
    },
    [apply, save],
  );

  const syncPreferences = useCallback(
    async (manual = true) => {
      const s = ref.current;
      if (!s || !s.delta || s.guest) return;
      if (manual && s.current !== s.saved) await save(s);
      const before = s.current;
      if (ref.current !== s || s.saved !== before) return;
      try {
        const fresh = await api.prefs();
        if (ref.current !== s || s.current !== before) return;
        if (fresh.ownerId !== s.owner) throw new Error("session changed");
        if (JSON.stringify(fresh.tweaks) !== JSON.stringify(before)) {
          s.saved = s.current = fresh.tweaks;
          apply(s.current);
        }
        if (manual) toast.success("桌面偏好已同步");
      } catch {
        if (manual && ref.current === s)
          toast.error("同步失败，请检查网络和登录状态");
      }
    },
    [apply, save],
  );

  useEffect(() => {
    if (
      !owner ||
      !initial.preferences.ownerId ||
      import.meta.env.MODE === "demo"
    )
      return;
    const poll = () => {
      if (!document.hidden) void syncPreferences(false);
    };
    const timer = window.setInterval(poll, 60000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [owner, initial, syncPreferences]);
  return { updateTweaks, syncPreferences };
}
