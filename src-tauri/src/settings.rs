//! settings.json: user settings as a JSON object, merged over defaults.

use crate::datadir::write_atomic;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::Path;

pub fn defaults() -> Value {
    json!({
        "language": "ko",
        "theme": "dark",
        "uiScale": 1.0,
        "autosaveMinutes": 3,
        "confirmOnExit": true,
        "startScreen": "home",
        "wheel": "zoom",
        "ffmpegPath": null
    })
}

/// Reads settings.json; unknown or broken files fall back to defaults so the app always starts.
pub fn load(path: &Path) -> Value {
    let mut merged = defaults();
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(Value::Object(saved)) = serde_json::from_str::<Value>(&text) {
            merge(&mut merged, &Value::Object(saved));
        }
    }
    merged
}

/// Applies a partial update and saves the whole object.
pub fn update(path: &Path, patch: &Value) -> Result<Value, String> {
    let mut current = load(path);
    merge(&mut current, patch);
    let text = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
    write_atomic(path, text.as_bytes())?;
    Ok(current)
}

fn merge(base: &mut Value, patch: &Value) {
    match (base, patch) {
        (Value::Object(b), Value::Object(p)) => {
            for (k, v) in p {
                merge(b.entry(k.clone()).or_insert(Value::Null), v);
            }
        }
        (b, p) => *b = p.clone(),
    }
}

#[allow(dead_code)]
pub fn as_object(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_gives_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(load(&tmp.path().join("settings.json")), defaults());
    }

    #[test]
    fn update_merges_and_persists() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("settings.json");
        update(&p, &json!({ "theme": "light" })).unwrap();
        let v = load(&p);
        assert_eq!(v["theme"], "light");
        assert_eq!(v["autosaveMinutes"], 3);
    }

    #[test]
    fn broken_file_falls_back_to_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("settings.json");
        fs::write(&p, "{ not json").unwrap();
        assert_eq!(load(&p), defaults());
    }
}
