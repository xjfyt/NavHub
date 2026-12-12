import starter from "../constants/starterGroups.json";
import {
  buildWallpaperTweaks,
  BUILTIN_MOTION_PRESETS,
} from "../constants/wallpapers";
import type { Workspace } from "../types";

// Share the exact same catalog as the Rust seed. No database dump, login,
// server URL or environment-specific configuration is used in Pages builds.
export function demoDesktop(): Workspace {
  const groups = starter.map(({ name, icon }, sortOrder) => ({
    id: "group-" + sortOrder,
    name,
    icon,
    sortOrder,
    ownerId: null,
    ownerName: null,
    pushed: true,
    pushTargetType: "all" as const,
    pushTargetRole: null,
    pushTargetUserId: null,
    pushAllowEdit: false,
    readOnly: true,
  }));
  return {
    groups,
    guest: true,
    iframeWhitelist: [],
    preferences: {
      customEngines: [],
      pushedGroupWallpapers: {},
      sidebarOrder: [],
      tweaks: {
        ...buildWallpaperTweaks(
          BUILTIN_MOTION_PRESETS.find((p) => p.id === "motion-sea")!,
        ),
        wallpaperShuffle: false,
        dockEnabled: true,
      },
    },
    icons: starter.flatMap(({ sites }, index) =>
      sites.map(({ id, name, url }, sortOrder) => ({
        id: groups[index].id + "-" + id,
        groupId: groups[index].id,
        name,
        url,
        sortOrder,
        imageUrl: "/brands/" + id + ".svg",
        color: sortOrder,
        imageStyle: "plain" as const,
        imageRadius: "rounded" as const,
        letter: null,
        size: "sq" as const,
        sub: null,
        title: null,
        cta: null,
        gridX: null,
        gridY: null,
        isFolder: false,
        iframePreview: false,
        fontSize: "md" as const,
        textAlign: "center" as const,
        folderItems: [],
        readOnly: true,
      })),
    ),
    widgets: groups
      .filter((_, index) => starter[index].search)
      .map(({ id }) => ({
        id: id + "-search",
        groupId: id,
        widget: "search",
        wSpan: 1,
        wRow: 1,
        config: {},
        sortOrder: -1,
        gridX: null,
        gridY: null,
        readOnly: true,
      })),
  };
}
