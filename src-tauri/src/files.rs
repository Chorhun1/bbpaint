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
    if path.is_relative() {
        return Err(format!("relative|{}|no folder", path.display()));
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| crate::datadir::describe_io(&e, parent))?;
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
    out.sort_by_key(|f| std::cmp::Reverse(f.modified_ms));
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

// ---------- backups ----------

/// Folder for one project's backups: file stem + a short hash of the full path, so two
/// projects with the same name in different folders do not mix.
pub fn backup_dir(root: &Path, original: &Path) -> PathBuf {
    let stem: String = original
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("project")
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(40)
        .collect();
    let mut h: u32 = 0x811c9dc5;
    for b in original.display().to_string().bytes() {
        h ^= b as u32;
        h = h.wrapping_mul(0x01000193);
    }
    root.join(format!("{stem}-{h:08x}"))
}

/// Copies the file that is about to be overwritten into the backup folder and keeps the newest `keep`.
pub fn backup_before_save(root: &Path, original: &Path, keep: usize) -> Result<bool, String> {
    if !original.exists() {
        return Ok(false);
    }
    let dir = backup_dir(root, original);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    fs::copy(original, dir.join(format!("{ms}.bbp"))).map_err(|e| e.to_string())?;
    let mut list = backup_list(root, original);
    while list.len() > keep.max(1) {
        if let Some(old) = list.pop() {
            let _ = fs::remove_file(old.path);
        }
    }
    Ok(true)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub path: String,
    pub saved_ms: u64,
    pub size: u64,
}

/// Newest first.
pub fn backup_list(root: &Path, original: &Path) -> Vec<BackupFile> {
    let Ok(entries) = fs::read_dir(backup_dir(root, original)) else { return Vec::new() };
    let mut out: Vec<BackupFile> = entries
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let ms: u64 = p.file_stem()?.to_str()?.parse().ok()?;
            Some(BackupFile { size: stat(&p).size, saved_ms: ms, path: p.display().to_string() })
        })
        .collect();
    out.sort_by_key(|f| std::cmp::Reverse(f.saved_ms));
    out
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
    fn backups_keep_the_newest() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("backups");
        let f = tmp.path().join("물약.bbp");
        assert!(!backup_before_save(&root, &f, 3).unwrap());
        for i in 0..5 {
            fs::write(&f, format!("v{i}")).unwrap();
            assert!(backup_before_save(&root, &f, 3).unwrap());
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        let list = backup_list(&root, &f);
        assert_eq!(list.len(), 3);
        assert_eq!(fs::read_to_string(&list[0].path).unwrap(), "v4");
    }

    #[test]
    fn recovery_ids_are_restricted() {
        assert!(safe_id("doc_abc-1").is_ok());
        assert!(safe_id("../x").is_err());
        assert!(safe_id("").is_err());
    }
}
