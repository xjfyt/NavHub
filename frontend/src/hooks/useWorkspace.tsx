import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useLayoutEffect,
  useEffect,
  useRef,
} from "react";
import {
  CustomEngine,
  GroupView,
  IconView,
  Me,
  Tweaks,
  WidgetView,
  Workspace,
} from "../types";
import { projectScene, selectedScene } from "../utils/scenes";
import { useSyncedTweaks } from "./useSyncedTweaks";
import { api, ApiError } from "../api";
import {
  applyLayout,
  applyOrder,
  projectDrop,
  type LayoutDrop,
  type LayoutOrder,
  type LayoutResult,
} from "../utils/layoutUpdate";
import { toast } from "sonner";
import { createUndoQueue, DEFAULT_UNDO_DELAY_MS } from "../utils/undoQueue";
import {
  reorderGroups,
  reorderIconsInGroup,
  reorderByIdList,
} from "../utils/reorder";
import {
  WIDGET_REGISTRY,
  WIDGET_SIZE_DIMENSIONS,
  type WidgetSizeId,
} from "../widgets";

type Projection = (ws: Workspace) => Workspace;

// New folders reuse the target tile's ID. Its original link receives its
// own ID in the transaction. Never send a placeholder as a persistent ID.
function stillSaving(...ids: string[]) {
  if (!ids.some((id) => id.startsWith("pending-"))) return false;
  toast.info("文件夹正在保存，请稍后再试", { id: "folder-saving" });
  return true;
}

// UX-11 / QUAL-14: 危险删除延迟落库的时长。期间用户可点「撤销」恢复。
// 复用 undoQueue 导出的单一事实来源,避免 5s 这个有含义的数字重复定义。
const UNDO_DELAY_MS = DEFAULT_UNDO_DELAY_MS;

// PERF-1: 拆成「数据」与「动作」两块。
//  • WorkspaceDataContextProps —— 会随状态变化而变的数据(workspace / me / activeGroup …)。
//  • WorkspaceActionsContextProps —— 一组身份恒稳的回调,创建一次后跨渲染永不换引用。
// 只用动作的消费者订阅 actions context,工作区数据变化时不再被牵连重渲染。
// 对外仍保留 useWorkspace() 返回二者合并的旧形状,调用点零改动。
interface WorkspaceDataContextProps {
  me: Me | null;
  isGuest: boolean;
  workspace: Workspace;
  fullWorkspace: Workspace;
  activeGroup: string;
}

interface WorkspaceActionsContextProps {
  setActiveGroup: (id: string) => void;
  updateTweaks: (t: Partial<Tweaks>) => void;
  syncPreferences: () => Promise<void>;
  reorderGroup: (oldId: string, newId: string) => void;
  reorderIcon: (dragId: string, dropId: string) => void;
  reorderGroupItems: (
    groupId: string,
    items: {
      id: string;
      type: "icon" | "widget";
      x: number | null;
      y: number | null;
    }[],
  ) => void;
  dropItem: (drop: LayoutDrop) => void;
  changeFolderItem: (
    folderId: string,
    id: string,
    patch?: Partial<IconView>,
  ) => Promise<boolean>;
  reorderFolderItems: (folderId: string, order: string[]) => Promise<void>;
  /** 图标/组件 的本地状态更新 + API 调用 */
  updateIcon: (id: string, patch: Partial<IconView>) => Promise<void>;
  deleteIcon: (id: string) => Promise<void>;
  updateWidget: (id: string, patch: Partial<WidgetView>) => Promise<void>;
  updateWidgetLocal: (id: string, config: Record<string, unknown>) => void;
  deleteWidget: (id: string) => Promise<void>;
  addWidget: (
    groupId: string,
    kind: string,
    size?: WidgetSizeId,
  ) => Promise<void>;
  addIcon: (
    body: Partial<IconView> & { groupId: string; name: string },
  ) => Promise<IconView | null>;
  updateGroup: (id: string, patch: Partial<GroupView>) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;
  addGroup: (name: string, icon?: string) => Promise<void>;
  canEditGroup: (groupId: string) => boolean;
  addCustomEngine: (input: {
    name: string;
    url: string;
    color?: string;
    label?: string;
  }) => Promise<void>;
  updateCustomEngine: (
    id: string,
    patch: { name?: string; url?: string },
  ) => Promise<void>;
  deleteCustomEngine: (id: string) => Promise<void>;
  refreshWorkspace: () => void;
  organize: (
    send: () => Promise<LayoutResult>,
    message: string,
  ) => Promise<boolean>;
  importStarter: (name: string) => Promise<void>;
  updateMe: (patch: {
    avatarUrl?: string | null;
    displayName?: string | null;
  }) => Promise<void>;
}

