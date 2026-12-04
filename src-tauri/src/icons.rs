//! User icons in <dataDir>/icons (ARCHITECTURE 11-2). A file named like a built-in icon id
//! (`tool-brush.svg`, `tool-brush.png`, `tool-brush@2x.png`) replaces that icon.

use base64::Engine;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Serialize, PartialEq)]
pub struct UserIcon {
    pub id: String,
    /// "svg" (data = SVG text) or "png" (data = data: URL)
    pub kind: String,
    pub data: String,
}

const MAX_BYTES: u64 = 512 * 1024;

pub fn list(dir: &Path) -> Vec<UserIcon> {
    let mut svg: BTreeMap<String, String> = BTreeMap::new();
    let mut png1: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut png2: BTreeMap<String, Vec<u8>> = BTreeMap::new();

    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
        if entry.metadata().map(|m| !m.is_file() || m.len() > MAX_BYTES).unwrap_or(true) {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if let Some(id) = lower.strip_suffix(".svg") {
            if let Ok(text) = fs::read_to_string(&path) {
                svg.insert(id.to_string(), text);
            }
        } else if let Some(id) = lower.strip_suffix("@2x.png") {
            if let Ok(b) = fs::read(&path) {
                png2.insert(id.to_string(), b);
            }
        } else if let Some(id) = lower.strip_suffix(".png") {
            if let Ok(b) = fs::read(&path) {
                png1.insert(id.to_string(), b);
            }
        }
    }

    let mut out: BTreeMap<String, UserIcon> = BTreeMap::new();
    // PNG first; SVG wins when both exist. @2x is preferred for sharper display.
    for (id, bytes) in png1.into_iter().chain(png2) {
        let data = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        );
        out.insert(id.clone(), UserIcon { id, kind: "png".into(), data });
    }
    for (id, text) in svg {
        out.insert(id.clone(), UserIcon { id, kind: "svg".into(), data: text });
    }
    out.into_values().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn svg_beats_png_and_2x_beats_1x() {
        let tmp = tempfile::tempdir().unwrap();
        let d = tmp.path();
        fs::write(d.join("tool-brush.svg"), "<svg/>").unwrap();
        fs::write(d.join("tool-brush.png"), [1u8]).unwrap();
        fs::write(d.join("tool-eraser.png"), [1u8]).unwrap();
        fs::write(d.join("tool-eraser@2x.png"), [2u8]).unwrap();
        fs::write(d.join("notes.txt"), "x").unwrap();
        let icons = list(d);
        assert_eq!(icons.len(), 2);
        assert_eq!(icons[0].id, "tool-brush");
        assert_eq!(icons[0].kind, "svg");
        assert_eq!(icons[1].id, "tool-eraser");
        assert_eq!(icons[1].data, "data:image/png;base64,Ag==");
    }

    #[test]
    fn missing_folder_is_empty() {
        assert!(list(Path::new("/definitely/not/here")).is_empty());
    }
}
