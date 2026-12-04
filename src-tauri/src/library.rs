//! library.db access: palettes, layouts, themes, recent files (ARCHITECTURE 8).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ---------- palettes ----------

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Palette {
    pub id: String,
    pub name: String,
    pub favorite: bool,
    /// 0xRRGGBBAA
    pub colors: Vec<u32>,
}

pub fn palette_list(conn: &Connection) -> Result<Vec<Palette>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, favorite FROM palettes ORDER BY favorite DESC, name COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let heads = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? != 0)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for (id, name, favorite) in heads {
        let colors = palette_colors(conn, &id)?;
        out.push(Palette { id, name, favorite, colors });
    }
    Ok(out)
}

fn palette_colors(conn: &Connection, id: &str) -> Result<Vec<u32>, String> {
    let mut stmt = conn
        .prepare("SELECT rgba FROM palette_colors WHERE palette_id = ?1 ORDER BY idx")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([id], |r| r.get::<_, i64>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows.into_iter().map(|v| v as u32).collect())
}

/// Creates or replaces a palette and its colours in one transaction, so the order is never half-written.
pub fn palette_save(conn: &mut Connection, p: &Palette) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = now_ms();
    tx.execute(
        "INSERT INTO palettes (id, name, favorite, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, favorite = excluded.favorite, updated_at = excluded.updated_at",
        params![p.id, p.name, p.favorite as i64, now],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM palette_colors WHERE palette_id = ?1", [&p.id]).map_err(|e| e.to_string())?;
    for (i, c) in p.colors.iter().enumerate() {
        tx.execute(
            "INSERT INTO palette_colors (palette_id, idx, rgba, name) VALUES (?1, ?2, ?3, NULL)",
            params![p.id, i as i64, *c as i64],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

pub fn palette_delete(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM palettes WHERE id = ?1", [id]).map(|_| ()).map_err(|e| e.to_string())
}

// ---------- layouts and themes (JSON blobs) ----------

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NamedJson {
    pub id: String,
    pub name: String,
    pub json: String,
}

pub fn json_list(conn: &Connection, table: &str) -> Result<Vec<NamedJson>, String> {
    let sql = format!("SELECT id, name, json FROM {table} ORDER BY name COLLATE NOCASE");
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(NamedJson { id: r.get(0)?, name: r.get(1)?, json: r.get(2)? }))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn json_save(conn: &Connection, table: &str, item: &NamedJson) -> Result<(), String> {
    let sql = format!(
        "INSERT INTO {table} (id, name, json) VALUES (?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, json = excluded.json"
    );
    conn.execute(&sql, params![item.id, item.name, item.json]).map(|_| ()).map_err(|e| e.to_string())
}

pub fn json_delete(conn: &Connection, table: &str, id: &str) -> Result<(), String> {
    let sql = format!("DELETE FROM {table} WHERE id = ?1");
    conn.execute(&sql, [id]).map(|_| ()).map_err(|e| e.to_string())
}

pub fn json_table(kind: &str) -> Result<&'static str, String> {
    match kind {
        "layouts" => Ok("layouts"),
        "themes" => Ok("themes"),
        "export_presets" => Ok("export_presets"),
        _ => Err("unknown table".into()),
    }
}

// ---------- recent files ----------

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Recent {
    pub path: String,
    pub name: String,
    pub width: i64,
    pub height: i64,
    pub mode: String,
    /// data: URL of a small PNG
    pub thumb: Option<String>,
    pub opened_at: i64,
}

pub fn recent_list(conn: &Connection, limit: i64) -> Result<Vec<Recent>, String> {
    let mut stmt = conn
        .prepare("SELECT path, name, width, height, mode, thumb, opened_at FROM recent_files ORDER BY opened_at DESC LIMIT ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([limit], |r| {
            let thumb: Option<Vec<u8>> = r.get(5)?;
            Ok(Recent {
                path: r.get(0)?,
                name: r.get(1)?,
                width: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                height: r.get::<_, Option<i64>>(3)?.unwrap_or(0),
                mode: r.get::<_, Option<String>>(4)?.unwrap_or_else(|| "image".into()),
                thumb: thumb.map(|b| String::from_utf8_lossy(&b).into_owned()),
                opened_at: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

pub fn recent_add(conn: &Connection, r: &Recent) -> Result<(), String> {
    conn.execute(
        "INSERT INTO recent_files (path, name, width, height, mode, thumb, opened_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(path) DO UPDATE SET name = excluded.name, width = excluded.width, height = excluded.height,
           mode = excluded.mode, thumb = excluded.thumb, opened_at = excluded.opened_at",
        params![r.path, r.name, r.width, r.height, r.mode, r.thumb.as_ref().map(|s| s.as_bytes().to_vec()), now_ms()],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())?;
    // keep the list short
    conn.execute(
        "DELETE FROM recent_files WHERE path NOT IN (SELECT path FROM recent_files ORDER BY opened_at DESC LIMIT 30)",
        [],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

pub fn recent_remove(conn: &Connection, path: &str) -> Result<(), String> {
    conn.execute("DELETE FROM recent_files WHERE path = ?1", [path]).map(|_| ()).map_err(|e| e.to_string())
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn palette_exists(conn: &Connection, id: &str) -> Result<bool, String> {
    conn.query_row("SELECT 1 FROM palettes WHERE id = ?1", [id], |_| Ok(()))
        .optional()
        .map(|o| o.is_some())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Connection) {
        let tmp = tempfile::tempdir().unwrap();
        let c = crate::db::open(&tmp.path().join("library.db")).unwrap();
        (tmp, c)
    }

    #[test]
    fn palette_keeps_its_order_after_reordering() {
        let (_t, mut c) = db();
        let mut p = Palette { id: "p1".into(), name: "물약 세트".into(), favorite: false, colors: vec![1, 2, 3] };
        palette_save(&mut c, &p).unwrap();
        p.colors = vec![3, 1, 2, 4];
        palette_save(&mut c, &p).unwrap();
        let list = palette_list(&c).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].colors, vec![3, 1, 2, 4]);
        assert!(palette_exists(&c, "p1").unwrap());
        palette_delete(&c, "p1").unwrap();
        assert!(palette_list(&c).unwrap().is_empty());
    }

    #[test]
    fn colors_with_high_bit_survive() {
        let (_t, mut c) = db();
        let p = Palette { id: "w".into(), name: "white".into(), favorite: true, colors: vec![0xFFFFFFFF, 0xE2364AFF] };
        palette_save(&mut c, &p).unwrap();
        assert_eq!(palette_list(&c).unwrap()[0].colors, vec![0xFFFFFFFF, 0xE2364AFF]);
    }

    #[test]
    fn recent_files_upsert_and_order() {
        let (_t, c) = db();
        for (i, path) in ["a.bbp", "b.bbp", "a.bbp"].iter().enumerate() {
            recent_add(&c, &Recent { path: path.to_string(), name: format!("n{i}"), width: 16, height: 16, mode: "image".into(), thumb: None, opened_at: 0 }).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        let list = recent_list(&c, 10).unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].path, "a.bbp");
        assert_eq!(list[0].name, "n2");
    }

    #[test]
    fn layouts_are_stored_as_json() {
        let (_t, c) = db();
        let t = json_table("layouts").unwrap();
        json_save(&c, t, &NamedJson { id: "l1".into(), name: "내 배치".into(), json: "{}".into() }).unwrap();
        assert_eq!(json_list(&c, t).unwrap()[0].name, "내 배치");
        json_delete(&c, t, "l1").unwrap();
        assert!(json_table("drop table").is_err());
    }
}
