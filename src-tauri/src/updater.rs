//! Update check and install.
//!
//! New versions are published as GitHub releases of Chorhun1/bbpaint (the CI workflow uploads
//! `bbpaint_<version>_update.exe`, a copy of the setup program, next to it).
//!
//! Flow: find the newest release above the running version -> the update button in the menu bar ->
//! download the package with progress -> check its SHA-256 against the one GitHub reports -> run it
//! with /P /UPDATE /R (the setup program's small update window: installs into the same folder,
//! keeps settings and shortcuts, starts the app again) -> quit so the files can be replaced.
//! Always the newest release: no stepping through versions in between.

use serde::Serialize;
use serde_json::Value;
use std::io::{Read, Write};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const RELEASES_URL: &str = "https://api.github.com/repos/Chorhun1/bbpaint/releases?per_page=30";
const UA: &str = "bbpaint-updater";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: String,
    pub url: String,
    pub name: String,
    pub size: u64,
    /// SHA-256 GitHub reports for the file (empty when it does not)
    pub sha256: String,
}

/// "v1.2.10-beta" -> (1, 2, 10)
pub fn parse_version(s: &str) -> Option<(u64, u64, u64)> {
    let core = s.trim().trim_start_matches(['v', 'V']).split(['-', '+']).next()?;
    let mut it = core.split('.').map(|x| x.parse::<u64>().ok());
    Some((it.next()??, it.next().flatten().unwrap_or(0), it.next().flatten().unwrap_or(0)))
}

/// The highest release above `current` that carries an update package.
pub fn pick_update(releases: &Value, current: &str) -> Option<UpdateInfo> {
    let cur = parse_version(current)?;
    let mut best: Option<((u64, u64, u64), UpdateInfo)> = None;
    for r in releases.as_array()? {
        if r["draft"].as_bool().unwrap_or(false) || r["prerelease"].as_bool().unwrap_or(false) {
            continue;
        }
        let tag = r["tag_name"].as_str().unwrap_or("");
        let Some(v) = parse_version(tag) else { continue };
        if v <= cur || best.as_ref().is_some_and(|(b, _)| v <= *b) {
            continue;
        }
        let Some(asset) = r["assets"].as_array().and_then(|a| {
            a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with("_update.exe")))
        }) else {
            continue;
        };
        let sha = asset["digest"].as_str().unwrap_or("").trim_start_matches("sha256:").to_lowercase();
        best = Some((
            v,
            UpdateInfo {
                version: format!("{}.{}.{}", v.0, v.1, v.2),
                current: current.to_string(),
                notes: r["body"].as_str().unwrap_or("").to_string(),
                url: asset["browser_download_url"].as_str().unwrap_or("").to_string(),
                name: asset["name"].as_str().unwrap_or("").to_string(),
                size: asset["size"].as_u64().unwrap_or(0),
                sha256: sha,
            },
        ));
    }
    best.map(|(_, u)| u)
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout_read(Duration::from_secs(60)).user_agent(UA).build()
}

/// Newest version on the server, or None when the running one is the newest.
#[tauri::command]
pub fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let current = app.package_info().version.to_string();
    let body: Value = agent()
        .get(RELEASES_URL)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;
    Ok(pick_update(&body, &current))
}

#[derive(Serialize, Clone)]
struct Progress {
    done: u64,
    total: u64,
}

fn sha256_hex(path: &std::path::Path) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Downloads the package (progress as "update-progress" events), checks it, starts it and quits.
#[tauri::command]
pub async fn update_install(app: AppHandle, url: String, sha256: String, name: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/Chorhun1/bbpaint/releases/download/") {
        return Err("unexpected download address".into());
    }
    let safe: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')).collect();
    let path = std::env::temp_dir().join(if safe.is_empty() { "bbpaint_update.exe".to_string() } else { safe });
    let app2 = app.clone();
    let p2 = path.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let resp = agent().get(&url).call().map_err(|e| e.to_string())?;
        let total = resp.header("Content-Length").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
        let mut reader = resp.into_reader();
        let mut out = std::fs::File::create(&p2).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; 1 << 16];
        let (mut done, mut last) = (0u64, 0u64);
        loop {
            let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            done += n as u64;
            if done - last > 256 * 1024 || done == total {
                last = done;
                let _ = app2.emit("update-progress", Progress { done, total });
            }
        }
        out.flush().map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;
    if !sha256.is_empty() {
        let got = sha256_hex(&path)?;
        if got != sha256.to_lowercase() {
            let _ = std::fs::remove_file(&path);
            return Err("downloaded file does not match (SHA-256)".into());
        }
    }
    // the setup program shows the same hopping pudding while it installs, then starts the app again
    std::process::Command::new(&path).args(["/P", "/UPDATE", "/R"]).spawn().map_err(|e| e.to_string())?;
    // let its window come up before this one goes, so the two screens overlap instead of flashing
    pause(Duration::from_millis(700)).await;
    app.exit(0);
    Ok(())
}

async fn pause(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rel(tag: &str, pre: bool, asset: &str) -> Value {
        json!({ "tag_name": tag, "draft": false, "prerelease": pre, "body": format!("notes {tag}"),
          "assets": [{ "name": asset, "browser_download_url": format!("https://github.com/Chorhun1/bbpaint/releases/download/{tag}/{asset}"), "size": 10, "digest": "sha256:ABC" }] })
    }

    #[test]
    fn versions() {
        assert_eq!(parse_version("v1.2.10"), Some((1, 2, 10)));
        assert_eq!(parse_version("1.3"), Some((1, 3, 0)));
        assert_eq!(parse_version("latest-build"), None);
    }

    #[test]
    fn picks_the_newest_release_with_a_package() {
        let list = json!([
            rel("v1.2.9", false, "bbpaint_1.2.9_update.exe"),
            rel("v1.3.0", true, "bbpaint_1.3.0_update.exe"),
            rel("v1.2.10", false, "bbpaint_1.2.10_update.exe"),
            rel("v1.2.11", false, "bbpaint_1.2.11_x64-setup.exe"),
            rel("latest-build", true, "bbpaint_1.2.10_update.exe")
        ]);
        let u = pick_update(&list, "1.2.8").unwrap();
        assert_eq!(u.version, "1.2.10");
        assert_eq!(u.sha256, "abc");
        assert_eq!(u.notes, "notes v1.2.10");
        assert!(pick_update(&list, "1.2.10").is_none());
    }
}
