import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import type { RemoteWallpaperItem } from "../../types";
import { wallpaperImagePreviewUrl } from "./wallpaperPreview";

export const WallpaperGridPreview = ({
  wallpaper,
}: {
  wallpaper: RemoteWallpaperItem;
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const imageUrl = wallpaperImagePreviewUrl(wallpaper, thumbFailed);

  if (imageUrl) {
    return (
      <div
        className={
          "tw-wallpaper-thumb" +
          (wallpaper.mediaType === "video" ? " tw-wallpaper-thumb-video" : "")
        }
      >
        <img
          src={imageUrl}
          loading="lazy"
          decoding="async"
          alt=""
          aria-hidden="true"
          onError={(e) => {
            if (wallpaper.thumbnailUrl && imageUrl === wallpaper.thumbnailUrl) {
              setThumbFailed(true);
            } else {
              (e.target as HTMLImageElement).style.display = "none";
            }
          }}
        />
        {wallpaper.mediaType === "video" && (
          <span className="tw-wallpaper-play">
            <Icon name="play" size={14} />
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="tw-wallpaper-thumb tw-wallpaper-thumb-empty">
      <Icon
        name={wallpaper.mediaType === "video" ? "play" : "image"}
        size={18}
      />
    </div>
  );
};

export const WallpaperDetailPreview = ({
  wallpaper,
}: {
  wallpaper: RemoteWallpaperItem;
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const imageUrl = wallpaperImagePreviewUrl(wallpaper, thumbFailed);

  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const preview = ref.current;
    if (!preview) return;
    const onVisibilityChange = () => {
      if (document.hidden) preview.pause();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);
  if (wallpaper.mediaType === "video" && wallpaper.url) {
    return (
      <video
        ref={ref}
        className="tw-wallpaper-detail-img tw-wallpaper-detail-video"
        src={wallpaper.url}
        poster={imageUrl ?? undefined}
        muted
        controls
        loop
        playsInline
        preload={imageUrl ? "none" : "metadata"}
      />
    );
  }
  if (imageUrl) {
    return (
      <img
        className="tw-wallpaper-detail-img"
        src={imageUrl}
        alt=""
        aria-hidden="true"
        onError={() => setThumbFailed(true)}
      />
    );
  }

  return (
    <div className="tw-wallpaper-detail-img tw-wallpaper-thumb-empty">
      <Icon
        name={wallpaper.mediaType === "video" ? "play" : "image"}
        size={24}
      />
    </div>
  );
};
