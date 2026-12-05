//! Data folder (ARCHITECTURE 8).
//!
//! The data folder holds library.db, settings.json, fonts, brushes, icons, layouts and recovery
//! files. Its location can be changed in the settings, so the chosen path itself is stored
//! outside it, in `<config dir>/bbpaint/bootstrap.json`.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const APP_DIR_NAME: &str = "bbpaint";
pub const SUBDIRS: [&str; 6] = ["fonts", "brushes", "icons", "layouts", "recovery", "backups"];

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    /// Absent means "use the default location".
    pub data_dir: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct Paths {
    pub data_dir: PathBuf,
    pub db: PathBuf,
    pub settings: PathBuf,
    pub icons: PathBuf,
}

/// %APPDATA%\bbpaint on Windows, ~/.local/share/bbpaint on Linux.
pub fn default_data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DIR_NAME)
}

/// Where bootstrap.json lives. On Windows this is the same folder as the default data folder.
pub fn bootstrap_file() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DIR_NAME)
        .join("bootstrap.json")
}

pub fn read_bootstrap(file: &Path) -> Bootstrap {
    fs::read_to_string(file)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Used when the user moves the data folder (settings, M9).
pub fn write_bootstrap(file: &Path, b: &Bootstrap) -> Result<(), String> {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(b).map_err(|e| e.to_string())?;
    write_atomic(file, text.as_bytes())
}

/// Resolves the data folder from bootstrap.json (or the default) and creates the folder tree.
pub fn prepare(bootstrap: &Path, default_dir: &Path) -> Result<Paths, String> {
    let b = read_bootstrap(bootstrap);
    let data_dir = b.data_dir.unwrap_or_else(|| default_dir.to_path_buf());
    fs::create_dir_all(&data_dir)
        .map_err(|e| format!("cannot create data folder {}: {e}", data_dir.display()))?;
    for sub in SUBDIRS {
        fs::create_dir_all(data_dir.join(sub)).map_err(|e| e.to_string())?;
    }
    Ok(Paths {
        db: data_dir.join("library.db"),
        settings: data_dir.join("settings.json"),
        icons: data_dir.join("icons"),
        data_dir,
    })
}

/// Writes to a temporary file next to the target, flushes it, then renames it over the target,
/// so a crash in the middle never leaves a half-written file (ARCHITECTURE 7).
pub fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let tmp = target.with_extension(format!(
        "{}.tmp",
        target.extension().and_then(|e| e.to_str()).unwrap_or("")
    ));
    let made = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()
    })();
    if let Err(e) = made {
        let _ = fs::remove_file(&tmp);
        // the folder may refuse new files while the file itself can still be replaced
        return fs::write(target, bytes).map_err(|_| describe_io(&e, target));
    }
    // virus scanners and file previews often hold a new file for a moment: try again for a while
    let mut last = None;
    for i in 0..10u64 {
        match fs::rename(&tmp, target) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(std::time::Duration::from_millis(20 * (i + 1)));
            }
        }
    }
    // last try: write over the file in place
    let r = fs::write(target, bytes);
    let _ = fs::remove_file(&tmp);
    r.map_err(|e| describe_io(last.as_ref().unwrap_or(&e), target))
}

/// "code|path|message", so the window can say what went wrong in plain words.
pub fn describe_io(e: &std::io::Error, path: &Path) -> String {
    use std::io::ErrorKind as K;
    let code = match (e.kind(), e.raw_os_error()) {
        (_, Some(32 | 33)) => "busy",
        (_, Some(112 | 39)) => "nospace",
        (_, Some(225 | 1920)) => "blocked",
        (K::PermissionDenied, _) => "denied",
        (K::NotFound, _) => "notfound",
        _ => "other",
    };
    format!("{code}|{}|{e}", path.display())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_location_is_used_without_bootstrap() {
        let tmp = tempfile::tempdir().unwrap();
        let def = tmp.path().join("default");
        let paths = prepare(&tmp.path().join("none.json"), &def).unwrap();
        assert_eq!(paths.data_dir, def);
        for sub in SUBDIRS {
            assert!(def.join(sub).is_dir(), "{sub} missing");
        }
        assert_eq!(paths.db, def.join("library.db"));
    }

    #[test]
    fn bootstrap_overrides_location() {
        let tmp = tempfile::tempdir().unwrap();
        let custom = tmp.path().join("내 데이터");
        let boot = tmp.path().join("cfg").join("bootstrap.json");
        write_bootstrap(&boot, &Bootstrap { data_dir: Some(custom.clone()) }).unwrap();
        let paths = prepare(&boot, &tmp.path().join("default")).unwrap();
        assert_eq!(paths.data_dir, custom);
        assert!(custom.join("icons").is_dir());
    }

    #[test]
    fn atomic_write_replaces_content() {
        let tmp = tempfile::tempdir().unwrap();
        let f = tmp.path().join("a.json");
        write_atomic(&f, b"one").unwrap();
        write_atomic(&f, b"two").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "two");
        assert!(!tmp.path().join("a.json.tmp").exists());
    }
}

/// Copies the data folder to `target`. The database is copied with VACUUM INTO, which is safe
/// while the connection is open; every other file is copied as-is.
pub fn copy_data_dir(from: &Path, target: &Path, conn: &rusqlite::Connection) -> Result<(), String> {
    if target == from {
        return Ok(());
    }
    fs::create_dir_all(target).map_err(|e| e.to_string())?;
    let db_target = target.join("library.db");
    if db_target.exists() {
        return Err("target already has a library.db".into());
    }
    conn.execute("VACUUM INTO ?1", [db_target.display().to_string()]).map_err(|e| e.to_string())?;
    fn copy_tree(src: &Path, dst: &Path) -> Result<(), String> {
        for entry in fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            let name = entry.file_name();
            if name == "library.db" || name.to_string_lossy().starts_with("library.db-") {
                continue;
            }
            let to = dst.join(&name);
            if p.is_dir() {
                fs::create_dir_all(&to).map_err(|e| e.to_string())?;
                copy_tree(&p, &to)?;
            } else {
                fs::copy(&p, &to).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }
    copy_tree(from, target)
}

#[cfg(test)]
mod copy_tests {
    use super::*;

    #[test]
    fn copies_db_and_files() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        let paths = prepare(&a.path().join("none.json"), a.path()).unwrap();
        fs::write(paths.icons.join("tool-brush.svg"), "<svg/>").unwrap();
        let conn = crate::db::open(&paths.db).unwrap();
        let dst = b.path().join("새 폴더");
        copy_data_dir(a.path(), &dst, &conn).unwrap();
        assert!(dst.join("library.db").exists());
        assert!(dst.join("icons").join("tool-brush.svg").exists());
        assert!(copy_data_dir(a.path(), &dst, &conn).is_err());
    }
}
