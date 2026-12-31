mod datadir;
mod db;
mod files;
mod icons;
mod library;
mod settings;
mod video;
mod sysfonts;
mod updater;

use serde::Serialize;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Emitter, Manager, State};

/// Shared state. The connection is only touched from Rust commands (ARCHITECTURE 8).
pub struct AppState {
    paths: datadir::Paths,
    db: Mutex<rusqlite::Connection>,
}

type Res<T> = Result<T, String>;

fn lock<'a>(state: &'a State<'_, AppState>) -> Res<std::sync::MutexGuard<'a, rusqlite::Connection>> {
    state.db.lock().map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    data_dir: String,
    db_path: String,
    db_version: i64,
    tables: Vec<String>,
    settings_path: String,
    icons_dir: String,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle, state: State<'_, AppState>) -> Res<AppInfo> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    Ok(AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: state.paths.data_dir.display().to_string(),
        db_path: state.paths.db.display().to_string(),
        db_version: db::version(&conn)?,
        tables: db::tables(&conn)?,
        settings_path: state.paths.settings.display().to_string(),
        icons_dir: state.paths.icons.display().to_string(),
    })
}

#[tauri::command]
fn settings_get(state: State<'_, AppState>) -> serde_json::Value {
    settings::load(&state.paths.settings)
}

#[tauri::command]
fn settings_set(state: State<'_, AppState>, patch: serde_json::Value) -> Res<serde_json::Value> {
    settings::update(&state.paths.settings, &patch)
}

#[tauri::command]
fn user_icons(state: State<'_, AppState>) -> Vec<icons::UserIcon> {
    icons::list(&state.paths.icons)
}

// ---------- files ----------

#[tauri::command]
fn file_read(path: String) -> Res<Response> {
    Ok(Response::new(files::read(std::path::Path::new(&path))?))
}

/// Body = raw bytes, header `x-path` = base64url(UTF-8 path).
#[tauri::command]
fn file_write(request: Request<'_>) -> Res<()> {
    let header = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing x-path")?;
    let path = files::decode_path_header(header)?;
    files::write(&path, &body_bytes(&request)?)
}

/// The bytes sent with a command. Normally raw; when the window falls back to its message channel
/// the bytes arrive as JSON (a list, or an object keyed by index).
fn body_bytes(request: &Request<'_>) -> Res<Vec<u8>> {
    match request.body() {
        InvokeBody::Raw(b) => Ok(b.clone()),
        InvokeBody::Json(serde_json::Value::Array(a)) => a.iter().map(|v| v.as_u64().filter(|n| *n < 256).map(|n| n as u8).ok_or_else(|| "bad byte".to_string())).collect(),
        InvokeBody::Json(serde_json::Value::Object(o)) => {
            let mut out = vec![0u8; o.len()];
            for (k, v) in o {
                let i: usize = k.parse().map_err(|_| "bad body")?;
                let n = v.as_u64().filter(|n| *n < 256).ok_or("bad byte")?;
                *out.get_mut(i).ok_or("bad body")? = n as u8;
            }
            Ok(out)
        }
        _ => Err("expected raw body".into()),
    }
}

fn b64_bytes(data: &str) -> Res<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| format!("bad data: {e}"))
}

/// Same as file_write, with the path and the bytes (base64) as ordinary arguments. Used when the
/// raw channel does not work on a PC.
#[tauri::command]
fn file_write_b64(path: String, data: String) -> Res<()> {
    files::write(std::path::Path::new(&path), &b64_bytes(&data)?)
}

#[tauri::command]
fn recovery_write_b64(id: String, data: String, state: State<'_, AppState>) -> Res<()> {
    let id = files::safe_id(&id)?;
    files::write(&state.paths.data_dir.join("recovery").join(format!("{id}.bbp")), &b64_bytes(&data)?)
}

#[tauri::command]
fn file_stat(path: String) -> files::FileStat {
    files::stat(std::path::Path::new(&path))
}

#[tauri::command]
fn recovery_write(request: Request<'_>, state: State<'_, AppState>) -> Res<()> {
    let id = request.headers().get("x-id").and_then(|v| v.to_str().ok()).ok_or("missing x-id")?;
    let id = files::safe_id(id)?;
    files::write(&state.paths.data_dir.join("recovery").join(format!("{id}.bbp")), &body_bytes(&request)?)
}

#[tauri::command]
fn recovery_list(state: State<'_, AppState>) -> Vec<files::RecoveryFile> {
    files::recovery_list(&state.paths.data_dir.join("recovery"))
}

