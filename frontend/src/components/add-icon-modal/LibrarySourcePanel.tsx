import { useEffect, useState } from "react";
import { api } from "../../api";
import { useWorkspaceData } from "../../hooks/useWorkspace";
import starterGroups from "../../constants/starterGroups.json";
import { Icon } from "../Icon";

type LibraryTab = { id: string; name: string };
type LibraryIcon = { id: string; name: string; url: string };

const brands = starterGroups.flatMap((group) =>
  group.sites.map((site) => ({
    id: site.id,
    name: site.name,
    url: `/brands/${site.id}.svg`,
    keywords: [site.id, site.name, site.url, ...site.aliases]
      .join(" ")
      .toLowerCase(),
  })),
);

async function queryLibrary(
  id: string,
  search: string,
): Promise<LibraryIcon[]> {
  if (id === "user_uploads") return api.admin.getUserUploads(search);
  const { items } = await api.admin.remoteIconAssets({
    sourceId: id,
    limit: 1000,
    search: search || undefined,
  });
  return items.map((r) => ({
    id: r.id,
    name: r.title || "图标",
    url: r.storageKey ? `/uploads/${r.storageKey}` : r.originalUrl,
  }));
}

export function LibrarySourcePanel({
  librarySelectedUrl,
  onSelectLibraryIcon,
}: {
  librarySelectedUrl: string | null;
  onSelectLibraryIcon: (url: string) => void;
}) {
  const { me } = useWorkspaceData();
  const admin = me?.role === "admin" || me?.role === "superadmin";
  const [libraries, setLibraries] = useState<LibraryTab[]>([]);
  const [activeLibraryId, onLibClick] = useState("brands");
  const [searchQuery, onSearchQueryChange] = useState("");
  const [remote, setRemote] = useState<{
    id: string;
    query: string;
    icons: LibraryIcon[];
    failed?: boolean;
  } | null>(null);
  const query = searchQuery.trim();

  // 普通用户可以浏览本地品牌和上传图库。远程源清单只允许管理员访问。
  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    api.admin
      .iconAssetSources()
      .then((sources) => {
        if (!cancelled) setLibraries(sources);
      })
      .catch(() => {
        /* 本地品牌与上传图库仍可用 */
      });
    return () => {
      cancelled = true;
    };
  }, [admin]);
  useEffect(() => {
    if (activeLibraryId === "brands") return;
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        const key = { id: activeLibraryId, query };
        queryLibrary(activeLibraryId, query)
          .then((icons) => {
            if (!cancelled) setRemote({ ...key, icons });
          })
          .catch(() => {
            if (!cancelled) setRemote({ ...key, icons: [], failed: true });
          });
      },
      query ? 300 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeLibraryId, query]);

  const local = activeLibraryId === "brands";
  const current =
    remote?.id === activeLibraryId && remote.query === query ? remote : null;
  const libraryIcons = local
    ? brands.filter((b) => b.keywords.includes(query.toLowerCase()))
    : (current?.icons ?? []);
  const emptyText =
    !local && !current
      ? "正在加载…"
      : !local && current?.failed
        ? "图库暂时不可用"
        : query
          ? "没有匹配的图标"
          : "暂无图标";

  return (
    <div>
      <div
        className="tabs"
        style={{
          background: "var(--panel-bg)",
          overflowX: "auto",
          whiteSpace: "nowrap",
          display: "flex",
          padding: 4,
        }}
      >
        <button
          type="button"
          className={"tab " + (local ? "active" : "")}
          onClick={() => onLibClick("brands")}
        >
          品牌图标
        </button>
        <button
          type="button"
          className={
            "tab " + (activeLibraryId === "user_uploads" ? "active" : "")
          }
          onClick={() => onLibClick("user_uploads")}
        >
          用户上传图库
        </button>
        {libraries.map((lib) => (
          <button
            key={lib.id}
            type="button"
            className={"tab " + (activeLibraryId === lib.id ? "active" : "")}
            onClick={() => onLibClick(lib.id)}
          >
            {lib.name}
          </button>
        ))}
      </div>
      <div
        className="search-box"
        style={{
          display: "flex",
          alignItems: "center",
          background: "var(--panel-bg)",
          border: "1px solid var(--border-color)",
          borderRadius: 6,
          padding: "2px 8px",
          marginTop: 12,
        }}
      >
        <Icon name="search" size={14} color="var(--text-soft)" />
        <input
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          aria-label="搜索图标"
          placeholder="搜索图标..."
          style={{
            border: "none",
            background: "transparent",
            outline: "none",
            fontSize: 13,
            padding: "6px 8px",
            width: "100%",
            color: "var(--text)",
          }}
        />
      </div>
      <div
        style={{
          marginTop: "16px",
          display: "grid",
          gridTemplateColumns: "repeat(6, 1fr)",
          gap: 8,
          maxHeight: 180,
          overflowY: "auto",
          paddingRight: 4,
        }}
      >
        {libraryIcons.map((icon) => (
          <button
            type="button"
            aria-pressed={librarySelectedUrl === icon.url}
            key={icon.id}
            className={
              "builtin-opt " + (librarySelectedUrl === icon.url ? "active" : "")
            }
            onClick={() => onSelectLibraryIcon(icon.url)}
            title={icon.name}
            style={{
              background:
                librarySelectedUrl === icon.url
                  ? "var(--accent)"
                  : "var(--panel-bg)",
              borderColor: "var(--border-color)",
              width: 44,
              height: 44,
              borderRadius: 10,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <img
              loading="lazy"
              src={icon.url}
              alt={icon.name || "图标"}
              style={{
                maxWidth: 28,
                maxHeight: 28,
                objectFit: "contain",
              }}
            />
          </button>
        ))}
        {libraryIcons.length === 0 && (
          <div
            style={{
              fontSize: 13,
              color: "var(--text-mute)",
              gridColumn: "span 6",
              textAlign: "center",
              padding: "20px 0",
            }}
          >
            {emptyText}
          </div>
        )}
      </div>
    </div>
  );
}
