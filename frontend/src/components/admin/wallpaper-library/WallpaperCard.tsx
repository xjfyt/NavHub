import type { AdminRemoteWallpaper } from "../../../types";
import { WallpaperPoster } from "./WallpaperPoster";

interface WallpaperCardProps {
  wallpaper: AdminRemoteWallpaper;
  onOpen: (w: AdminRemoteWallpaper) => void;
  onContextMenu: (e: React.MouseEvent, w: AdminRemoteWallpaper) => void;
}

export const WallpaperCard = ({
  wallpaper: w,
  onOpen,
  onContextMenu,
}: WallpaperCardProps) => (
  <button
    type="button"
    onClick={() => onOpen(w)}
    onContextMenu={(e) => onContextMenu(e, w)}
    className="al-wallpaper"
  >
    <WallpaperPoster wallpaper={w} />
    <strong title={w.title ?? undefined}>{w.title || "未命名壁纸"}</strong>
    {w.author && <small title={w.author}>{w.author}</small>}
  </button>
);
