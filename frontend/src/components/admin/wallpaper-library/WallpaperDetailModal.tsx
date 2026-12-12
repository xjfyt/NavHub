import { Modal } from "../../Modal";
import type { AdminRemoteWallpaper } from "../../../types";
import { formatBytes } from "./helpers";
import { WallpaperPoster } from "./WallpaperPoster";

interface WallpaperDetailModalProps {
  wallpaper: AdminRemoteWallpaper;
  sourceName: string;
  onClose: () => void;
  onRename: (w: AdminRemoteWallpaper) => void;
  onDelete: (id: string) => void;
}

export const WallpaperDetailModal = ({
  wallpaper,
  sourceName,
  onClose,
  onRename,
  onDelete,
}: WallpaperDetailModalProps) => (
  <Modal
    title={wallpaper.title || "壁纸详情"}
    onClose={onClose}
    overlayStyle={{
      position: "fixed",
      inset: 0,
      zIndex: 9999,
      background: "rgba(0,0,0,0.55)",
      backdropFilter: "blur(4px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
    }}
    contentStyle={{
      background: "var(--admin-card-bg, var(--admin-bg))",
      border: "1px solid var(--admin-border-str)",
      borderRadius: 14,
      width: "min(560px, 100%)",
      maxHeight: "calc(100vh - 48px)",
      overflow: "auto",
      display: "flex",
      flexDirection: "column",
    }}
  >
    <WallpaperPoster wallpaper={wallpaper} detail />
    <div style={{ padding: 20 }}>
      <div
        style={{
          fontSize: 16,
          fontWeight: 600,
          marginBottom: 4,
          wordBreak: "break-word",
        }}
      >
        {wallpaper.title ?? "未命名壁纸"}
      </div>
      <div
        style={{
          fontSize: 12,
          color: "var(--text-soft)",
          marginBottom: 16,
        }}
      >
        {sourceName} ·{" "}
        {wallpaper.mediaType === "video" ? "动态壁纸" : "静态壁纸"}
        {wallpaper.author ? ` · ${wallpaper.author}` : ""}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "auto 1fr",
          rowGap: 8,
          columnGap: 14,
          fontSize: 12,
        }}
      >
        <div style={{ color: "var(--text-soft)" }}>分辨率</div>
        <div>
          {wallpaper.width && wallpaper.height
            ? `${wallpaper.width} × ${wallpaper.height}`
            : wallpaper.mediaType === "video"
              ? "—（视频未探测）"
              : "—"}
        </div>
        <div style={{ color: "var(--text-soft)" }}>文件大小</div>
        <div>{formatBytes(wallpaper.fileSizeBytes)}</div>
        <div style={{ color: "var(--text-soft)" }}>抓取时间</div>
        <div>{new Date(wallpaper.fetchedAt).toLocaleString("zh-CN")}</div>
        <div style={{ color: "var(--text-soft)" }}>原始链接</div>
        <div style={{ wordBreak: "break-all" }}>
          <a
            href={wallpaper.originalUrl}
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--accent)" }}
          >
            {wallpaper.originalUrl}
          </a>
        </div>
        {wallpaper.pageUrl && (
          <>
            <div style={{ color: "var(--text-soft)" }}>来源页</div>
            <div style={{ wordBreak: "break-all" }}>
              <a
                href={wallpaper.pageUrl}
                target="_blank"
                rel="noreferrer"
                style={{ color: "var(--accent)" }}
              >
                {wallpaper.pageUrl}
              </a>
            </div>
          </>
        )}
      </div>
      <div
        style={{
          display: "flex",
          gap: 8,
          justifyContent: "flex-end",
          marginTop: 20,
        }}
      >
        <button type="button" className="pill-btn" onClick={onClose}>
          关闭
        </button>
        <button
          type="button"
          className="pill-btn"
          onClick={() => onRename(wallpaper)}
        >
          重命名
        </button>
        <button
          type="button"
          className="pill-btn danger"
          onClick={() => onDelete(wallpaper.id)}
        >
          删除
        </button>
      </div>
    </div>
  </Modal>
);
