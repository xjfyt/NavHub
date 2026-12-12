//! Read one bounded, recent, regular JSON file with no follow-up commands.
use serde_json::Value;
use std::{fs, io::Read, path::Path, time::Duration};

pub fn read(path: &Path, limit: u64, max_age: Duration) -> Option<Value> {
    if !path.is_absolute() || !fs::symlink_metadata(path).ok()?.is_file() {
        return None;
    }
    let file = fs::File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > limit || meta.modified().ok()?.elapsed().ok()? > max_age {
        return None;
    }
    let mut raw = Vec::new();
    file.take(limit + 1).read_to_end(&mut raw).ok()?;
    if raw.len() as u64 > limit {
        return None;
    }
    serde_json::from_slice(&raw).ok()
}
