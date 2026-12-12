use crate::models::wallpaper::RemoteWallpaper;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListWallpapersQuery {
    pub source_id: Option<Uuid>,
    pub search: Option<String>,
    pub media_type: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminWallpaperListResponse {
    pub items: Vec<RemoteWallpaper>,
    pub total: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateWallpaperReq {
    pub title: Option<String>,
}