type WorkspaceContextProps = WorkspaceDataContextProps &
  WorkspaceActionsContextProps;

const WorkspaceDataContext = createContext<WorkspaceDataContextProps | null>(
  null,
);
const WorkspaceActionsContext =
  createContext<WorkspaceActionsContextProps | null>(null);

function arrUpdate<T extends { id: string }>(
  arr: T[],
  id: string,
  patch: Partial<T>,
): T[] {
  return arr.map((x) => (x.id === id ? { ...x, ...patch } : x));
}

function arrRemove<T extends { id: string }>(arr: T[], id: string): T[] {
  return arr.filter((x) => x.id !== id);
}

export function WorkspaceProvider({
  children,
  initialMe,
  initialWorkspace,
  onReload,
}: {
  children: React.ReactNode;
  initialMe: Me | null;
  initialWorkspace: Workspace;
  onReload?: () => void;
}) {
  const [me, setMe] = useState<Me | null>(initialMe);
  const [confirmed, setWorkspace] = useState(initialWorkspace);
  const [pending, setPending] = useState<Projection[]>([]);
  const fullWorkspace = useMemo(
    () => pending.reduce((s, fn) => fn(s), confirmed),
    [confirmed, pending],
  );

  const workspace = useMemo(() => projectScene(fullWorkspace), [fullWorkspace]);

  useEffect(() => {
    if (import.meta.env.MODE === "demo" || confirmed === initialWorkspace)
      return;
    // Persist only confirmed changes, scoped to the session that booted this shell.
    const save = () => {
      try {
        const key = "navhub_swr_v1";
        const cached = JSON.parse(localStorage.getItem(key) || "null");
        if (cached && cached.me?.id === initialMe?.id)
          localStorage.setItem(
            key,
            JSON.stringify({ ...cached, workspace: confirmed }),
          );
      } catch {
        /* storage unavailable or full */
      }
    };
    const handle = window.setTimeout(save, 100);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(handle);
      window.removeEventListener("pagehide", save);
    };
  }, [confirmed, initialWorkspace, initialMe]);

  // Reconcile a fresh boot snapshot before children render. A passive effect
  // would briefly expose the previous user's data to the new session.
  const [snapshot, setSnapshot] = useState({ initialWorkspace, initialMe });
  if (
    snapshot.initialWorkspace !== initialWorkspace ||
    snapshot.initialMe !== initialMe
  ) {
    if (snapshot.initialWorkspace !== initialWorkspace)
      setWorkspace(initialWorkspace);
    if (snapshot.initialMe !== initialMe) setMe(initialMe);
    setSnapshot({ initialWorkspace, initialMe });
  }

  // Always land on the first group (the "home" tab) on every fresh mount —
  // same behavior for guest and authenticated users. We don't persist
  // navigation state, so this is the entry point for every visit.
  const [activeGroup, setActiveGroup] = useState(
    workspace.groups[0]?.id || "home",
  );
  const isGuest = me === null;

  // PERF-1: 「最新态」ref。少数 action 回调过去把 workspace.icons / workspace.groups /
  // workspace.preferences 等放进 useCallback 依赖,导致每次工作区状态变化都重建这些回调、
  // 进而让整个 context value 变新引用,把所有消费者(包括只用 action、根本不关心 data 的
  // WidgetEditModal/Push 等)统统重渲染。解法:把会变的态镜像进一个 ref,回调一律从
  // latestRef.current 读取,从而把依赖清空 —— 所有 action 引用从此跨渲染稳定。
  const latestRef = useRef({ workspace, fullWorkspace, isGuest, onReload });
  useLayoutEffect(() => {
    latestRef.current = { workspace, fullWorkspace, isGuest, onReload };
  }, [workspace, fullWorkspace, isGuest, onReload]);

  // UX-11: 危险删除的「撤销」队列。乐观地从 UI 移除后,延迟若干秒再真正落库;
  // 期间用户点「撤销」即可取消并恢复 UI。卸载/离开页面时 flush 所有未决删除,
  // 保证数据绝不会因为「toast 还没到点」而静默丢失。
  const undoQueueRef = useRef(createUndoQueue({ delayMs: UNDO_DELAY_MS }));
  useEffect(() => {
    const queue = undoQueueRef.current;
    return () => {
      queue.flushAll();
    };
  }, []);

  // If the current activeGroup isn't in the workspace (e.g. cold-start
  // skeleton replaced by real data, or the active group got deleted),
  // snap back to the first group.
  if (
    workspace.groups.length &&
    !workspace.groups.some((g) => g.id === activeGroup)
  ) {
    setActiveGroup(workspace.groups[0].id);
  }

  const alive = useRef(true);
  const canEditGroup = useCallback((id: string) => {
    const { isGuest: guest, workspace: ws } = latestRef.current;
    if (guest) return false;
    const g = ws.groups.find((x) => x.id === id);
    return g ? !g.readOnly : false;
  }, []);

  const { updateTweaks, syncPreferences } = useSyncedTweaks(
    initialWorkspace,
    initialMe?.id,
    setWorkspace,
  );
  const appendToScene = useCallback(
    (id: string) => {
      const active = selectedScene(
        latestRef.current.workspace.preferences.tweaks,
      );
      if (active)
        void updateTweaks({
          [active.key]: {
            ...active.scene,
            groupIds: [...active.scene.groupIds, id],
          },
        });
    },
    [updateTweaks],
  );

  const reorderGroup = useCallback(
    (oldId: string, newId: string) => {
      const { isGuest: guest, workspace: ws } = latestRef.current;
      if (guest) return;
      // FE-5: 纯函数式计算下一态,API 调用移出 setWorkspace updater。
      // 之前把 api.reorderGroups 放在 updater 内,React StrictMode 会二次调用
      // updater,导致请求被重复发出且时序难以保证。
      // QUAL-10: 重排计算抽到 utils/reorder.ts(已单测)。无效 id 时返回原引用,据此判 no-op。
      const gs = reorderGroups(ws.groups, oldId, newId);
      if (gs === ws.groups) return;
      const active = selectedScene(ws.preferences.tweaks);
      if (active) {
        void updateTweaks({
          [active.key]: { ...active.scene, groupIds: gs.map((g) => g.id) },
        });
        return;
      }
      setWorkspace((s) => ({ ...s, groups: gs }));
      api
        .reorderGroups(gs.map((g) => g.id))
        .catch((e) => console.error("reorderGroups failed", e));
    },
    [updateTweaks],
  );

  const reorderIcon = useCallback(
    (dragId: string, dropId: string) => {
      const { isGuest: guest, workspace: ws } = latestRef.current;
      if (guest) return;
      // FE-5: 同上,纯函数式计算下一态后再触发 API,避免 updater 内副作用。
      // QUAL-10: 同组内重排计算抽到 utils/reorder.ts(已单测);跨组/无效 id 返回 null -> 不处理。
      const result = reorderIconsInGroup(ws.icons, dragId, dropId);
      if (!result) return;
      const active = selectedScene(ws.preferences.tweaks);
      if (active) {
        const items = result.order.map((id) => ({
          id,
          type: "icon" as const,
          x: null,
          y: null,
        }));
        void updateTweaks({
          [active.key]: {
            ...active.scene,
            layouts: { ...active.scene.layouts, [result.groupId]: items },
          },
        });
        return;
      }
      setWorkspace((s) => ({ ...s, icons: result.icons }));
      api
        .reorderIcons(result.groupId, result.order)
        .catch((e) => console.error("reorderIcons failed", e));
    },
    [updateTweaks],
  );

  // Apply pending projections on top of each confirmed response. A slow response
  // for drag A must never put the icon back underneath a subsequent drag B.
  const saves = useRef(Promise.resolve());
  const epoch = useRef(0);
  const invalidateLayout = useCallback(() => {
    epoch.current += 1;
  }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      invalidateLayout();
    };
  }, [invalidateLayout]);
  const saveLayout = useCallback(
    function enqueueLayout(
      project: Projection,
      send: () => Promise<LayoutResult | void>,
      message?: string,
      returnTo?: string,
    ): Promise<boolean> {
      const version = epoch.current;
      if (latestRef.current.isGuest || !alive.current)
        return Promise.resolve(false);
      setPending((list) => [...list, project]);
      const job = saves.current.then(async () => {
        if (version !== epoch.current) return false;
        try {
          const saved = await send();
          if (version !== epoch.current) return false;
          const removed = new Set(undoQueueRef.current.pendingIds());
          setWorkspace((ws) =>
            saved ? applyLayout(ws, saved, removed) : project(ws),
          );
          setPending((list) => list.filter((fn) => fn !== project));
          if (message) {
            const undoId = saved?.undoId;
            toast.success(message, {
              id: undoId ? "nav-layout" : "nav-layout-result",
              duration: 6000,
              action: undoId
                ? {
                    label: "撤销",
                    onClick: () => {
                      void enqueueLayout(
                        (s) => s,
                        () => api.undoDrop(undoId),
                        "已撤销",
                      ).then((ok) => {
                        if (ok && returnTo && canEditGroup(returnTo))
                          setActiveGroup(returnTo);
                      });
                    },
                  }
                : undefined,
            });
          }
          return true;
        } catch (error) {
          if (version === epoch.current) {
            // Later moves may refer to a folder that never came into existence.
            invalidateLayout();
            setPending([]);
            toast.error(
              error instanceof ApiError && error.status === 409
                ? "布局已变化，请查看最新位置后重试"
                : "布局保存失败，已取消未保存的移动",
              { id: "nav-layout" },
            );
            latestRef.current.onReload?.();
          }
          return false;
        }
      });
      saves.current = job.then(() => undefined);
      return job;
    },
    [canEditGroup, invalidateLayout],
  );

  const organize = useCallback(
    (send: () => Promise<LayoutResult>, message: string) =>
      saveLayout((ws) => ws, send, message),
    [saveLayout],
  );
  const importStarter = useCallback(
    async (name: string) => {
      await saves.current;
      const { id } = await api.importStarter(name);
      try {
        const fresh = await api.workspace();
        if (!alive.current) return;
        // Only append the imported group. A full reset could resurrect pending
        // deletions or roll back unsynced preferences in other groups.
        const group = fresh.groups.find((g) => g.id === id);
        if (!group) throw new Error("group unavailable");
        setWorkspace((prev) =>
          prev.groups.some((g) => g.id === id)
            ? prev
            : {
                ...prev,
                groups: [...prev.groups, group],
                icons: [
                  ...prev.icons,
                  ...fresh.icons.filter((i) => i.groupId === id),
                ],
                widgets: [
                  ...prev.widgets,
                  ...fresh.widgets.filter((w) => w.groupId === id),
                ],
              },
        );
        appendToScene(id);
        setActiveGroup(id);
      } catch {
        toast.error("分类已添加，刷新后可查看");
        latestRef.current.onReload?.();
      }
    },
    [appendToScene],
  );

  const reorderGroupItems = useCallback(
    (groupId: string, items: LayoutOrder) => {
      if (!canEditGroup(groupId)) return;
      const active = selectedScene(
        latestRef.current.workspace.preferences.tweaks,
      );
      if (active) {
        void updateTweaks({
          [active.key]: {
            ...active.scene,
            layouts: { ...active.scene.layouts, [groupId]: items },
          },
        });
        return;
      }
      void saveLayout(
        (ws) => applyOrder(ws, groupId, items),
        () => api.reorderGroupItems(groupId, items),
      );
    },
    [canEditGroup, saveLayout, updateTweaks],
  );

  const dropItem = useCallback(
    (drop: LayoutDrop) => {
      if (
        stillSaving(drop.id) ||
        !canEditGroup(drop.sourceGroupId) ||
        !canEditGroup(drop.targetGroupId)
      )
        return;
      const label =
        drop.kind === "dissolve"
          ? "已解散文件夹，保留全部图标"
          : drop.targetId
            ? "已合并到文件夹"
            : drop.sourceFolderId
              ? "已移出文件夹"
              : "已移动到目标分类";
      void saveLayout(
        (ws) => projectDrop(ws, drop),
        () => api.drop(drop),
        label,
        drop.sourceGroupId,
      );
    },
    [canEditGroup, saveLayout],
  );

  const changeFolderItem = useCallback(
    (folderId: string, itemId: string, patch?: Partial<IconView>) =>
      stillSaving(itemId)
        ? Promise.resolve(false)
        : saveLayout(
            (ws) => ws,
            () => api.changeFolderItem(folderId, itemId, patch),
            patch ? "已更新图标" : "已删除图标",
          ),
    [saveLayout],
  );

  const reorderFolderItems = useCallback(
    async (folderId: string, order: string[]) => {
      if (stillSaving(...order)) return;
      await saveLayout(
        (ws) => ({
          ...ws,
          icons: ws.icons.map((i) => {
            if (i.id !== folderId || !i.isFolder) return i;
            const folderItems = reorderByIdList(i.folderItems, order);
            return folderItems.length === i.folderItems.length
              ? { ...i, folderItems }
              : i;
          }),
        }),
        () => api.reorderFolderItems(folderId, order),
      );
    },
    [saveLayout],
  );

  const updateIcon = useCallback(
    async (id: string, patch: Partial<IconView>) => {
      await saveLayout(
        (s) => ({ ...s, icons: arrUpdate(s.icons, id, patch) }),
        async () => {
          await api.updateIcon(id, patch);
        },
      );
    },
    [saveLayout],
  );

  // UX-11: 删除站点/文件夹属于危险且不可逆操作 —— 采用「乐观移除 + 撤销」。
  // 先从 UI 把图标摘掉并快照它,弹出带「撤销」的 toast,延迟若干秒后才真正落库。
  // 撤销则把快照还原回原位;不撤销则到点提交。期间卸载会 flushAll 兜底提交。
  const deleteIcon = useCallback(async (id: string) => {
    const snapshot = latestRef.current.fullWorkspace.icons.find(
      (i) => i.id === id,
    );
    setWorkspace((s) => ({ ...s, icons: arrRemove(s.icons, id) }));
    if (!snapshot) return; // 不存在,无需处理
    const removed = snapshot;
    const isFolder = !!removed.isFolder;
    const label = isFolder ? "文件夹" : "站点";

    const toastId = toast.success(`已删除${label}「${removed.name}」`, {
      action: {
        label: "撤销",
        onClick: () => undoQueueRef.current.cancel(id),
      },
    });

    undoQueueRef.current.schedule({
      id,
      commit: async () => {
        try {
          await api.deleteIcon(id);
        } catch (e) {
          console.error("deleteIcon failed", e);
          // 落库失败:把图标还原回 UI,避免「界面已删但后端仍在」的不一致。
          setWorkspace((s) =>
            s.icons.some((i) => i.id === id)
              ? s
              : { ...s, icons: [...s.icons, removed] },
          );
          toast.error(`删除${label}失败,已恢复`);
        } finally {
          toast.dismiss(toastId);
        }
      },
      onUndo: () => {
        // 撤销:把快照还原回去。
        setWorkspace((s) =>
          s.icons.some((i) => i.id === id)
            ? s
            : { ...s, icons: [...s.icons, removed] },
        );
        toast.dismiss(toastId);
        toast.success("已撤销删除");
      },
    });
  }, []);

  const updateWidget = useCallback(
    async (id: string, patch: Partial<WidgetView>) => {
      await saveLayout(
        (s) => ({ ...s, widgets: arrUpdate(s.widgets, id, patch) }),
        async () => {
          await api.updateWidget(id, patch);
        },
      );
    },
    [saveLayout],
  );

  const updateWidgetLocal = useCallback(
    (id: string, config: Record<string, unknown>) => {
      setWorkspace((s) => ({
        ...s,
        widgets: arrUpdate(s.widgets, id, { config }),
      }));
    },
    [],
  );

  const deleteWidget = useCallback(
    async (id: string) => {
      await saveLayout(
        (s) => ({ ...s, widgets: arrRemove(s.widgets, id) }),
        () => api.deleteWidget(id),
        "已删除组件",
      );
    },
    [saveLayout],
  );

  const addWidget = useCallback(
    async (groupId: string, kind: string, size?: WidgetSizeId) => {
      try {
        const sizeKey = size ?? WIDGET_REGISTRY[kind]?.defaultSize ?? "medium";
        const dim = WIDGET_SIZE_DIMENSIONS[sizeKey];
        const w = await api.createWidget({
          groupId,
          widget: kind,
          wSpan: dim.wSpan,
          wRow: dim.wRow,
        });
        setWorkspace((s) => ({ ...s, widgets: [...s.widgets, w] }));
      } catch (e) {
        console.error("addWidget failed", e);
        toast.error("添加组件失败");
      }
    },
    [],
  );

  const addIcon = useCallback(
    async (body: Partial<IconView> & { groupId: string; name: string }) => {
      try {
        const ic = await api.createIcon(body);
        setWorkspace((s) => ({ ...s, icons: [...s.icons, ic] }));
        return ic;
      } catch (e) {
        console.error("addIcon failed", e);
        toast.error("添加图标失败");
        return null;
      }
    },
    [],
  );

  const updateGroup = useCallback(
    async (id: string, patch: Partial<GroupView>) => {
      setWorkspace((s) => ({ ...s, groups: arrUpdate(s.groups, id, patch) }));
      try {
        await api.updateGroup(id, { name: patch.name, icon: patch.icon });
      } catch (e) {
        console.error("updateGroup failed", e);
        toast.error("更新分组失败");
      }
    },
    [],
  );

  // UX-11: 删除分类(连同其下所有图标/组件)是高危且不可逆的批量删除。
  // 同样走「乐观移除 + 撤销 + 延迟落库」,并把分组及其全部内容快照下来用于还原。
  const deleteGroup = useCallback(async (id: string) => {
    const ws = latestRef.current.fullWorkspace;
    const groupSnap = ws.groups.find((g) => g.id === id);
    const iconsSnap = ws.icons.filter((i) => i.groupId === id);
    const widgetsSnap = ws.widgets.filter((w) => w.groupId === id);
    setWorkspace((s) => {
      return {
        ...s,
        groups: arrRemove(s.groups, id),
        icons: s.icons.filter((i) => i.groupId !== id),
        widgets: s.widgets.filter((w) => w.groupId !== id),
      };
    });
    if (!groupSnap) return;
    const group = groupSnap;
    const icons = iconsSnap;
    const widgets = widgetsSnap;
    const restore = () => {
      setWorkspace((s) =>
        s.groups.some((g) => g.id === id)
          ? s
          : {
              ...s,
              groups: [...s.groups, group],
              icons: [...s.icons, ...icons],
              widgets: [...s.widgets, ...widgets],
            },
      );
    };
    const countHint =
      icons.length + widgets.length > 0
        ? `(含 ${icons.length + widgets.length} 项内容)`
        : "";

    const queueKey = `group:${id}`;
    const toastId = toast.success(`已删除分类「${group.name}」${countHint}`, {
      action: {
        label: "撤销",
        onClick: () => undoQueueRef.current.cancel(queueKey),
      },
    });

    undoQueueRef.current.schedule({
      id: queueKey,
      commit: async () => {
        try {
          await api.deleteGroup(id);
        } catch (e) {
          console.error("deleteGroup failed", e);
          restore();
          toast.error("删除分类失败,已恢复");
        } finally {
          toast.dismiss(toastId);
        }
      },
      onUndo: () => {
        restore();
        toast.dismiss(toastId);
        toast.success("已撤销删除");
      },
    });
  }, []);

  const addGroup = useCallback(
    async (name: string, icon = "grid") => {
      try {
        const g = await api.createGroup({ name, icon });
        setWorkspace((s) => ({ ...s, groups: [...s.groups, g] }));
        appendToScene(g.id);
        setActiveGroup(g.id);
      } catch (e) {
        console.error("addGroup failed", e);
        toast.error("添加分组失败");
      }
    },
    [appendToScene],
  );

  const addCustomEngine = useCallback(
    async (input: {
      name: string;
      url: string;
      color?: string;
      label?: string;
    }) => {
      // FE-7: 增加错误处理。调用方(TweaksPanel)依赖 reject 来区分成功/失败,
      // 因此这里在弹出 toast 后必须 re-throw,保持其 .then/.catch 分支正确。
      try {
        const arr = await api.addEngine(input);
        setWorkspace((ws) => ({
          ...ws,
          preferences: { ...ws.preferences, customEngines: arr },
        }));
      } catch (e) {
        console.error("addCustomEngine failed", e);
        toast.error("添加搜索引擎失败");
        throw e;
      }
    },
    [],
  );

  const updateCustomEngine = useCallback(
    async (id: string, patch: { name?: string; url?: string }) => {
      // UX-7: 后端无单条引擎编辑接口,但 PATCH /me/preferences 接受整份 custom_engines。
      // 这里在本地数组上就地改名/改 URL,再整体回写,并以返回值更新本地状态。
      const curEngines = latestRef.current.workspace.preferences.customEngines;
      const cur = Array.isArray(curEngines)
        ? (curEngines as CustomEngine[])
        : [];
      const next = cur.map((e) => (e.id === id ? { ...e, ...patch } : e));
      try {
        const prefs = await api.patchPrefs({ customEngines: next });
        setWorkspace((ws) => ({
          ...ws,
          preferences: {
            ...ws.preferences,
            customEngines: prefs.customEngines,
          },
        }));
      } catch (e) {
        console.error("updateCustomEngine failed", e);
        toast.error("更新搜索引擎失败");
        throw e;
      }
    },
    [],
  );

  const deleteCustomEngine = useCallback(async (id: string) => {
    // FE-7: 该方法被 fire-and-forget 调用,无 .catch,失败前会静默丢失。
    // 包裹 try/catch 并弹出 toast,避免删除失败无任何反馈。
    try {
      await api.deleteEngine(id);
      const arr = await api.listEngines();
      setWorkspace((ws) => ({
        ...ws,
        preferences: { ...ws.preferences, customEngines: arr },
      }));
    } catch (e) {
      console.error("deleteCustomEngine failed", e);
      toast.error("删除搜索引擎失败");
    }
  }, []);

  const refreshWorkspace = useCallback(() => {
    latestRef.current.onReload?.();
  }, []);

  const updateMe = useCallback(
    async (patch: {
      avatarUrl?: string | null;
      displayName?: string | null;
    }) => {
      if (latestRef.current.isGuest) return;
      try {
        const updated = await api.patchMe(patch);
        setMe(updated);
      } catch (e) {
        console.error("updateMe failed", e);
        toast.error("更新个人信息失败");
      }
    },
    [],
  );

  // PERF-1: 动作对象——所有回调身份恒稳(都已用 useCallback([]) + latestRef),
  // 故 deps 为空,整个 actions 对象在组件生命周期内只创建一次、永不换引用。
  // setActiveGroup 是 React 的 setState,本身就稳定。
  const actions = useMemo<WorkspaceActionsContextProps>(
    () => ({
      setActiveGroup,
      updateTweaks,
      syncPreferences,
      reorderGroup,
      reorderIcon,
      reorderGroupItems,
      dropItem,
      changeFolderItem,
      reorderFolderItems,
      updateIcon,
      deleteIcon,
      updateWidget,
      updateWidgetLocal,
      deleteWidget,
      addWidget,
      addIcon,
      updateGroup,
      deleteGroup,
      addGroup,
      canEditGroup,
      addCustomEngine,
      updateCustomEngine,
      deleteCustomEngine,
      refreshWorkspace,
      organize,
      importStarter,
      updateMe,
    }),
    // 所有成员都是稳定引用;空依赖即可,actions 永不重建。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // PERF-1: 数据对象——只随真正变化的状态重建,触发数据消费者(Shell/SearchBar/…)重渲染,
  // 但完全不影响 actions context,故只用动作的消费者不会被牵连。
  const data = useMemo<WorkspaceDataContextProps>(
    () => ({ me, isGuest, workspace, fullWorkspace, activeGroup }),
    [me, isGuest, workspace, fullWorkspace, activeGroup],
  );

  return (
    <WorkspaceActionsContext.Provider value={actions}>
      <WorkspaceDataContext.Provider value={data}>
        {children}
      </WorkspaceDataContext.Provider>
    </WorkspaceActionsContext.Provider>
  );
}

