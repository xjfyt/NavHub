//! Generate small previews off the Tokio executor. A separate table keeps original
//! objects intact, and a changed source key invalidates the derived bytes.
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::header,
    response::{IntoResponse, Response},
};
use bytes::Bytes;
use image::{codecs::jpeg::JpegEncoder, ImageReader, Limits};
use std::{io::Cursor, sync::Arc};
use tokio::sync::Semaphore;
use uuid::Uuid;

const MAX_SOURCE_BYTES: i64 = 24 * 1024 * 1024;
// Coalesce concurrent misses for a given wallpaper without an unbounded map.
static IN_FLIGHT: [Semaphore; 64] = [const { Semaphore::const_new(1) }; 64];
// The source, decoded pixels and resize buffers coexist. Keep just one job
// resident even if the HTTP request that launched it has been cancelled.
static DECODERS: Semaphore = Semaphore::const_new(1);

fn fits_preview_budget(w: u32, h: u32) -> bool {
    w > 0 && h > 0 && w <= 10000 && h <= 10000 && u64::from(w) * u64::from(h) <= 18_000_000
}

fn make_preview(data: Bytes, screen: bool) -> AppResult<(Vec<u8>, Option<Vec<u8>>)> {
    let (width, height) = ImageReader::new(Cursor::new(&data))
        .with_guessed_format()?
        .into_dimensions()
        .map_err(|_| AppError::Unavailable("unsupported_wallpaper"))?;
    if !fits_preview_budget(width, height) {
        return Err(AppError::Unavailable("wallpaper_too_large"));
    }
    let mut reader = ImageReader::new(Cursor::new(data)).with_guessed_format()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(10000);
    limits.max_image_height = Some(10000);
    limits.max_alloc = Some(80 * 1024 * 1024);
    reader.limits(limits);
    let image = reader
        .decode()
        .map_err(|_| AppError::Unavailable("unsupported_wallpaper"))?;
    let encode = |width: u32, height: u32, quality| -> AppResult<Vec<u8>> {
        let resized = if image.width() <= width && image.height() <= height {
            image.to_rgb8()
        } else {
            image.thumbnail(width, height).into_rgb8()
        };
        let mut output = Vec::new();
        JpegEncoder::new_with_quality(&mut output, quality)
            .encode_image(&resized)
            .map_err(|_| AppError::Unavailable("preview_encode_failed"))?;
        Ok(output)
    };
    Ok((
        encode(480, 360, 74)?,
        if screen {
            Some(encode(1920, 1920, 86)?)
        } else {
            None
        },
    ))
}

#[derive(sqlx::FromRow)]
struct Source {
    source_key: String,
    jpeg: Option<Vec<u8>>,
    retry: bool,
}

async fn lookup(state: &AppState, id: Uuid, screen: bool) -> AppResult<Source> {
    sqlx::query_as(
        "SELECT w.storage_key AS source_key, CASE WHEN $3 THEN p.screen_jpeg ELSE p.jpeg END AS jpeg,
              (p.retry_after IS NULL OR p.retry_after <= now()) AS retry
         FROM remote_wallpapers w LEFT JOIN wallpaper_previews p
         ON w.id=p.wallpaper_id AND p.source_key=w.storage_key
         WHERE w.id=$1 AND w.is_active AND w.media_type='image'
         AND w.storage_key IS NOT NULL AND (w.expires_at IS NULL OR w.expires_at > now())
         AND COALESCE(w.file_size_bytes,0) <= $2",
    )
    .bind(id)
    .bind(MAX_SOURCE_BYTES).bind(screen)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(AppError::NotFound)
}

