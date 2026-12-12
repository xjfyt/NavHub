import type { WallpaperSourceView, AdminRemoteWallpaper } from "../../../types";
import { PAGE_SIZE } from "./constants";
import { LibraryEmpty, LibraryPager } from "../AssetLibraryUI";
import { WallpaperCard } from "./WallpaperCard";

interface WallpaperGridProps {
  sources: WallpaperSourceView[];
  query: string;
  onSearch: (v: string) => void;
  media: "" | "image" | "video";
  onMedia: (v: "" | "image" | "video") => void;
  wallpapers: AdminRemoteWallpaper[];
  wallpaperTotal: number;
  selectedSourceId: string | null;
  loading: boolean;
  wallpaperPage: number;
  onSelectSource: (sourceId: string | null) => void;
  onOpen: (w: AdminRemoteWallpaper) => void;
  onContextMenu: (e: React.MouseEvent, w: AdminRemoteWallpaper) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export const WallpaperGrid = ({
  sources,
  query,
  onSearch,
  media,
  onMedia,
  wallpapers,
  wallpaperTotal,
  selectedSourceId,
  loading,
  wallpaperPage,
  onSelectSource,
  onOpen,
  onContextMenu,
  onPrevPage,
  onNextPage,
}: WallpaperGridProps) => {
  const total = wallpaperTotal;
  const page = wallpaperPage;
  const filtered = !!(selectedSourceId || query || media);
  const reset = () => {
    onSelectSource(null);
    onSearch("");
    onMedia("");
  };
  return (
    <section className="al-media">
      <header className="al-tools">
        <h3>
          已缓存壁纸 <small>{total} 张</small>
        </h3>
        <input
          type="search"
          aria-label="搜索壁纸"
          placeholder="标题或作者"
          value={query}
          onChange={(e) => onSearch(e.target.value)}
        />
        <select
          aria-label="来源筛选"
          id="admin-wp-source-filter"
          value={selectedSourceId ?? ""}
          onChange={(e) => onSelectSource(e.target.value || null)}
        >
          <option value="">全部来源</option>

          {sources.map((src) => (
            <option key={src.id} value={src.id}>
              {src.name} · {src.totalFetched}
            </option>
          ))}
        </select>
        <select
          aria-label="壁纸类型"
          value={media}
          onChange={(e) => onMedia(e.target.value as "" | "image" | "video")}
        >
          <option value="">全部类型</option>
          <option value="image">静态壁纸</option>
          <option value="video">动态壁纸</option>
        </select>
      </header>
      {loading || !wallpapers.length ? (
        <LibraryEmpty
          loading={loading}
          label={
            filtered
              ? "没有匹配的壁纸"
              : "暂无壁纸，抓取在线资源或上传本地文件。"
          }
          onClear={filtered ? reset : undefined}
        />
      ) : (
        <div className="wallpaper-grid">
          {wallpapers.map((w) => (
            <WallpaperCard
              key={w.id}
              wallpaper={w}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )}
      <LibraryPager
        page={page}
        total={total}
        size={PAGE_SIZE}
        onPrev={onPrevPage}
        onNext={onNextPage}
      />
    </section>
  );
};