#[tauri::command]
fn recovery_delete(id: String, state: State<'_, AppState>) -> Res<()> {
    let id = files::safe_id(&id)?;
    let p = state.paths.data_dir.join("recovery").join(format!("{id}.bbp"));
    if p.exists() {
        std::fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn backup_before_save(path: String, keep: usize, state: State<'_, AppState>) -> Res<bool> {
    files::backup_before_save(&state.paths.data_dir.join("backups"), std::path::Path::new(&path), keep)
}

#[tauri::command]
fn backup_list(path: String, state: State<'_, AppState>) -> Vec<files::BackupFile> {
    files::backup_list(&state.paths.data_dir.join("backups"), std::path::Path::new(&path))
}

/// Font files the user put in the data folder's fonts folder.
#[tauri::command]
fn font_list(state: State<'_, AppState>) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(state.paths.data_dir.join("fonts")) else { return Vec::new() };
    let mut out: Vec<String> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            matches!(p.extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).as_deref(), Some("ttf" | "otf" | "woff" | "woff2"))
        })
        .map(|p| p.display().to_string())
        .collect();
    out.sort();
    out
}

/// Installed font families (read from the font folders, no web view permission needed).
#[tauri::command]
async fn system_fonts() -> Vec<sysfonts::SysFont> {
    tauri::async_runtime::spawn_blocking(sysfonts::list).await.unwrap_or_default()
}

/// Colour of the screen pixel under the mouse (the colour picker's eyedropper). Reads the whole
/// screen, so it also works outside the window while the mouse button is held.
#[tauri::command]
fn screen_pixel() -> Option<[u8; 3]> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::POINT;
        use windows_sys::Win32::Graphics::Gdi::{GetDC, GetPixel, ReleaseDC, CLR_INVALID};
        use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
        // SAFETY: plain Win32 calls; the screen DC is released before returning.
        unsafe {
            let mut p = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut p) == 0 {
                return None;
            }
            let dc = GetDC(std::ptr::null_mut());
            if dc.is_null() {
                return None;
            }
            let c = GetPixel(dc, p.x, p.y);
            ReleaseDC(std::ptr::null_mut(), dc);
            if c == CLR_INVALID {
                return None;
            }
            Some([(c & 0xff) as u8, ((c >> 8) & 0xff) as u8, ((c >> 16) & 0xff) as u8])
        }
    }
    #[cfg(not(windows))]
    {
        None
    }
}

// ---------- library ----------

#[tauri::command]
fn palette_list(state: State<'_, AppState>) -> Res<Vec<library::Palette>> {
    library::palette_list(&*lock(&state)?)
}

#[tauri::command]
fn palette_save(palette: library::Palette, state: State<'_, AppState>) -> Res<()> {
    library::palette_save(&mut *lock(&state)?, &palette)
}

#[tauri::command]
fn palette_delete(id: String, state: State<'_, AppState>) -> Res<()> {
    library::palette_delete(&*lock(&state)?, &id)
}

#[tauri::command]
fn json_list(kind: String, state: State<'_, AppState>) -> Res<Vec<library::NamedJson>> {
    library::json_list(&*lock(&state)?, library::json_table(&kind)?)
}

#[tauri::command]
fn json_save(kind: String, item: library::NamedJson, state: State<'_, AppState>) -> Res<()> {
    library::json_save(&*lock(&state)?, library::json_table(&kind)?, &item)
}

#[tauri::command]
fn json_delete(kind: String, id: String, state: State<'_, AppState>) -> Res<()> {
    library::json_delete(&*lock(&state)?, library::json_table(&kind)?, &id)
}

#[tauri::command]
fn recent_list(state: State<'_, AppState>) -> Res<Vec<library::Recent>> {
    library::recent_list(&*lock(&state)?, 24)
}

#[tauri::command]
fn recent_add(item: library::Recent, state: State<'_, AppState>) -> Res<()> {
    library::recent_add(&*lock(&state)?, &item)
}

#[tauri::command]
fn recent_remove(path: String, state: State<'_, AppState>) -> Res<()> {
    library::recent_remove(&*lock(&state)?, &path)
}

