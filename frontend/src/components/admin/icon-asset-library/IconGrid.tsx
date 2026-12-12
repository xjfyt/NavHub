import { useRef } from "react";
import type {
  IconAssetSourceView,
  AdminRemoteIconAsset,
  LibraryIconView,
} from "../../../types";
import { PAGE_SIZE } from "./constants";
import { LibraryEmpty, LibraryPager } from "../AssetLibraryUI";
import { UserUploadCard, RemoteIconCard } from "./IconCard";

interface IconGridProps {
  sources: IconAssetSourceView[];
  icons: AdminRemoteIconAsset[];
  libIcons: LibraryIconView[];
  iconTotal: number;
  selectedSourceId: string | null;
  loading: boolean;
  iconPage: number;
  searchQuery: string;
  onSelectSource: (sourceId: string | null) => void;
  onSearchChange: (value: string) => void;
  onBatchUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRename: (icon: { id: string; name: string }) => void;
  onDelete: (id: string) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export const IconGrid = ({
  sources,
  icons,
  libIcons,
  iconTotal,
  selectedSourceId,
  loading,
  iconPage,
  searchQuery,
  onSelectSource,
  onSearchChange,
  onBatchUpload,
  onRename,
  onDelete,
  onPrevPage,
  onNextPage,
}: IconGridProps) => {
  const upload = useRef<HTMLInputElement>(null);
  const total = iconTotal;
  const page = iconPage;
  const filtered = !!(selectedSourceId || searchQuery);
  const reset = () => {
    onSelectSource(null);
    onSearchChange("");
  };
  return (
    <section className="al-media">
      <header className="al-tools">
        <h3>
          已缓存图标 <small>{total} 个</small>
        </h3>
        <input
          type="search"
          aria-label="搜索图标"
          placeholder="图标名称"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
        <select
          aria-label="来源筛选"
          id="admin-icon-source-filter"
          value={selectedSourceId ?? ""}
          onChange={(e) => onSelectSource(e.target.value || null)}
        >
          <option value="">全部在线来源</option>
          <option value="user_uploads">用户上传图库</option>
          {sources.map((src) => (
            <option key={src.id} value={src.id}>
              {src.name} · {src.totalFetched}
            </option>
          ))}
        </select>

        {selectedSourceId && (
          <>
            <button
              type="button"
              className="pill-btn primary"
              disabled={loading}
              onClick={() => upload.current?.click()}
            >
              批量上传
            </button>
            <input
              hidden
              type="file"
              ref={upload}
              multiple
              accept="image/*,.svg"
              aria-label="上传图标"
              onChange={onBatchUpload}
            />
          </>
        )}
      </header>
      {loading || (!icons.length && !libIcons.length) ? (
        <LibraryEmpty
          loading={loading}
          label={
            filtered ? "没有匹配的图标" : "暂无在线图标，也可选择用户上传图库。"
          }
          onClear={filtered ? reset : undefined}
        />
      ) : (
        <div className="icon-admin-grid">
          {selectedSourceId === "user_uploads"
            ? libIcons
                .slice(iconPage * PAGE_SIZE, (iconPage + 1) * PAGE_SIZE)
                .map((w) => (
                  <UserUploadCard
                    key={w.id}
                    icon={w}
                    onRename={onRename}
                    onDelete={onDelete}
                  />
                ))
            : icons.map((w) => (
                <RemoteIconCard key={w.id} icon={w} onDelete={onDelete} />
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
