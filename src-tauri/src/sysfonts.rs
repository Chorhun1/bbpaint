//! Installed fonts for the text tool. Reads only the name table of each font file in the
//! system and per-user font folders, so the web view never has to ask for font permission.

use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct SysFont {
    /// Family name to use in CSS (English when the font has one).
    pub family: String,
    /// Name to show in the list (Korean when the font has one).
    pub label: String,
}

fn font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        let win = std::env::var_os("WINDIR").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Windows"));
        dirs.push(win.join("Fonts"));
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local).join("Microsoft").join("Windows").join("Fonts"));
        }
    } else if cfg!(target_os = "macos") {
        dirs.push(PathBuf::from("/System/Library/Fonts"));
        dirs.push(PathBuf::from("/Library/Fonts"));
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join("Library/Fonts"));
        }
    } else {
        dirs.push(PathBuf::from("/usr/share/fonts"));
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join(".local/share/fonts"));
        }
    }
    dirs
}

fn read_at(f: &mut File, pos: u64, len: usize) -> Option<Vec<u8>> {
    f.seek(SeekFrom::Start(pos)).ok()?;
    let mut buf = vec![0u8; len];
    f.read_exact(&mut buf).ok()?;
    Some(buf)
}

fn u16_at(b: &[u8], o: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(o)?, *b.get(o + 1)?]))
}
fn u32_at(b: &[u8], o: usize) -> Option<u32> {
    Some(u32::from_be_bytes([*b.get(o)?, *b.get(o + 1)?, *b.get(o + 2)?, *b.get(o + 3)?]))
}

/// Family names (english, korean) of the font starting at `start` in the file.
fn names_at(f: &mut File, start: u64) -> Option<(Option<String>, Option<String>)> {
    let head = read_at(f, start, 12)?;
    let tables = u16_at(&head, 4)? as usize;
    if tables == 0 || tables > 200 {
        return None;
    }
    let dir = read_at(f, start + 12, tables * 16)?;
    let (mut off, mut len) = (0u32, 0u32);
    for i in 0..tables {
        if &dir[i * 16..i * 16 + 4] == b"name" {
            off = u32_at(&dir, i * 16 + 8)?;
            len = u32_at(&dir, i * 16 + 12)?;
        }
    }
    if off == 0 || len == 0 || len > 4 << 20 {
        return None;
    }
    // "name" table offsets are from the start of the file, also inside collections
    let t = read_at(f, off as u64, len as usize)?;
    let count = u16_at(&t, 2)? as usize;
    let strings = u16_at(&t, 4)? as usize;
    // (priority, value): typographic family (16) beats family (1)
    let mut en: Option<(u8, String)> = None;
    let mut ko: Option<(u8, String)> = None;
    for i in 0..count {
        let r = 6 + i * 12;
        let (platform, lang, id) = (u16_at(&t, r)?, u16_at(&t, r + 4)?, u16_at(&t, r + 6)?);
        if id != 1 && id != 16 {
            continue;
        }
        let (slen, soff) = (u16_at(&t, r + 8)? as usize, u16_at(&t, r + 10)? as usize);
        let raw = t.get(strings + soff..strings + soff + slen)?;
        let text = if platform == 3 || platform == 0 {
            let units: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            String::from_utf16_lossy(&units)
        } else if platform == 1 && lang == 0 {
            raw.iter().map(|&c| c as char).collect()
        } else {
            continue;
        };
        let text = text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let pri = if id == 16 { 2 } else { 1 };
        let slot = if platform == 3 && lang == 0x0412 {
            &mut ko
        } else if (platform == 3 && lang == 0x0409) || platform == 1 || (platform == 0 && en.is_none()) {
            &mut en
        } else {
            continue;
        };
        if slot.as_ref().map_or(true, |(p, _)| pri > *p) {
            *slot = Some((pri, text));
        }
    }
    Some((en.map(|x| x.1), ko.map(|x| x.1)))
}

/// Every font family inside one file (collections hold several).
pub fn families_in(path: &Path) -> Vec<SysFont> {
    let Ok(mut f) = File::open(path) else { return Vec::new() };
    let Some(head) = read_at(&mut f, 0, 12) else { return Vec::new() };
    let starts: Vec<u64> = if &head[0..4] == b"ttcf" {
        let n = u32_at(&head, 8).unwrap_or(0).min(64) as usize;
        read_at(&mut f, 12, n * 4).map(|b| (0..n).filter_map(|i| u32_at(&b, i * 4).map(u64::from)).collect()).unwrap_or_default()
    } else {
        vec![0]
    };
    let mut out = Vec::new();
    for s in starts {
        if let Some((en, ko)) = names_at(&mut f, s) {
            let family = match en.clone().or_else(|| ko.clone()) {
                Some(x) => x,
                None => continue,
            };
            // fonts whose names start with '@' are vertical-writing copies
            if family.starts_with('@') {
                continue;
            }
            out.push(SysFont { label: ko.unwrap_or_else(|| family.clone()), family });
        }
    }
    out
}

fn walk(dir: &Path, depth: u32, files: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if depth < 3 {
                walk(&p, depth + 1, files);
            }
        } else if matches!(p.extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).as_deref(), Some("ttf" | "otf" | "ttc" | "otc")) {
            files.push(p);
        }
    }
}

/// Installed font families, sorted by the shown name, without duplicates.
pub fn list() -> Vec<SysFont> {
    let mut files = Vec::new();
    for d in font_dirs() {
        walk(&d, 0, &mut files);
    }
    let mut by_family: BTreeMap<String, SysFont> = BTreeMap::new();
    for p in files {
        for f in families_in(&p) {
            by_family.entry(f.family.clone()).or_insert(f);
        }
    }
    let mut out: Vec<SysFont> = by_family.into_values().collect();
    out.sort_by_cached_key(|f| f.label.to_lowercase());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal font file holding only a name table with an English and a Korean family name.
    fn fake_font(en: &str, ko: &str) -> Vec<u8> {
        let utf16 = |s: &str| s.encode_utf16().flat_map(|u| u.to_be_bytes()).collect::<Vec<u8>>();
        let (e, k) = (utf16(en), utf16(ko));
        let mut name = Vec::new();
        name.extend(0u16.to_be_bytes()); // format
        name.extend(2u16.to_be_bytes()); // count
        name.extend((6u16 + 24).to_be_bytes()); // string offset
        for (lang, len, off) in [(0x0409u16, e.len() as u16, 0u16), (0x0412, k.len() as u16, e.len() as u16)] {
            for v in [3u16, 1, lang, 1, len, off] {
                name.extend(v.to_be_bytes());
            }
        }
        name.extend(&e);
        name.extend(&k);
        let mut f = Vec::new();
        f.extend(0x0001_0000u32.to_be_bytes());
        f.extend(1u16.to_be_bytes());
        f.extend([0u8; 6]);
        f.extend(b"name");
        f.extend(0u32.to_be_bytes());
        f.extend(28u32.to_be_bytes());
        f.extend((name.len() as u32).to_be_bytes());
        f.extend(name);
        f
    }

    #[test]
    fn reads_english_and_korean_family_names() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.ttf");
        std::fs::write(&p, fake_font("Malgun Gothic", "맑은 고딕")).unwrap();
        assert_eq!(families_in(&p), vec![SysFont { family: "Malgun Gothic".into(), label: "맑은 고딕".into() }]);
    }

    #[test]
    fn broken_files_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("b.ttf");
        std::fs::write(&p, b"not a font").unwrap();
        assert!(families_in(&p).is_empty());
    }
}
