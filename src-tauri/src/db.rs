//! library.db (ARCHITECTURE 8): palettes, brushes, layouts, recent files, export presets, themes.
//! The schema version lives in `PRAGMA user_version`; each migration moves it up by one.

use rusqlite::Connection;
use std::path::Path;

/// Migration N takes the database from version N to N + 1.
const MIGRATIONS: &[&str] = &[
    // 0 -> 1: first schema
    r#"
    CREATE TABLE palettes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        favorite INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE palette_colors (
        palette_id TEXT NOT NULL REFERENCES palettes(id) ON DELETE CASCADE,
        idx INTEGER NOT NULL,
        rgba INTEGER NOT NULL,
        name TEXT,
        PRIMARY KEY (palette_id, idx)
    );
    CREATE TABLE brushes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        file TEXT,
        keep_color INTEGER NOT NULL DEFAULT 0,
        sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE layouts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        json TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE recent_files (
        path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        mode TEXT,
        thumb BLOB,
        opened_at INTEGER NOT NULL
    );
    CREATE TABLE export_presets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        json TEXT NOT NULL
    );
    CREATE TABLE themes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        json TEXT NOT NULL,
        builtin INTEGER NOT NULL DEFAULT 0
    );
    "#,
];

pub fn latest_version() -> i64 {
    MIGRATIONS.len() as i64
}

pub fn open(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")
        .map_err(|e| e.to_string())?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn version(conn: &Connection) -> Result<i64, String> {
    conn.query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

/// Runs every migration above the current version, each in its own transaction.
pub fn migrate(conn: &Connection) -> Result<(), String> {
    let mut v = version(conn)?;
    if v > latest_version() {
        return Err(format!(
            "library.db is version {v}, newer than this program ({}). Update the program.",
            latest_version()
        ));
    }
    while v < latest_version() {
        let sql = MIGRATIONS[v as usize];
        let next = v + 1;
        conn.execute_batch(&format!("BEGIN; {sql} PRAGMA user_version = {next}; COMMIT;"))
            .map_err(|e| {
                let _ = conn.execute_batch("ROLLBACK;");
                format!("migration {v} -> {next} failed: {e}")
            })?;
        v = next;
    }
    Ok(())
}

pub fn tables(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_database_reaches_latest_version() {
        let tmp = tempfile::tempdir().unwrap();
        let conn = open(&tmp.path().join("library.db")).unwrap();
        assert_eq!(version(&conn).unwrap(), latest_version());
        let t = tables(&conn).unwrap();
        for name in ["palettes", "palette_colors", "brushes", "layouts", "recent_files", "export_presets", "themes"] {
            assert!(t.contains(&name.to_string()), "{name} missing");
        }
    }

    #[test]
    fn opening_twice_is_harmless() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("library.db");
        drop(open(&p).unwrap());
        let conn = open(&p).unwrap();
        assert_eq!(version(&conn).unwrap(), latest_version());
    }

    #[test]
    fn newer_database_is_refused() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("library.db");
        {
            let c = Connection::open(&p).unwrap();
            c.execute_batch("PRAGMA user_version = 999;").unwrap();
        }
        assert!(open(&p).is_err());
    }

    #[test]
    fn palette_colors_follow_their_palette() {
        let tmp = tempfile::tempdir().unwrap();
        let conn = open(&tmp.path().join("library.db")).unwrap();
        conn.execute_batch(
            "INSERT INTO palettes VALUES ('p1', '물약 세트', 0, 0, 0);
             INSERT INTO palette_colors VALUES ('p1', 0, 4293018698, NULL);
             DELETE FROM palettes WHERE id = 'p1';",
        )
        .unwrap();
        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM palette_colors", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }
}
