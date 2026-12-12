import type { AdminRemoteWallpaper } from "../../../types";
import { Icon } from "../../Icon";
import { thumbnailSrc } from "./helpers";

export function WallpaperPoster({
  wallpaper: w,
  detail = false,
}: {
  wallpaper: AdminRemoteWallpaper;
  detail?: boolean;
}) {
  const original =
    w.mediaType === "image" && w.storageKey
      ? "/uploads/" + w.storageKey
      : undefined;
  const thumbnail = thumbnailSrc(w);
  const src = detail && original ? original : thumbnail;
  const fallback = detail ? thumbnail : original;
  return (
    <span className={"al-photo" + (detail ? " al-detail" : "")}>
      <Icon
        name={w.mediaType === "video" ? "play" : "image"}
        size={detail ? 48 : 28}
      />
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          loading={detail ? "eager" : "lazy"}
          decoding="async"
          onLoad={(e) => {
            e.currentTarget.dataset.loaded = "true";
          }}
          onError={(e) => {
            const image = e.currentTarget;
            if (fallback && fallback !== image.getAttribute("src"))
              image.src = fallback;
            else image.hidden = true;
          }}
        />
      )}
      {w.mediaType === "video" && <span>动态</span>}
      {w.width && w.height ? (
        <span className="al-resolution">
          {w.width} × {w.height}
        </span>
      ) : null}
    </span>
  );
}
