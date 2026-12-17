import { canUseServices } from "../services/access";
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useMemo,
  useEffectEvent,
} from "react";
import {
  BUILTIN_MOTION_PRESETS,
  buildWallpaperTweaks,
} from "../constants/wallpapers";
import { useWorkspace } from "../hooks/useWorkspace";
import { previewUrl } from "../utils/wallpaperLoad";
import { useWallpaperShuffle } from "../hooks/useWallpaperShuffle";
import { usePinnedWallpaper } from "../hooks/usePinnedWallpaper";
import { useColorMode } from "../hooks/useColorMode";
import { DndContext } from "@dnd-kit/core";
import { Background } from "./Background";
import { ScenePicker } from "./ScenePicker";
import { Sidebar } from "./Sidebar";
import { NavView } from "./NavView";
import { childAsIcon } from "../utils/layoutUpdate";
import { useNavDnd } from "../hooks/useNavDnd";
import { UserMenu } from "./UserMenu";
import { ContextMenu, CtxItem, CtxMenuState } from "./ContextMenu";
import { GroupView, IconView, WidgetView } from "../types";
import { WIDGET_REGISTRY } from "../widgets";
import { WidgetSetupProvider } from "../widgets/widgetSetup";
import { isNavHubClient, opensInPlace } from "../utils/nativeClient";
import { safeHttpUrl } from "../utils/iconSources";
import { isTemporaryWallpaperUrl } from "../utils/wallpaperUrl";
import { confirmDialog } from "./Dialogs";
import {
  otherSurfaces,
  type WorkspaceSurface,
} from "../utils/exclusiveSurface";

import { toast } from "sonner";
import {
  buildBlankCtx,
  buildGroupCtx,
  buildSideCtx,
  buildTileCtx,
  type ShellMenuCtx,
} from "./Shell.menus";

import { createDockActivity, RecordDockVisit } from "../utils/dockActivity";
import { launchItems } from "../utils/launchpad";
import { Dock, collectPins } from "./ShortcutDock";

// Heavy / rarely-used surfaces are split out so they don't block first paint.
// Each one is only fetched when the user actually opens it.

import type { Destination } from "../services/Commands";
const Commands = lazy(() => import("../services/Commands"));
const DemoServices =
  import.meta.env.MODE === "demo"
    ? lazy(() => import("../demo/Services"))
    : null;
const ServiceCenter = lazy(() => import("../services/ServiceCenter"));
const Launchpad = lazy(() => import("./Launchpad"));
const DesktopTools = lazy(() => import("./DesktopTools"));

const TweaksPanel = lazy(() =>
  import("./TweaksPanel").then((m) => ({ default: m.TweaksPanel })),
);
const ProfileModal = lazy(() =>
  import("./ProfileModal").then((m) => ({ default: m.ProfileModal })),
);
const AdminShell = lazy(() =>
  import("./admin").then((m) => ({ default: m.AdminShell })),
);
const AddCategoryModal = lazy(() =>
  import("./AddCategoryModal").then((m) => ({ default: m.AddCategoryModal })),
);
const AddIconModal = lazy(() =>
  import("./AddIconModal").then((m) => ({ default: m.AddIconModal })),
);
const WidgetCatalogModal = lazy(() =>
  import("./WidgetCatalogModal").then((m) => ({
    default: m.WidgetCatalogModal,
  })),
);
const WidgetEditModal = lazy(() =>
  import("./WidgetEditModal").then((m) => ({ default: m.WidgetEditModal })),
);
const WidgetDetailModal = lazy(() =>
  import("./WidgetDetailModal").then((m) => ({ default: m.WidgetDetailModal })),
);
const IconSearchOverlay = lazy(() =>
  import("./IconSearchOverlay").then((m) => ({ default: m.IconSearchOverlay })),
);
const FolderOverlay = lazy(() =>
  import("./FolderOverlay").then((m) => ({ default: m.FolderOverlay })),
);
const IframePreviewModal = lazy(() =>
  import("./IframePreviewModal").then((m) => ({
    default: m.IframePreviewModal,
  })),
);

// Modals open over the existing UI; returning null while their chunk loads
// is preferable to a flashing spinner.
const ModalSuspense = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={null}>{children}</Suspense>
);