/** 只取动作(身份恒稳的回调集合)。数据变化时使用本 hook 的组件不会重渲染。 */
export function useWorkspaceActions() {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx)
    throw new Error(
      "useWorkspaceActions must be used within WorkspaceProvider",
    );
  return ctx;
}

/** 只取数据(workspace / me / activeGroup …)。 */
export function useWorkspaceData() {
  const ctx = useContext(WorkspaceDataContext);
  if (!ctx)
    throw new Error("useWorkspaceData must be used within WorkspaceProvider");
  return ctx;
}

/**
 * 向后兼容:返回 data + actions 合并后的旧形状。现有调用点零改动。
 * 注意——本 hook 同时订阅 data 与 actions 两个 context,故数据变化仍会重渲染;
 * 想避免被数据变化牵连的「纯动作」消费者应改用 useWorkspaceActions()。
 */
export function useWorkspace(): WorkspaceContextProps {
  const data = useWorkspaceData();
  const actions = useWorkspaceActions();
  // 合并对象每次渲染都会新建,但 useWorkspace 的消费者本来就因订阅 data 而随其重渲染,
  // 这里再多一个对象分配无额外渲染代价(返回值不进入任何下游 memo 依赖比较)。
  return useMemo(() => ({ ...data, ...actions }), [data, actions]);
}