async fn get_or_create(state: &AppState, id: Uuid, screen: bool) -> AppResult<Vec<u8>> {
    let source = lookup(state, id, screen).await?;
    if let Some(jpeg) = source.jpeg {
        return Ok(jpeg);
    }
    if !source.retry {
        return Err(AppError::NotFound);
    }
    let _in_flight = IN_FLIGHT[id.as_bytes()[15] as usize % IN_FLIGHT.len()]
        .acquire()
        .await
        .map_err(|_| AppError::Unavailable("preview_busy"))?;
    let permit = DECODERS
        .acquire()
        .await
        .map_err(|_| AppError::Unavailable("preview_busy"))?;
    // Other callers can have completed while waiting on the decoder limit.
    let source = lookup(state, id, screen).await?;
    if let Some(jpeg) = source.jpeg {
        return Ok(jpeg);
    }
    if !source.retry {
        return Err(AppError::NotFound);
    }
    let source_bytes = state
        .storage
        .get_preview_source(&source.source_key, MAX_SOURCE_BYTES)
        .await;
    let result = match source_bytes {
        Ok(bytes) => tokio::task::spawn_blocking(move || {
            let _permit = permit;
            make_preview(bytes, screen)
        })
        .await
        .map_err(|_| AppError::Unavailable("preview_failed"))?,
        Err(error) => Err(error),
    };
    sqlx::query(
        "INSERT INTO wallpaper_previews(wallpaper_id, source_key, jpeg, retry_after,screen_jpeg)
         SELECT id,storage_key,$3, CASE WHEN $3::bytea IS NULL THEN now()+interval '1 hour' END,$4
         FROM remote_wallpapers WHERE id=$1 AND storage_key=$2
         ON CONFLICT (wallpaper_id) DO UPDATE SET source_key=EXCLUDED.source_key,
         jpeg=CASE WHEN wallpaper_previews.source_key=EXCLUDED.source_key
           THEN COALESCE(EXCLUDED.jpeg,wallpaper_previews.jpeg) ELSE EXCLUDED.jpeg END,
         retry_after=EXCLUDED.retry_after,
         screen_jpeg=CASE WHEN wallpaper_previews.source_key=EXCLUDED.source_key
           THEN COALESCE(EXCLUDED.screen_jpeg,wallpaper_previews.screen_jpeg) ELSE EXCLUDED.screen_jpeg END",
    )
    .bind(id)
    .bind(source.source_key)
    .bind(result.as_ref().ok().map(|p|&p.0)).bind(result.as_ref().ok().and_then(|p|p.1.as_ref()))
    .execute(&state.pg)
    .await?;
    result.map(|(thumbnail, display)| display.unwrap_or(thumbnail))
}
#[derive(serde::Deserialize)]
pub struct PreviewQuery {
    size: Option<String>,
}

pub async fn preview(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Query(q): Query<PreviewQuery>,
) -> AppResult<Response> {
    let jpeg = get_or_create(&state, id, q.size.as_deref() == Some("screen")).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "private, max-age=86400"),
        ],
        jpeg,
    )
        .into_response())
}

pub(crate) async fn warm_batch(state: &AppState) -> AppResult<()> {
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT w.id FROM remote_wallpapers w LEFT JOIN wallpaper_previews p
         ON w.id=p.wallpaper_id AND p.source_key=w.storage_key
         WHERE w.is_active AND w.media_type='image' AND w.storage_key IS NOT NULL
         AND (w.thumbnail_key IS NULL OR w.thumbnail_key=w.storage_key)
         AND (w.expires_at IS NULL OR w.expires_at > now()) AND COALESCE(w.file_size_bytes,0) <= $1
         AND (p.wallpaper_id IS NULL OR (p.jpeg IS NULL AND p.retry_after <= now()))
         ORDER BY w.fetched_at DESC LIMIT 4",
    )
    .bind(MAX_SOURCE_BYTES)
    .fetch_all(&state.pg)
    .await?;
    for id in ids {
        if let Err(error) = get_or_create(state, id, false).await {
            tracing::debug!(%id, %error, "preview unavailable");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_aspect_ratio_and_produces_small_jpeg() {
        let mut png = Cursor::new(Vec::new());
        image::RgbImage::new(960, 540)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        let (out, display) = make_preview(png.into_inner().into(), true).unwrap();
        let display = image::load_from_memory(&display.unwrap()).unwrap();
        assert_eq!((display.width(), display.height()), (960, 540));
        assert_eq!(image::guess_format(&out).unwrap(), image::ImageFormat::Jpeg);
        let img = image::load_from_memory(&out).unwrap();
        assert_eq!((img.width(), img.height()), (480, 270));
        assert!(out.len() < 32000);
    }
    #[test]
    fn preview_budget_accounts_for_area_and_extreme_aspects() {
        assert!(fits_preview_budget(5120, 2880));
        assert!(!fits_preview_budget(7680, 4320));
        assert!(!fits_preview_budget(u32::MAX, u32::MAX));
        assert!(!fits_preview_budget(10001, 1));
    }
    #[test]
    fn invalid_input_is_rejected() {
        assert!(make_preview(Bytes::from_static(b"broken"), false).is_err());
    }
}
