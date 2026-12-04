//! Video import and export through an FFmpeg program on the user's machine (not bundled).
//! The front end writes frames as PNG into a work folder; these commands only run FFmpeg.

use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const EXE: &str = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };

/// Looks for FFmpeg: the path set in settings, the data folder, next to the app, then PATH.
pub fn find(custom: Option<&str>, data_dir: &Path) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(c) = custom.filter(|c| !c.trim().is_empty()) {
        let p = PathBuf::from(c.trim());
        candidates.push(if p.is_dir() { p.join(EXE) } else { p });
    }
    candidates.push(data_dir.join("ffmpeg").join(EXE));
    candidates.push(data_dir.join("ffmpeg").join("bin").join(EXE));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(EXE));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            candidates.push(dir.join(EXE));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn run(ffmpeg: &Path, args: &[String]) -> Result<(), String> {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(args);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console window pops up
    let out = cmd.output().map_err(|e| format!("ffmpeg: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        let tail: Vec<&str> = err.lines().rev().take(4).collect();
        Err(format!("ffmpeg: {}", tail.into_iter().rev().collect::<Vec<_>>().join(" / ")))
    }
}

/// A fresh empty work folder under the system temp folder.
pub fn work_dir(tag: &str) -> Result<PathBuf, String> {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("bbpaint-{tag}-{stamp}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Encodes `dir/list.txt` (an FFmpeg concat list of PNG frames with durations) into `out`.
pub fn encode(ffmpeg: &Path, dir: &Path, out: &Path) -> Result<(), String> {
    let ext = out.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_ascii_lowercase();
    let list = dir.join("list.txt");
    let mut args: Vec<String> = vec!["-y".into(), "-hide_banner".into(), "-loglevel".into(), "error".into(), "-f".into(), "concat".into(), "-safe".into(), "0".into(), "-i".into(), list.display().to_string()];
    // even size for 4:2:0, nearest neighbour so pixels stay sharp
    args.extend(["-vf".into(), "scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=neighbor".into(), "-fps_mode".into(), "vfr".into()]);
    match ext.as_str() {
        "webm" => args.extend(["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "18", "-pix_fmt", "yuv420p"].map(String::from)),
        "gif" => {}
        _ => args.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", "-movflags", "+faststart"].map(String::from)),
    }
    args.push(out.display().to_string());
    run(ffmpeg, &args)
}

/// Splits a video into numbered PNG frames in a new work folder; returns the folder.
pub fn decode(ffmpeg: &Path, input: &Path, fps: u32, max_frames: u32) -> Result<PathBuf, String> {
    let dir = work_dir("in")?;
    let args: Vec<String> = vec![
        "-hide_banner".into(),
        "-loglevel".into(),
        "error".into(),
        "-i".into(),
        input.display().to_string(),
        "-vf".into(),
        format!("fps={}", fps.clamp(1, 60)),
        "-frames:v".into(),
        max_frames.clamp(1, 2000).to_string(),
        dir.join("f_%05d.png").display().to_string(),
    ];
    run(ffmpeg, &args)?;
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_custom_path_only_when_it_exists() {
        let tmp = tempfile::tempdir().unwrap();
        let fake = tmp.path().join(EXE);
        assert!(find(Some(fake.to_str().unwrap()), tmp.path()).map(|p| p != fake).unwrap_or(true));
        std::fs::write(&fake, b"x").unwrap();
        assert_eq!(find(Some(fake.to_str().unwrap()), tmp.path()), Some(fake.clone()));
        // a folder is also accepted
        assert_eq!(find(Some(tmp.path().to_str().unwrap()), tmp.path()), Some(fake));
    }

    #[test]
    fn work_dir_is_created() {
        let d = work_dir("t").unwrap();
        assert!(d.is_dir());
        std::fs::remove_dir_all(d).unwrap();
    }
}
