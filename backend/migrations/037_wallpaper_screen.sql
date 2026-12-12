-- Demand-filled, bounded to one smaller display image per wallpaper.
ALTER TABLE wallpaper_previews ADD COLUMN screen_jpeg bytea;
