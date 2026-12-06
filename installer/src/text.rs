// Screen text in Korean, English and Japanese (strings/*.txt, one "key=value" per line).
// The language follows the Windows display language.
use windows_sys::Win32::Globalization::GetUserDefaultUILanguage;

static KO: &str = include_str!("../strings/ko.txt");
static EN: &str = include_str!("../strings/en.txt");
static JA: &str = include_str!("../strings/ja.txt");

pub struct Strings {
    pairs: Vec<(&'static str, &'static str)>,
    fallback: Vec<(&'static str, &'static str)>,
}

fn parse(src: &'static str) -> Vec<(&'static str, &'static str)> {
    src.lines()
        .filter_map(|l| {
            let l = l.trim_end_matches('\r');
            let (k, v) = l.split_once('=')?;
            Some((k.trim(), v))
        })
        .collect()
}

impl Strings {
    pub fn for_user() -> Strings {
        // primary language id: 0x12 Korean, 0x11 Japanese
        let lang = unsafe { GetUserDefaultUILanguage() } & 0x3ff;
        // BB_SETUP_LANG=ko|en|ja picks one for testing
        let forced = std::env::var("BB_SETUP_LANG").unwrap_or_default();
        let src = match (forced.as_str(), lang) {
            ("ko", _) => KO,
            ("ja", _) => JA,
            ("en", _) => EN,
            (_, 0x12) => KO,
            (_, 0x11) => JA,
            _ => EN,
        };
        Strings { pairs: parse(src), fallback: parse(EN) }
    }

    pub fn get(&self, key: &str) -> &'static str {
        self.pairs
            .iter()
            .chain(self.fallback.iter())
            .find(|(k, _)| *k == key)
            .map(|(_, v)| *v)
            .unwrap_or("")
    }

    /// Text with {name} placeholders filled in.
    pub fn fill(&self, key: &str, args: &[(&str, String)]) -> String {
        let mut s = self.get(key).to_string();
        for (name, value) in args {
            s = s.replace(&format!("{{{name}}}"), value);
        }
        s
    }
}

/// Byte count as "12.3 MB" / "1.2 GB".
pub fn size(bytes: u64) -> String {
    let mb = bytes as f64 / (1024.0 * 1024.0);
    if mb >= 1024.0 {
        format!("{:.1} GB", mb / 1024.0)
    } else if mb >= 10.0 {
        format!("{} MB", mb.ceil() as u64)
    } else {
        format!("{:.1} MB", (mb * 10.0).ceil() / 10.0)
    }
}
