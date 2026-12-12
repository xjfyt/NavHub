use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct Icon {
    pub id: Uuid,
    pub group_id: Uuid,
    pub name: String,
    pub url: Option<String>,
    pub sub: Option<String>,
    pub title: Option<String>,
    pub cta: Option<String>,
    pub size: String,
    pub letter: Option<String>,
    pub color: i32,
    pub image_url: Option<String>,
    pub image_style: String,
    pub image_radius: String,
    pub is_folder: bool,
    pub iframe_preview: bool,
    pub sort_order: i32,
    pub grid_x: Option<i32>,
    pub grid_y: Option<i32>,
    pub font_size: String,
    pub text_align: String,
    #[serde(
        serialize_with = "serialize_timestamp",
        deserialize_with = "time::serde::rfc3339::deserialize"
    )]
    pub created_at: OffsetDateTime,
    #[serde(
        serialize_with = "serialize_timestamp",
        deserialize_with = "time::serde::rfc3339::deserialize"
    )]
    pub updated_at: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct FolderItem {
    pub id: Uuid,
    pub folder_icon_id: Uuid,
    pub name: String,
    pub letter: Option<String>,
    pub color: i32,
    pub url: Option<String>,
    pub image_url: Option<String>,
    pub image_style: String,
    pub image_radius: String,
    pub sort_order: i32,
    pub sub: Option<String>,
    pub title: Option<String>,
    pub cta: Option<String>,
    pub size: String,
    pub font_size: String,
    pub text_align: String,
    pub iframe_preview: bool,
    #[serde(
        serialize_with = "serialize_timestamp",
        deserialize_with = "time::serde::rfc3339::deserialize"
    )]
    pub created_at: OffsetDateTime,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IconView {
    pub id: Uuid,
    pub group_id: Uuid,
    pub name: String,
    pub url: Option<String>,
    pub sub: Option<String>,
    pub title: Option<String>,
    pub cta: Option<String>,
    pub size: String,
    pub letter: Option<String>,
    pub color: i32,
    pub image_url: Option<String>,
    pub image_style: String,
    pub image_radius: String,
    pub is_folder: bool,
    pub iframe_preview: bool,
    pub sort_order: i32,
    pub grid_x: Option<i32>,
    pub grid_y: Option<i32>,
    pub font_size: String,
    pub text_align: String,
    pub folder_items: Vec<FolderItemView>,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderItemView {
    pub id: Uuid,
    pub name: String,
    pub letter: Option<String>,
    pub color: i32,
    pub url: Option<String>,
    pub image_url: Option<String>,
    pub image_style: String,
    pub image_radius: String,
    pub sort_order: i32,
    pub sub: Option<String>,
    pub title: Option<String>,
    pub cta: Option<String>,
    pub size: String,
    pub font_size: String,
    pub text_align: String,
    pub iframe_preview: bool,
}

impl From<FolderItem> for FolderItemView {
    fn from(f: FolderItem) -> Self {
        Self {
            id: f.id,
            name: f.name,
            letter: f.letter,
            color: f.color,
            url: f.url,
            image_url: f.image_url,
            image_style: f.image_style,
            image_radius: f.image_radius,
            sort_order: f.sort_order,
            sub: f.sub,
            title: f.title,
            cta: f.cta,
            size: f.size,
            font_size: f.font_size,
            text_align: f.text_align,
            iframe_preview: f.iframe_preview,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconCreate {
    pub group_id: Uuid,
    pub name: String,
    pub url: Option<String>,
    pub sub: Option<String>,
    pub title: Option<String>,
    pub cta: Option<String>,
    #[serde(default = "default_size")]
    pub size: String,
    pub letter: Option<String>,
    #[serde(default)]
    pub color: i32,
    pub image_url: Option<String>,
    #[serde(default = "default_image_style")]
    pub image_style: String,
    #[serde(default = "default_image_radius")]
    pub image_radius: String,
    #[serde(default)]
    pub is_folder: bool,
    #[serde(default)]
    pub iframe_preview: bool,
    #[serde(default = "default_font_size")]
    pub font_size: String,
    #[serde(default = "default_text_align")]
    pub text_align: String,
}

fn default_size() -> String {
    "sq".into()
}

fn default_image_style() -> String {
    "plain".into()
}

fn default_image_radius() -> String {
    "rounded".into()
}

fn default_font_size() -> String {
    "md".into()
}

fn default_text_align() -> String {
    "center".into()
}

// Missing fields keep their old value. Explicit null clears nullable fields,
// e.g. when switching a tile from an image back to a letter.
fn nullable_text<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconUpdate {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub url: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub sub: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub title: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub cta: Option<Option<String>>,
    pub size: Option<String>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub letter: Option<Option<String>>,
    pub color: Option<i32>,
    #[serde(default, deserialize_with = "nullable_text")]
    pub image_url: Option<Option<String>>,
    pub image_style: Option<String>,
    pub image_radius: Option<String>,
    pub iframe_preview: Option<bool>,
    pub group_id: Option<Uuid>,
    pub font_size: Option<String>,
    pub text_align: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconReorderRequest {
    pub group_id: Uuid,
    pub order: Vec<Uuid>,
}

// Layout undo fingerprints include serialized icon timestamps. Preserve the
// previous RFC 3339 fractional widths (0, 3, 6 or 9 digits) across upgrades.
fn serialize_timestamp<S: serde::Serializer>(
    dt: &OffsetDateTime,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    use time::format_description::well_known::Rfc3339;
    let mut text = dt
        .to_offset(time::UtcOffset::UTC)
        .format(&Rfc3339)
        .map_err(serde::ser::Error::custom)?;
    if let Some(dot) = text.find('.') {
        let digits = text.len() - dot - 2;
        text.insert_str(text.len() - 1, &"00"[..(3 - digits % 3) % 3]);
    }
    serializer.serialize_str(&text)
}

#[cfg(test)]
mod timestamp_tests {
    use super::*;
    #[test]
    fn preserves_legacy_undo_hash_inputs() {
        #[derive(Serialize, Deserialize)]
        struct Timestamp(
            #[serde(
                serialize_with = "serialize_timestamp",
                deserialize_with = "time::serde::rfc3339::deserialize"
            )]
            OffsetDateTime,
        );
        for fraction in [
            "",
            ".100",
            ".120",
            ".123",
            ".123400",
            ".123450",
            ".123456",
            ".123456700",
        ] {
            let json = format!(r#""2025-01-02T12:34:56{fraction}Z""#);
            let value: Timestamp = serde_json::from_str(&json).unwrap();
            assert_eq!(serde_json::to_string(&value).unwrap(), json);
        }
    }
}
