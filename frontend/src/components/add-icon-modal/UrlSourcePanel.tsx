import type { FaviconCandidate } from "../../utils/iconSources";

interface UrlSourcePanelProps {
  normalizedUrl: string | null;
  isSearchingUrl: boolean;
  searchNote: string | null;
  autoImageUrls: FaviconCandidate[];
  selectedAutoImageUrl: string | null;
  onSelectAutoImageUrl: (url: string) => void;
  onImageError: (url: string) => void;
  onRetry: () => void;
}

export function UrlSourcePanel({
  normalizedUrl,
  isSearchingUrl,
  searchNote,
  autoImageUrls,
  selectedAutoImageUrl,
  onSelectAutoImageUrl,
  onImageError,
  onRetry,
}: UrlSourcePanelProps) {
  if (!normalizedUrl) return null;
  const selected = autoImageUrls.find(
    (icon) => icon.url === selectedAutoImageUrl,
  );
  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          color: "var(--text-mute)",
          fontSize: 13,
        }}
      >
        <span role="status" style={{ flex: 1 }}>
          {isSearchingUrl ? "正在获取图标…" : searchNote || selected?.source}
        </span>
        {!isSearchingUrl && (
          <button
            type="button"
            onClick={onRetry}
            style={{
              color: "var(--accent)",
              background: "none",
              border: 0,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            {selected ? "从网站获取" : "重试"}
          </button>
        )}
      </div>
      {autoImageUrls.length > 0 && (
        <div
          style={{ display: "flex", flexWrap: "wrap", marginTop: 10, gap: 8 }}
        >
          {autoImageUrls.map((icon, index) => (
            <button
              key={icon.url}
              type="button"
              aria-label={`${icon.source} ${index + 1}`}
              aria-pressed={selectedAutoImageUrl === icon.url}
              className={
                "builtin-opt " +
                (selectedAutoImageUrl === icon.url ? "active" : "")
              }
              onClick={() => onSelectAutoImageUrl(icon.url)}
              title={icon.source}
              style={{
                background: "var(--panel-bg)",
                border:
                  selectedAutoImageUrl === icon.url
                    ? "2px solid var(--accent)"
                    : "1px solid var(--border-color)",
                width: 56,
                height: 56,
                borderRadius: 12,
                display: "grid",
                placeItems: "center",
                padding: 0,
              }}
            >
              <img
                src={icon.url}
                alt=""
                referrerPolicy="no-referrer"
                style={{ width: 36, height: 36, objectFit: "contain" }}
                onErrorCapture={() => onImageError(icon.url)}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
