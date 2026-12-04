//! File reading and writing for projects, images and palettes (ARCHITECTURE 7, 9).
//! Bytes travel as raw IPC bodies, not JSON arrays, so large files stay fast.

use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};

use crate::datadir::write_atomic;

/// The target path is sent in a header, base64url-encoded so non-ASCII (Korean) paths survive.
pub fn decode_path_header(value: &str) -> Result<PathBuf, String> {
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(value.trim_end_matches('='))
        .map_err(|e| format!("bad path header: {e}"))?;
    let s = String::from_utf8(bytes).map_err(|e| e.to_string())?;
    Ok(PathBuf::from(s))
}

pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("{}: {e}", path.display()))
}

pub fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    write_atomic(path, bytes)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub modified_ms: u64,
    pub size: u64,
}

pub fn stat(path: &Path) -> FileStat {
    match fs::metadata(path) {
        Ok(m) => FileStat {
            exists: true,
            size: m.len(),
            modified_ms: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
        },
        Err(_) => FileStat { exists: false, size: 0, modified_ms: 0 },
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryFile {
    pub id: String,
    pub path: String,
    pub modified_ms: u64,
}

pub fn recovery_list(dir: &Path) -> Vec<RecoveryFile> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<RecoveryFile> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let name = p.file_name()?.to_str()?.to_string();
            let id = name.strip_suffix(".bbp")?.to_string();
            Some(RecoveryFile { id, modified_ms: stat(&p).modified_ms, path: p.display().to_string() })
        })
        .collect();
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    out
}

/// Only plain ids are allowed so a recovery id can never point outside the recovery folder.
pub fn safe_id(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        Ok(id)
    } else {
        Err("bad id".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn korean_path_header_round_trips() {
        let p = "C:\\Users\\초련\\그림\\물약.bbp";
        let enc = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(p.as_bytes());
        assert_eq!(decode_path_header(&enc).unwrap(), PathBuf::from(p));
    }

    #[test]
    fn write_then_read() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("하위").join("a.bbp");
        write(&p, b"abc").unwrap();
        assert_eq!(read(&p).unwrap(), b"abc");
        assert!(stat(&p).exists);
    }

    #[test]
    fn recovery_ids_are_restricted() {
        assert!(safe_id("doc_abc-1").is_ok());
        assert!(safe_id("../x").is_err());
        assert!(safe_id("").is_err());
    }
}