#[tauri::command]
fn data_dir_move(target: String, state: State<'_, AppState>) -> Res<()> {
    // Copies everything to the new folder now; the app switches to it on the next start.
    let target = std::path::PathBuf::from(target);
    {
        let conn = lock(&state)?;
        datadir::copy_data_dir(&state.paths.data_dir, &target, &conn)?;
    }
    let b = datadir::Bootstrap { data_dir: Some(target) };
    datadir::write_bootstrap(&datadir::bootstrap_file(), &b)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
// ---------- video (FFmpeg on the user's machine) ----------
fn ffmpeg_path(state: &AppState) -> Option<std::path::PathBuf> {
    let custom = settings::load(&state.paths.settings).get("ffmpegPath").and_then(|v| v.as_str()).map(String::from);
    video::find(custom.as_deref(), &state.paths.data_dir)
}

/// Where FFmpeg was found, or null.
#[tauri::command]
fn video_status(state: State<'_, AppState>) -> Option<String> {
    ffmpeg_path(&state).map(|p| p.display().to_string())
}

#[tauri::command]
fn video_work_dir() -> Res<String> {
    Ok(video::work_dir("out")?.display().to_string())
}

#[tauri::command]
fn video_encode(state: State<'_, AppState>, dir: String, out: String) -> Res<()> {
    let ff = ffmpeg_path(&state).ok_or("ffmpeg-missing")?;
    let dir = std::path::PathBuf::from(dir);
    let result = video::encode(&ff, &dir, std::path::Path::new(&out));
    let _ = std::fs::remove_dir_all(&dir);
    result
}

#[tauri::command]
fn video_decode(state: State<'_, AppState>, path: String, fps: u32, max_frames: u32) -> Res<String> {
    let ff = ffmpeg_path(&state).ok_or("ffmpeg-missing")?;
    Ok(video::decode(&ff, std::path::Path::new(&path), fps, max_frames)?.display().to_string())
}

/// Removes one of our own work folders (only folders made by video_work_dir / video_decode).
#[tauri::command]
fn dir_remove(path: String) -> Res<()> {
    let p = std::path::PathBuf::from(&path);
    let tmp = std::env::temp_dir();
    let ok = p.starts_with(&tmp) && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("bbpaint-"));
    if !ok {
        return Err("not a work folder".into());
    }
    std::fs::remove_dir_all(p).map_err(|e| e.to_string())?;
    Ok(())
}

/// The app's own folder for pictures and projects (<home>/bbpaint). Windows folder protection
/// (controlled folder access) does not cover it, so saving there always works.
#[tauri::command]
fn work_folder() -> Res<String> {
    let dir = dirs::home_dir().ok_or("no home folder")?.join("bbpaint");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Shows a file in the system file manager (selected), or opens its folder.
#[tauri::command]
fn reveal_path(path: String) -> Res<()> {
    let p = std::path::PathBuf::from(&path);
    #[cfg(target_os = "windows")]
    {
        let mut c = std::process::Command::new("explorer");
        if p.is_file() {
            c.raw_arg(format!("/select,\"{}\"", p.display()));
        } else {
            c.arg(&p);
        }
        use std::os::windows::process::CommandExt;
        c.spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg("-R").arg(&p).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if p.is_file() { p.parent().map(|d| d.to_path_buf()).unwrap_or(p) } else { p };
        std::process::Command::new("xdg-open").arg(dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The picture file the app was started with (double-clicking a .bbp), handed out once.
struct LaunchFile(Mutex<Option<String>>);

/// A file path among the command line arguments (the first one that exists), not a flag.
fn file_arg<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter().skip(1).find(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
}

#[tauri::command]
fn launch_file(state: State<LaunchFile>) -> Option<String> {
    state.0.lock().ok()?.take()
}

pub fn run() {
    tauri::Builder::default()
        // a second launch (opening another .bbp) goes to the window already open
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = file_arg(argv) {
                let _ = app.emit_to("main", "open-file", path);
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(LaunchFile(Mutex::new(file_arg(std::env::args()))))
        .setup(|app| {
            let paths = datadir::prepare(&datadir::bootstrap_file(), &datadir::default_data_dir())?;
            let conn = db::open(&paths.db)?;
            app.manage(AppState { paths, db: Mutex::new(conn) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            updater::update_check,
            updater::update_install,
            app_info,
            settings_get,
            settings_set,
            user_icons,
            file_read,
            file_write,
            file_write_b64,
            recovery_write_b64,
            file_stat,
            work_folder,
            reveal_path,
            recovery_write,
            recovery_list,
            recovery_delete,
            backup_before_save,
            font_list,
            screen_pixel,
            launch_file,
            backup_list,
            palette_list,
            palette_save,
            palette_delete,
            json_list,
            json_save,
            json_delete,
            recent_list,
            recent_add,
            recent_remove,
            data_dir_move,
            video_status,
            video_work_dir,
            video_encode,
            video_decode,
            dir_remove,
            system_fonts
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
