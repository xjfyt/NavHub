-- Derived, replaceable thumbnails. Source key changes invalidate the cached JPEG.
CREATE TABLE wallpaper_previews (
    wallpaper_id UUID PRIMARY KEY REFERENCES remote_wallpapers(id) ON DELETE CASCADE,
    source_key TEXT NOT NULL,
    jpeg BYTEA,
    retry_after TIMESTAMPTZ
);
