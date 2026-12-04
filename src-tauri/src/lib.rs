mod datadir;
mod db;
mod files;
mod icons;
mod library;
mod settings;

use serde::Serialize;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Manager, State};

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
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected raw body".into()) };
    files::write(&path, bytes)
}

#[tauri::command]
fn file_stat(path: String) -> files::FileStat {
    files::stat(std::path::Path::new(&path))
}

#[tauri::command]
fn recovery_write(request: Request<'_>, state: State<'_, AppState>) -> Res<()> {
    let id = request.headers().get("x-id").and_then(|v| v.to_str().ok()).ok_or("missing x-id")?;
    let id = files::safe_id(id)?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err("expected raw body".into()) };
    files::write(&state.paths.data_dir.join("recovery").join(format!("{id}.bbp")), bytes)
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
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = datadir::prepare(&datadir::bootstrap_file(), &datadir::default_data_dir())?;
            let conn = db::open(&paths.db)?;
            app.manage(AppState { paths, db: Mutex::new(conn) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            settings_get,
            settings_set,
            user_icons,
            file_read,
            file_write,
            file_stat,
            recovery_write,
            recovery_list,
            recovery_delete,
            backup_before_save,
            font_list,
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
            data_dir_move
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
