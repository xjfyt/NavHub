import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { WidgetView } from "../types";
import { api } from "../api";
import { PREVIEW_WIDGET_ID } from "../widgets/types";
import { useWorkspace } from "./useWorkspace";
import { createConfigQueue } from "../widgets/configQueue";

export const widgetConfigWrites = createConfigQueue((id, config) =>
  api.updateWidget(id, { config }),
);

interface Options {
  debounceMs?: number;
}

interface Result<T> {
  config: T;
  update: (patch: Partial<T>) => void;
  replace: (next: T) => void;
  saving: boolean;
  savedAt: number | null;
  /** UX-16: 最近一次自动保存是否失败(用于 UI 显示「保存失败」)。 */
  saveError: boolean;
}

export function useWidgetConfig<T extends object>(
  w: WidgetView | undefined,
  defaults: T,
  opts: Options = {},
): Result<T> {
  const debounceMs = opts.debounceMs ?? 600;
  const { isGuest, updateWidgetLocal } = useWorkspace();
  const readOnly = !w || w.readOnly || w.id === PREVIEW_WIDGET_ID;

  const id = w?.id;
  const canSave = !readOnly && !isGuest;
  const source = w?.config;
  const initial = useMemo(
    () => ({
      ...defaults,
      ...((id && canSave ? widgetConfigWrites.draft(id) : undefined) ??
        source ??
        {}),
    }),
    [id, source, canSave, defaults],
  );
  const [local, setLocal] = useState<{ initial: T; value: T }>();
  const config = local?.initial === initial ? local.value : initial;
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState(false);

  const latestRef = useRef<T>(config);
  const errorNotifiedRef = useRef(false);

  useEffect(() => {
    latestRef.current = config;
  }, [config]);

  const saved = useCallback(
    (error: unknown, snapshot?: Record<string, unknown>) => {
      setSaving(false);
      if (!error && snapshot && id) {
        updateWidgetLocal(id, snapshot);
        setSavedAt(Date.now());
        setSaveError(false);
        errorNotifiedRef.current = false;
        return;
      }
      console.error("useWidgetConfig save failed", error);
      setSaveError(true);
      if (!errorNotifiedRef.current) {
        errorNotifiedRef.current = true;
        toast.error("自动保存失败，修改可能未生效", {
          id: "widget-save-" + id,
        });
      }
    },
    [id, updateWidgetLocal],
  );

  const replace = useCallback(
    (next: T) => {
      setLocal({ initial, value: next });
      latestRef.current = next;
      if (!canSave || !id) return;
      setSaving(true);
      const snapshot = next as Record<string, unknown>;
      widgetConfigWrites.schedule(id, snapshot, debounceMs, saved);
    },
    [initial, canSave, id, debounceMs, saved],
  );

  const update = useCallback(
    (patch: Partial<T>) => {
      const draft = id && canSave ? widgetConfigWrites.draft(id) : undefined;
      replace(Object.assign({}, latestRef.current, draft ?? {}, patch));
    },
    [canSave, id, replace],
  );

  useEffect(() => {
    if (!id || !canSave) return;
    const flush = () => {
      void widgetConfigWrites.flush(id);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [id, canSave]);

  return { config, update, replace, saving, savedAt, saveError };
}