export const Shell = ({
  revalidating = false,
  onLogout,
  onRequestLogin,
}: {
  revalidating?: boolean;
  onLogout: () => void | Promise<void>;
  onRequestLogin: () => void;
}) => {
  const {
    me,
    isGuest,
    workspace,
    activeGroup,
    setActiveGroup,
    reorderGroup,
    reorderGroupItems,
    dropItem,
    changeFolderItem,
    reorderFolderItems,
    updateIcon,
    deleteIcon,
    updateWidget,
    deleteWidget,
    addWidget,
    addIcon,
    updateGroup,
    deleteGroup,
    addGroup,
    updateTweaks,
    canEditGroup,
  } = useWorkspace();
  const tweaks = workspace.preferences.tweaks || {};

  const [tools, setTools] = useState<{
    mode: "batch" | "starter" | "history";
    id?: string;
  } | null>(null);
  const [commands, setCommands] = useState(false);
  const [serviceView, setServiceView] = useState<
    (Destination & { source?: IconView }) | null
  >(null);
  const [launchpadOpen, setLaunchpadOpen] = useState(false);
  const dockEnabled = tweaks.dockEnabled !== false;
  const activity = useMemo(() => createDockActivity(me?.id), [me?.id]);
  const sites = useMemo(
    () =>
      launchItems(workspace.groups, workspace.icons).map((item) => item.icon),
    [workspace.groups, workspace.icons],
  );
  const pins = useMemo(
    () => collectPins(sites, tweaks.dockIds),
    [sites, tweaks.dockIds],
  );
  const pinned = pins.map((i) => i.id);
  const setDockPin = (id: string, enabled: boolean) => {
    if (pinned.includes(id) === enabled) return true;
    if (enabled && pinned.length >= 10) {
      toast.error("快捷栏最多固定 10 个网站");
      return false;
    }
    if (!enabled) activity.hide(id);
    updateTweaks({
      ...(enabled && { dockEnabled: true }),
      dockIds: enabled ? [...pinned, id] : pinned.filter((i) => i !== id),
    });
    return true;
  };
  const pin = (id: string) => setDockPin(id, !pinned.includes(id));
  const [tweaksOpen, setTweaksOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<string | undefined>();
  const [profileOpen, setProfileOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [addCatOpen, setAddCatOpen] = useState<boolean | GroupView>(false);
  const [addIconOpen, setAddIconOpen] = useState<boolean | IconView | string>(
    false,
  );
  useEffect(() => {
    // The cold-start guest shell and warm cache can both precede the real account.
    const prefix = "#navhub-add=";
    if (revalidating || !location.hash.startsWith(prefix)) return;
    const raw = location.hash.slice(prefix.length);
    const clean = new URL(location.href);
    clean.hash = "";
    history.replaceState(history.state, "", clean);
    if (isGuest || !workspace.groups.some((g) => !g.readOnly)) {
      toast.error(isGuest ? "请登录后重新收藏" : "请先添加可编辑的分类");
      return;
    }
    // Fragments can be forged by any site. Only open the local editor, never submit.
    if (URL.canParse(raw)) {
      const draft = new URL(raw);
      const url = draft.origin + draft.pathname;
      const allowed =
        draft.protocol === "https:" ||
        (draft.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(draft.hostname));
      if (allowed && url.length <= 2048) {
        queueMicrotask(() => setAddIconOpen(url));
        return;
      }
    }
    toast.error("请检查收藏的网址");
  }, [revalidating, isGuest, workspace.groups]);
  const [iconSearchOpen, setIconSearchOpen] = useState(false);
  const [iframePreviewIcon, setIframePreviewIcon] = useState<IconView | null>(
    null,
  );
  const [editingWidgetId, setEditingWidgetId] = useState<string | null>(null);
  const editingWidget = editingWidgetId
    ? (workspace.widgets.find((w) => w.id === editingWidgetId) ?? null)
    : null;
  const [detailWidgetId, setDetailWidgetId] = useState<string | null>(null);
  const detailWidget = detailWidgetId
    ? (workspace.widgets.find((w) => w.id === detailWidgetId) ?? null)
    : null;
  const [isChangingWallpaper, setIsChangingWallpaper] = useState(false);
  // 窄屏(≤768px)下侧边栏收起为抽屉,由汉堡按钮开合。桌面端该状态不影响布局。
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [folderSelection, setOpenedFolder] = useState<IconView | null>(null);
  const savedFolder = folderSelection
    ? (workspace.icons.find((i) => i.id === folderSelection.id && i.isFolder) ??
      null)
    : null;
  const [editingParent, setEditingParent] = useState<string | null>(null);

  const closeOthers = (keep: WorkspaceSurface) => {
    for (const s of otherSurfaces(keep)) {
      switch (s) {
        case "catalog":
          setCatalogOpen(false);
          break;
        case "addIcon":
          setAddIconOpen(false);
          break;
        case "addCat":
          setAddCatOpen(false);
          break;
        case "profile":
          setProfileOpen(false);
          break;
        case "tweaks":
          setTweaksOpen(false);
          break;
        case "commands":
          setCommands(false);
          break;
        case "services":
          setServiceView(null);
          break;
        case "launchpad":
          setLaunchpadOpen(false);
          break;
        case "iconSearch":
          setIconSearchOpen(false);
          break;
        case "folder":
          setOpenedFolder(null);
          break;
        case "widgetEdit":
          setEditingWidgetId(null);
          break;
        case "widgetDetail":
          setDetailWidgetId(null);
          break;
        case "iframe":
          setIframePreviewIcon(null);
          break;
        case "ctx":
          setCtxMenu(null);
          break;
        case "userMenu":
          setUserMenuOpen(false);
          break;
      }
    }
  };

  const showCommands = () => {
    closeOthers("commands");
    setMobileNavOpen(false);
    setCommands(true);
  };
  const showServices = (source?: IconView) => {
    if (import.meta.env.MODE !== "demo" && !canUseServices(me)) return;
    closeOthers("services");
    setMobileNavOpen(false);
    setServiceView({ source });
  };

  const showLaunchpad = () => {
    closeOthers("launchpad");
    setMobileNavOpen(false);
    setLaunchpadOpen(true);
  };

  const {
    shufflePreset,
    shuffleEnabled,
    shuffleActive,
    nextPreset,
    onReady,
    onFailed,
  } = useWallpaperShuffle(tweaks, me?.id);
  const resolvedPinnedWallpaper = usePinnedWallpaper(tweaks);
  useColorMode(tweaks.mode);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.isComposing || e.repeat || document.querySelector("[role=dialog]"))
      return;
    if (
      me &&
      !isGuest &&
      e.code === "KeyK" &&
      !e.shiftKey &&
      (e.altKey || e.ctrlKey || e.metaKey) &&
      !(e.target as HTMLElement | null)?.closest(
        "input,textarea,[contenteditable='true']",
      )
    ) {
      e.preventDefault();
      showCommands();
      return;
    }
    if (adminOpen) return;
    if (
      e.code === "KeyL" &&
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !(e.target as HTMLElement | null)?.closest(
        "input, textarea, [contenteditable='true']",
      )
    ) {
      e.preventDefault();
      showLaunchpad();
      return;
    }
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "f") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true']")) return;
    e.preventDefault();
    closeOthers("iconSearch");
    setIconSearchOpen(true);
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const theme = tweaks.theme || "dawn";
  const configuredWallpaperUrl = tweaks.wallpaperUrl as string | undefined;
  const configuredWallpaperPosterUrl = tweaks.wallpaperPosterUrl as
    string | undefined;

  useEffect(() => {
    if (!resolvedPinnedWallpaper) return;
    // One-time compatibility migration for preferences written by versions
    // that persisted expiring S3 URLs. updateTweaks handles both guest local
    // storage and authenticated server preferences.
    void updateTweaks({
      wallpaperUrl: resolvedPinnedWallpaper.url,
      wallpaperThumb:
        resolvedPinnedWallpaper.thumbnailUrl ?? resolvedPinnedWallpaper.url,
      wallpaperPosterUrl:
        resolvedPinnedWallpaper.thumbnailUrl ?? resolvedPinnedWallpaper.url,
      wallpaperMediaType: resolvedPinnedWallpaper.mediaType,
    });
  }, [resolvedPinnedWallpaper, updateTweaks]);

  const wallpaperUrl = shuffleActive
    ? shufflePreset!.assetUrl
    : tweaks.backgroundMode === "wallpaper"
      ? resolvedPinnedWallpaper?.url ||
        (isTemporaryWallpaperUrl(configuredWallpaperUrl)
          ? undefined
          : configuredWallpaperUrl)
      : undefined;
  const wallpaperMediaType = shuffleActive
    ? shufflePreset!.mediaType
    : tweaks.backgroundMode === "wallpaper"
      ? (resolvedPinnedWallpaper?.mediaType ??
        (tweaks.wallpaperMediaType as "image" | "video" | undefined))
      : undefined;
  const wallpaperPosterUrl = shuffleActive
    ? shufflePreset!.posterUrl || shufflePreset!.thumbUrl
    : tweaks.backgroundMode === "wallpaper"
      ? resolvedPinnedWallpaper?.thumbnailUrl ||
        (isTemporaryWallpaperUrl(configuredWallpaperPosterUrl)
          ? undefined
          : configuredWallpaperPosterUrl)
      : undefined;
  const sidebarMode =
    (tweaks.sidebar as "pinned" | "autohide" | "hidden") || "pinned";
  const sidebarWidth = Math.max(
    48,
    Math.min(84, Number(tweaks.sidebarWidth) || 56),
  );
  const sidebarGap = Math.max(2, Math.min(18, Number(tweaks.sidebarGap) || 6));
  const sidebarBgMode = wallpaperUrl ? "wallpaper" : "theme";

  const navDnd = useNavDnd({
    activeGroup,
    setActiveGroup,
    canEditGroup,
    openedFolder: savedFolder,
    setOpenedFolder,
    icons: workspace.icons,
    widgets: workspace.widgets,
    onReorderGroupItems: reorderGroupItems,
    onReorderFolderItems: reorderFolderItems,
    onDropItem: dropItem,
    dockEnabled,
    onPinDockIcon: (id) => setDockPin(id, true),
  });

  const { openedFolder } = navDnd;

  const onAvatarClick = () => {
    if (isGuest) {
      setMobileNavOpen(false);
      onRequestLogin();
    } else {
      closeOthers("userMenu");
      setUserMenuOpen(true);
    }
  };

  const openCtx = (x: number, y: number, items: CtxItem[]) => {
    closeOthers("ctx");
    setCtxMenu({ x, y, items });
  };

  const randomWallpaper = async () => {
    if (import.meta.env.MODE === "demo" && isGuest) {
      const current = shuffleActive ? shufflePreset?.id : tweaks.wallpaperId;
      const index = BUILTIN_MOTION_PRESETS.findIndex(
        (preset) => preset.id === current,
      );
      const next =
        BUILTIN_MOTION_PRESETS[(index + 1) % BUILTIN_MOTION_PRESETS.length];
      updateTweaks({ ...buildWallpaperTweaks(next), wallpaperShuffle: false });
      return;
    }
    if (isChangingWallpaper) return;
    setIsChangingWallpaper(true);
    try {
      if (shuffleEnabled) {
        const ok = await nextPreset();
        if (!ok)
          toast.error("下一张壁纸还没准备好", { id: "wallpaper-switch" });
      } else {
        await updateTweaks({
          wallpaperShuffle: true,
          backgroundMode: undefined,
        });
        toast.success("已开启随机壁纸轮换", { id: "wallpaper-switch" });
      }
    } finally {
      setIsChangingWallpaper(false);
    }
  };

  const openIcon = (ic: IconView) => {
    if (ic.isFolder) {
      closeOthers("folder");
      setOpenedFolder(ic);
      return;
    }
    if (safeHttpUrl(ic.url)) activity.record(ic.id);
    if (ic.iframePreview && ic.url && ic.url !== "#") {
      closeOthers("iframe");
      setIframePreviewIcon(ic);
      return;
    }
    {
      const safe = safeHttpUrl(ic.url);
      if (safe) window.open(safe, "_blank", "noopener,noreferrer");
    }
  };

  const openShortcut = (ic: IconView) => {
    if (opensInPlace(tweaks.iconOpen) && !ic.iframePreview) {
      const safe = safeHttpUrl(ic.url);
      if (safe) {
        activity.record(ic.id);
        window.location.assign(safe);
      }
      return;
    }
    openIcon(ic);
  };

  // Context-menu builders live in Shell.menus.tsx; this bag is the only thing
  // they need from Shell. Keeping the dep list explicit here makes it obvious
  // when a menu starts depending on new state.
  const palette = commands && me && !isGuest && (
    <ModalSuspense>
      <Commands
        close={() => setCommands(false)}
        visit={(icon) => {
          setAdminOpen(false);
          openShortcut(icon);
        }}
        center={(dest) => {
          setAdminOpen(false);
          setServiceView(dest);
        }}
        launch={() => {
          setAdminOpen(false);
          showLaunchpad();
        }}
        preferences={() => {
          setAdminOpen(false);
          setTweaksOpen(true);
        }}
        admin={() => setAdminOpen(true)}
      />
    </ModalSuspense>
  );

  if (adminOpen) {
    // Admin shell is the largest split chunk; show a minimal full-screen
    // placeholder while it loads instead of a layout flash.
    return (
      <Suspense
        fallback={
          <div className="nh-boot">
            <div className="nh-boot-spinner" />
            <div className="nh-boot-text">正在加载管理后台 …</div>
          </div>
        }
      >
        {palette}
        <AdminShell
          onClose={() => {
            setAdminOpen(false);
            setAdminInitialTab(undefined);
          }}
          initialTab={adminInitialTab}
        />
      </Suspense>
    );
  }

  const menuCtx: ShellMenuCtx = {
    tools: (mode, id) => setTools({ mode, id }),
    pinned,
    recordVisit: activity.record,
    dockEnabled,
    showLaunchpad,
    showServices,
    servicesAllowed: canUseServices(me),
    showCommands,
    pin,
    isGuest,
    activeGroup,
    groups: workspace.groups,
    sidebarMode,
    canEditGroup,
    openCtx,
    openIcon,
    randomWallpaper,
    setAddIconOpen: (v) => {
      if (v) closeOthers("addIcon");
      setAddIconOpen(v);
    },
    setCatalogOpen: (v) => {
      if (v) closeOthers("catalog");
      setCatalogOpen(v);
    },
    setTweaksOpen: (v) => {
      if (v) closeOthers("tweaks");
      setTweaksOpen(v);
    },
    setIconSearchOpen: (v) => {
      if (v) closeOthers("iconSearch");
      setIconSearchOpen(v);
    },
    setEditingWidgetId: (id) => {
      if (id) closeOthers("widgetEdit");
      setEditingWidgetId(id);
    },
    setAddCatOpen: (v) => {
      if (v) closeOthers("addCat");
      setAddCatOpen(v);
    },
    dropItem,
    updateIcon,
    deleteIcon,
    updateWidget,
    deleteWidget,
    updateGroup,
    deleteGroup,
    updateTweaks,
  };
  const blankCtx = (e: React.MouseEvent) => buildBlankCtx(menuCtx, e);
  const tileCtx = (e: React.MouseEvent, item: IconView | WidgetView) =>
    buildTileCtx(menuCtx, e, item);
  const groupCtx = (e: React.MouseEvent, groupId: string) =>
    buildGroupCtx(menuCtx, e, groupId);

  return (
    <WidgetSetupProvider
      openEdit={(id) => {
        closeOthers("widgetEdit");
        setEditingWidgetId(id);
      }}
      openAddIcon={() => {
        closeOthers("addIcon");
        setAddIconOpen(true);
      }}
    >
      <DesktopContextMenu ctx={menuCtx} />
      <Background
        theme={theme}
        wallpaperUrl={wallpaperUrl}
        wallpaperMediaType={wallpaperMediaType}
        wallpaperPosterUrl={previewUrl(
          shuffleActive ? shufflePreset?.id : tweaks.wallpaperId,
          wallpaperUrl,
          wallpaperPosterUrl,
          wallpaperMediaType,
        )}
        onReady={shuffleActive ? onReady : undefined}
        onFailed={shuffleActive ? onFailed : undefined}
        showWallpaper={!!wallpaperUrl}
      />

      <button
        type="button"
        className="mobile-nav-toggle"
        aria-label={mobileNavOpen ? "关闭菜单" : "打开菜单"}
        aria-expanded={mobileNavOpen}
        onClick={() => setMobileNavOpen((v) => !v)}
      >
        {mobileNavOpen ? (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M6 18L18 6" />
          </svg>
        ) : (
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        )}
      </button>

      <DndContext
        accessibility={navDnd.accessibility}
        autoScroll={false}
        sensors={navDnd.sensors}
        collisionDetection={navDnd.collisionDetection}
        onDragStart={navDnd.onDragStart}
        onDragMove={navDnd.onDragMove}
        onDragEnd={navDnd.onDragEnd}
        onDragCancel={navDnd.onDragCancel}
      >
        <div
          className={`app sb-${sidebarMode} sbpos-${tweaks.sidebarPos || "left"} bgmode-${sidebarBgMode}${tweaks.hideIconName ? " hide-icon-name" : ""}${mobileNavOpen ? " mobile-nav-open" : ""}`}
          style={{
            fontFamily: tweaks.useSystemFont ? "system-ui" : "var(--font-main)",
            ["--sidebar-width" as string]: `${sidebarWidth}px`,
            ["--sidebar-gap" as string]: `${sidebarGap}px`,
          }}
        >
          <div
            className="mobile-nav-backdrop"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <Sidebar
            scenePicker={<ScenePicker />}
            groups={workspace.groups}
            activeGroup={activeGroup}
            setActiveGroup={(id) => {
              setActiveGroup(id);
              // 窄屏抽屉态下,选中分类后顺手收起抽屉,回到内容区。
              setMobileNavOpen(false);
            }}
            user={me}
            onAvatar={onAvatarClick}
            showLaunchpad={showLaunchpad}
            showServices={() => showServices()}
            sidebarMode={
              mobileNavOpen && sidebarMode === "hidden" ? "pinned" : sidebarMode
            }
            onContext={groupCtx}
            onAddCategory={() => {
              closeOthers("addCat");
              setAddCatOpen(true);
            }}
            onReorderGroup={reorderGroup}
            dndActiveItemId={navDnd.movingDesktopItem ? navDnd.activeId : null}
          />

          <main className={dockEnabled ? "main with-shortcuts" : "main"}>
            {dockEnabled && (
              <Dock
                showLaunchpad={showLaunchpad}
                pins={pins}
                open={openShortcut}
                sites={sites}
                activity={activity}
                pin={pin}
                receiving={navDnd.overDock}
                changePins={(ids) => updateTweaks({ dockIds: ids })}
                hideDock={() => updateTweaks({ dockEnabled: false })}
                openCtx={openCtx}
              />
            )}
            <RecordDockVisit value={activity.record}>
              <NavView
                activeGroup={activeGroup}
                groups={workspace.groups}
                icons={workspace.icons}
                widgets={workspace.widgets}
                tweaks={{
                  ...tweaks,
                  hideAddIcon:
                    tweaks.hideAddIcon || isGuest || !canEditGroup(activeGroup),
                }}
                setActiveGroup={setActiveGroup}
                onOpenIcon={(_e, ic) => openIcon(ic)}
                onCtxTile={tileCtx}
                onAddClick={(e) => {
                  if (isGuest || !canEditGroup(activeGroup)) return;
                  const x = e.clientX;
                  const y = e.clientY;
                  openCtx(x, y, [
                    {
                      icon: "grid",
                      label: "添加小组件...",
                      onClick: () => {
                        closeOthers("catalog");
                        setCatalogOpen(true);
                      },
                    },
                    {
                      icon: "plus",
                      label: "添加图标",
                      onClick: () => {
                        closeOthers("addIcon");
                        setAddIconOpen(true);
                      },
                    },
                  ]);
                }}
                onExpandWidget={(w) => {
                  closeOthers("widgetDetail");
                  setDetailWidgetId(w.id);
                }}
                onGuestLogin={
                  isGuest &&
                  !revalidating &&
                  import.meta.env.MODE !== "demo" &&
                  isNavHubClient()
                    ? onRequestLogin
                    : undefined
                }
                editable={!isGuest && canEditGroup(activeGroup)}
                onAddCategory={() => {
                  closeOthers("addCat");
                  setAddCatOpen(true);
                }}
                onAddIcon={() => {
                  closeOthers("addIcon");
                  setAddIconOpen(true);
                }}
                dnd={navDnd}
              />
            </RecordDockVisit>
          </main>
        </div>

        {catalogOpen && (
          <ModalSuspense>
            <WidgetCatalogModal
              groups={workspace.groups}
              defaultGroupId={activeGroup}
              onClose={() => setCatalogOpen(false)}
              onAdd={(groupId, widgetId, span) => {
                void addWidget(groupId, widgetId, span);
                setCatalogOpen(false);
              }}
            />
          </ModalSuspense>
        )}

        {openedFolder && (
          <ModalSuspense>
            <RecordDockVisit value={activity.record}>
              <FolderOverlay
                folder={openedFolder}
                onClose={() => setOpenedFolder(null)}
                dnd={navDnd}
                onRename={
                  canEditGroup(openedFolder.groupId)
                    ? (newName) => {
                        if (
                          newName.trim() &&
                          newName.trim() !== openedFolder.name
                        ) {
                          updateIcon(openedFolder.id, {
                            name: newName.trim(),
                          });
                          setOpenedFolder({
                            ...openedFolder,
                            name: newName.trim(),
                          });
                        }
                      }
                    : undefined
                }
                onItemContext={(e, item) => {
                  const x = e.clientX;
                  const y = e.clientY;
                  const editable = canEditGroup(openedFolder.groupId);
                  const items: CtxItem[] = [];
                  if (item.url && item.url !== "#") {
                    if (!isNavHubClient())
                      items.push({
                        icon: "arrow-right",
                        label: "当前页面打开",
                        onClick: () => {
                          const safe = safeHttpUrl(item.url);
                          if (safe) {
                            activity.record(item.id);
                            window.location.href = safe;
                          }
                        },
                      });
                    items.push({
                      icon: "external",
                      label: isNavHubClient() ? "打开网页" : "新标签页打开",
                      onClick: () => {
                        const safe = safeHttpUrl(item.url);
                        if (safe) {
                          activity.record(item.id);
                          window.open(safe, "_blank", "noopener,noreferrer");
                        }
                      },
                    });
                  }
                  if (editable) {
                    if (items.length > 0) items.push({ divider: true });
                    items.push({
                      icon: "edit",
                      label: "编辑图标",
                      onClick: () => {
                        closeOthers("addIcon");
                        setEditingParent(openedFolder.id);
                        setAddIconOpen(childAsIcon(item, openedFolder.groupId));
                      },
                    });
                    items.push({
                      icon: "trash",
                      label: "删除图标",
                      danger: true,
                      onClick: async () => {
                        if (
                          await confirmDialog(
                            `删除"${item.name}"?`,
                            undefined,
                            {
                              danger: true,
                            },
                          )
                        )
                          void changeFolderItem(openedFolder.id, item.id);
                      },
                    });
                    items.push({ divider: true });
                    items.push({
                      icon: "move",
                      label: "从文件夹取出",
                      onClick: () => {
                        dropItem({
                          kind: "folder-item",
                          id: item.id,
                          sourceFolderId: openedFolder.id,
                          sourceGroupId: openedFolder.groupId,
                          targetGroupId: openedFolder.groupId,
                        });
                      },
                    });
                  }
                  if (items.length > 0) openCtx(x, y, items);
                }}
              />
            </RecordDockVisit>
          </ModalSuspense>
        )}
      </DndContext>
      {editingWidget && (
        <ModalSuspense>
          <WidgetEditModal
            widget={editingWidget}
            onClose={() => setEditingWidgetId(null)}
          />
        </ModalSuspense>
      )}

      {detailWidget && (
        <ModalSuspense>
          <WidgetDetailModal
            widget={detailWidget}
            onClose={() => setDetailWidgetId(null)}
            onEdit={
              !isGuest &&
              canEditGroup(detailWidget.groupId) &&
              WIDGET_REGISTRY[detailWidget.widget]?.editable
                ? () => {
                    // UX-22:从详情直达编辑 —— 关闭详情、打开该组件的编辑弹窗。
                    closeOthers("widgetEdit");
                    setEditingWidgetId(detailWidget.id);
                  }
                : undefined
            }
          />
        </ModalSuspense>
      )}

      {tweaksOpen && (
        <ModalSuspense>
          <TweaksPanel
            onClose={() => setTweaksOpen(false)}
            onOpenWallpaperLibrary={() => {
              setTweaksOpen(false);
              setAdminInitialTab("wallpapers");
              setAdminOpen(true);
            }}
          />
        </ModalSuspense>
      )}

      {profileOpen && (
        <ModalSuspense>
          <ProfileModal onClose={() => setProfileOpen(false)} />
        </ModalSuspense>
      )}

      {palette}
      {serviceView && DemoServices && (
        <ModalSuspense>
          <DemoServices onClose={() => setServiceView(null)} />
        </ModalSuspense>
      )}
      {serviceView && me && !isGuest && canUseServices(me) && (
        <ModalSuspense>
          <ServiceCenter
            key={me.id}
            {...serviceView}
            onCommands={showCommands}
            onClose={() => setServiceView(null)}
          />
        </ModalSuspense>
      )}
      {launchpadOpen && (
        <ModalSuspense>
          <Launchpad
            icons={workspace.icons}
            groups={workspace.groups}
            tweaks={tweaks}
            updateTweaks={updateTweaks}
            onClose={() => setLaunchpadOpen(false)}
            onOpen={openShortcut}
            pinned={pinned}
            onPin={pin}
            onLocate={setActiveGroup}
          />
        </ModalSuspense>
      )}

      {iconSearchOpen && (
        <ModalSuspense>
          <IconSearchOverlay
            icons={workspace.icons}
            groups={workspace.groups}
            onClose={() => setIconSearchOpen(false)}
            onOpenIcon={openIcon}
            onActivateGroup={setActiveGroup}
          />
        </ModalSuspense>
      )}

      {iframePreviewIcon && (
        <ModalSuspense>
          <IframePreviewModal
            icon={iframePreviewIcon}
            onClose={() => setIframePreviewIcon(null)}
          />
        </ModalSuspense>
      )}

      {userMenuOpen && me && (
        <UserMenu
          onOrganize={() => {
            setUserMenuOpen(false);
            setTools({
              mode: canEditGroup(activeGroup) ? "batch" : "starter",
            });
          }}
          user={me}
          onClose={() => setUserMenuOpen(false)}
          onContextMenu={blankCtx}
          onOpenAdmin={() => {
            setUserMenuOpen(false);
            setAdminInitialTab(undefined);
            setAdminOpen(true);
          }}
          onOpenSSO={() => {
            setUserMenuOpen(false);
            setAdminInitialTab("sso");
            setAdminOpen(true);
          }}
          onOpenSettings={(isProfile) => {
            if (isProfile) {
              closeOthers("profile");
              setProfileOpen(true);
            } else {
              closeOthers("tweaks");
              setTweaksOpen(true);
            }
          }}
          onLogout={() => void onLogout()}
          sidebarPos={tweaks.sidebarPos === "right" ? "right" : "left"}
        />
      )}

      {tools && (
        <Suspense fallback={null}>
          <DesktopTools {...tools} onClose={() => setTools(null)} />
        </Suspense>
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxMenu.items}
          onClose={() => setCtxMenu(null)}
        />
      )}

      {addCatOpen && (
        <ModalSuspense>
          <AddCategoryModal
            initial={typeof addCatOpen === "object" ? addCatOpen : undefined}
            onClose={() => setAddCatOpen(false)}
            onSave={async ({ name, icon }) => {
              const editing =
                typeof addCatOpen === "object" ? addCatOpen : null;
              setAddCatOpen(false);
              if (editing) {
                await updateGroup(editing.id, { name, icon });
              } else {
                await addGroup(name, icon);
              }
            }}
          />
        </ModalSuspense>
      )}

      {addIconOpen && (
        <ModalSuspense>
          <AddIconModal
            draftUrl={typeof addIconOpen === "string" ? addIconOpen : undefined}
            groups={workspace.groups}
            defaultGroupId={activeGroup}
            folderItem={!!editingParent}
            onClose={() => {
              setEditingParent(null);
              setAddIconOpen(false);
            }}
            initialIcon={
              typeof addIconOpen === "object" ? addIconOpen : undefined
            }
            onSave={async (body) => {
              if (typeof addIconOpen === "object" && addIconOpen.id) {
                if (editingParent) {
                  const {
                    name,
                    url,
                    letter,
                    color,
                    imageUrl,
                    imageStyle,
                    imageRadius,
                  } = body;
                  if (
                    !(await changeFolderItem(editingParent, addIconOpen.id, {
                      name,
                      url,
                      letter,
                      color,
                      imageUrl,
                      imageStyle,
                      imageRadius,
                    }))
                  )
                    return;
                  setEditingParent(null);
                } else await updateIcon(addIconOpen.id, body);
                setAddIconOpen(false);
              } else {
                const created = await addIcon(body);
                if (!created) return;
                setActiveGroup(created.groupId);
                setAddIconOpen(false);
              }
            }}
          />
        </ModalSuspense>
      )}
    </WidgetSetupProvider>
  );
};

// Desktop and sidebar menus are fallbacks for unhandled contextmenu events.
// Native controls and child menus keep priority, including Shift+F10.
function DesktopContextMenu({ ctx }: { ctx: ShellMenuCtx }) {
  const onMenu = useEffectEvent((event: MouseEvent) => {
    const target = event.target;
    if (
      event.defaultPrevented ||
      !(target instanceof Element) ||
      !target.closest(".app") ||
      target.closest("input, textarea, [contenteditable='true']")
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (target.closest(".sidebar-launchpad")) {
      ctx.openCtx(event.clientX, event.clientY, [
        {
          label: "打开启动器",
          icon: "grid",
          onClick: ctx.showLaunchpad,
          shortcut: "Alt L",
        },
      ]);
    } else if (target.closest(".sidebar")) buildSideCtx(ctx, event);
    else buildBlankCtx(ctx, event);
  });
  useEffect(() => {
    document.addEventListener("contextmenu", onMenu);
    return () => document.removeEventListener("contextmenu", onMenu);
  }, []);
  return null;
}
