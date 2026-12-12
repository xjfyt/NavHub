export type Role = "superadmin" | "admin" | "user" | "guest";

export interface Me {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: Role;
  hasPassword: boolean;
  serviceCenterAllowed?: boolean;
  servicePublishingAllowed?: boolean;
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scope: "read" | "write";
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

export interface GroupView {
  id: string;
  name: string;
  icon: string;
  ownerId: string | null;
  ownerName: string | null;
  pushed: boolean;
  pushTargetType: MessageTargetType;
  pushTargetRole: string | null;
  pushTargetUserId: string | null;
  pushAllowEdit: boolean;
  sortOrder: number;
  readOnly: boolean;
}

export type IconSize =
  "sq" | "pill-size" | "circle-size" | "lg" | "lg-4" | "lg-9";
export type IconImageStyle = "framed" | "plain";
export type IconImageRadius = "rounded" | "square";
export type IconFontSize = "sm" | "md" | "lg";
export type IconTextAlign = "left" | "center" | "right";

export interface FolderItemView {
  size?: IconSize;
  iframePreview?: boolean;
  fontSize?: IconFontSize;
  textAlign?: IconTextAlign;
  sub?: string | null;
  title?: string | null;
  cta?: string | null;
  id: string;
  name: string;
  letter: string | null;
  color: number;
  url: string | null;
  imageUrl: string | null;
  imageStyle: IconImageStyle;
  imageRadius: IconImageRadius;
  sortOrder: number;
}

export interface IconView {
  id: string;
  groupId: string;
  name: string;
  url: string | null;
  sub: string | null;
  title: string | null;
  cta: string | null;
  size: IconSize;
  letter: string | null;
  color: number;
  imageUrl: string | null;
  imageStyle: IconImageStyle;
  imageRadius: IconImageRadius;
  isFolder: boolean;
  iframePreview: boolean;
  sortOrder: number;
  gridX: number | null;
  gridY: number | null;
  fontSize: IconFontSize;
  textAlign: IconTextAlign;
  folderItems: FolderItemView[];
  readOnly: boolean;
}

export interface WidgetView {
  id: string;
  groupId: string;
  widget: string;
  wSpan: number;
  wRow: number | null;
  config: Record<string, unknown>;
  sortOrder: number;
  gridX: number | null;
  gridY: number | null;
  readOnly: boolean;
}

export type MonitorPlan = {
  configured?: boolean;
  quota: number;
  base: number;
  overage: number;
  direction: "both" | "out";
  provider?: string;
  region?: string;
  renewOn?: string;
  bandwidthMbps?: number;
  destinations?: Record<string, string>;
  lat?: number;
  lon?: number;
};
export interface Tweaks {
  activeScene?: string;
  monitorBoard?: { blocks: string[]; wide: string[]; home?: boolean };
  monitorPlans?: Record<string, MonitorPlan>;
  dockEnabled?: boolean;
  dockIds?: string[];
  launchpadOrder?: string[];
  launchpadFolders?: { id: string; name: string; members: string[] }[];
  launchpadDetached?: string[];
  theme?: string;
  mode?: string;
  backgroundMode?: "theme" | "wallpaper";
  wallpaperMediaType?: "image" | "video";
  searchEngine?: string;
  iconShape?: string;
  gridCols?: number;
  iconSize?: string;
  glass?: number;
  sidebar?: string;
  sidebarPos?: string;
  sidebarWidth?: number;
  sidebarGap?: number;
  iconOpen?: string;
  iconAreaWidth?: number;
  hideAddIcon?: boolean;
  addBtnPositions?: Record<string, { x: number; y: number }>;
  hideIconName?: boolean;
  iconAutoSwap?: boolean;
  wheelPage?: boolean;
  searchWidth?: number;
  searchOpacity?: number;
  searchOpen?: string;
  searchSuggest?: boolean;
  searchHistory?: boolean;
  tabSwitchEngine?: boolean;
  keepSearchText?: boolean;
  wheelSensitivity?: number;
  useSystemFont?: boolean;
  showBeian?: boolean;
  wallpaperId?: string;
  wallpaperName?: string;
  wallpaperUrl?: string;
  wallpaperThumb?: string;
  wallpaperProvider?: string;
  wallpaperProviderUrl?: string;
  wallpaperSourceUrl?: string;
  wallpaperLicense?: string;
  wallpaperAuthor?: string;
  wallpaperPosterUrl?: string;
  wallpaperShuffle?: boolean;
  wallpaperShuffleInterval?: number;
  wallpaperShuffleMediaType?: "" | "image" | "video";
  wallpaperShuffleSource?: string;
  [key: string]: unknown;
}

export interface CustomEngine {
  id: string;
  name: string;
  url: string;
  color: string;
  label: string;
}

export interface PreferencesView {
  ownerId?: string;
  tweaks: Tweaks;
  customEngines: CustomEngine[] | Record<string, unknown>;
  pushedGroupWallpapers: Record<string, string>;
  sidebarOrder: string[];
}

export interface Workspace {
  groups: GroupView[];
  icons: IconView[];
  widgets: WidgetView[];
  preferences: PreferencesView;
  iframeWhitelist: string[];
  guest: boolean;
}

export interface AuditEntry {
  id: number;
  ts: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  target: string | null;
  kind: string;
  detail: unknown;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: Role;
  hasPassword: boolean;
  casdoorBound: boolean;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface AdminDashboardStats {
  totalFolders: number;
  previewReady: number;
  previewRetry: number;
  totalUsers: number;
  onlineUsers: number;
  totalIcons: number;
  totalGroups: number;
  totalWidgets: number;
  totalWallpapers: number;
  wallpaperImageCount: number;
  wallpaperVideoCount: number;
  wallpaperSourcesTotal: number;
  wallpaperSourcesEnabled: number;
  totalIconAssets: number;
  iconAssetSourcesTotal: number;
  iconAssetSourcesEnabled: number;
  recentAudit: AuditEntry[];
  rolesDistribution: Record<string, number>;
  topWallpaperSources: { name: string; count: number }[];
}

export type MessageLevel = "info" | "success" | "warning" | "error";
export type MessageTargetType = "all" | "role" | "user";

export interface UserMessage {
  id: string;
  title: string;
  content: string;
  level: MessageLevel;
  targetType: MessageTargetType;
  targetRole: Role | null;
  targetUserId: string | null;
  linkUrl: string | null;
  createdByName: string | null;
  createdAt: string;
  readAt: string | null;
  expiresAt: string | null;
}

export interface AdminMessage {
  id: string;
  title: string;
  content: string;
  level: MessageLevel;
  targetType: MessageTargetType;
  targetRole: Role | null;
  targetUserId: string | null;
  targetUserName: string | null;
  linkUrl: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface AuthStatus {
  authenticated: boolean;
  ssoEnabled: boolean;
  passwordEnabled: boolean;
  issuer?: string;
  appName: string;
  mustChangePassword: boolean;
  /** 当前会话是否由 SSO 建立（用于静默续期 hint）。 */
  ssoSession?: boolean;
  ssoRedirectOrigin?: string | null;
  defaultCredsHint?: boolean;
}

// ---------- Icon Library ----------
export interface IconLibraryView {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryIconView {
  id: string;
  libraryId: string | null;
  sha256: string;
  name: string;
  url: string;
  uploaderId: string | null;
  uploaderName: string | null;
  size: number;
  contentType: string;
  createdAt: string;
  updatedAt: string;
}

// ---------- Group Import/Export ----------
export interface ExportedAssetData {
  data: string;
  contentType?: string | null;
  filename?: string | null;
  sha256?: string | null;
}

export interface FolderItemExportData {
  name: string;
  letter: string | null;
  color: number;
  url: string | null;
  imageUrl: string | null;
  imageAsset?: ExportedAssetData | null;
  imageStyle: IconImageStyle;
  imageRadius: IconImageRadius;
  sortOrder: number;
}

export interface IconExportData {
  name: string;
  url: string | null;
  sub: string | null;
  title: string | null;
  cta: string | null;
  size: IconSize;
  letter: string | null;
  color: number;
  imageUrl: string | null;
  imageAsset?: ExportedAssetData | null;
  imageStyle: IconImageStyle;
  imageRadius: IconImageRadius;
  isFolder: boolean;
  iframePreview: boolean;
  sortOrder: number;
  fontSize: IconFontSize;
  textAlign: IconTextAlign;
  folderItems: FolderItemExportData[];
}

export interface WidgetExportData {
  widget: string;
  wSpan: number;
  wRow: number | null;
  config: Record<string, unknown>;
  sortOrder: number;
}

export interface GroupExportData {
  group: {
    name: string;
    icon: string;
  };
  icons: IconExportData[];
  widgets: WidgetExportData[];
}

// ---------- Remote Wallpapers ----------
export interface RemoteWallpaperItem {
  id: string;
  sourceId: string;
  sourceName?: string | null;
  title: string | null;
  url: string;
  thumbnailUrl: string | null;
  pageUrl: string | null;
  mediaType: "video" | "image";
  author: string | null;
  fileSizeBytes?: number | null;
  fetchedAt?: string;
}

export interface PaginatedWallpapers {
  items: RemoteWallpaperItem[];
  total: number;
}

/** Admin remote wallpaper raw row */
export interface AdminRemoteWallpaper {
  id: string;
  sourceId: string;
  title: string | null;
  originalUrl: string;
  pageUrl: string | null;
  storageKey: string | null;
  thumbnailKey: string | null;
  thumbnailUrl: string | null;
  mediaType: "video" | "image";
  fileSizeBytes: number | null;
  width: number | null;
  height: number | null;
  author: string | null;
  fetchedAt: string;
  expiresAt: string | null;
  isActive: boolean;
}

export interface AdminPaginatedWallpapers {
  items: AdminRemoteWallpaper[];
  total: number;
}

export interface WallpaperSourceView {
  id: string;
  name: string;
  siteUrl: string;
  enabled: boolean;
  fetchBatchSize: number;
  cacheTtlHours: number;
  fetchIntervalHours: number;
  sourceType: string;
  scraperType: string;
  lastFetchedAt: string | null;
  totalFetched: number;
  createdAt: string;
  updatedAt: string;
}

/** Public source listing (only sources with at least one cached wallpaper). */
export interface PublicWallpaperSource {
  id: string;
  name: string;
  sourceType: string;
  scraperType: string;
  totalCount: number;
}

// ---------- Remote Icons ----------
export interface IconAssetSourceView {
  id: string;
  name: string;
  siteUrl: string;
  enabled: boolean;
  fetchBatchSize: number;
  cacheTtlHours: number;
  fetchIntervalHours: number;
  sourceType: string;
  scraperType: string;
  lastFetchedAt: string | null;
  totalFetched: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRemoteIconAsset {
  id: string;
  sourceId: string;
  title: string | null;
  originalUrl: string;
  storageKey: string | null;
  mediaType: string;
  fileSizeBytes: number | null;
  author: string | null;
  fetchedAt: string;
  expiresAt: string | null;
  isActive: boolean;
}

export interface AdminPaginatedIconAssets {
  items: AdminRemoteIconAsset[];
  total: number;
}
