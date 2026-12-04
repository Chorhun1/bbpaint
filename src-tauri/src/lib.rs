mod datadir;
mod db;
mod icons;
mod settings;

use serde::Serialize;
use std::sync::Mutex;
use tauri::{Manager, State};

/// Shared state. The connection is only touched from Rust commands (ARCHITECTURE 8).
pub struct AppState {
    paths: datadir::Paths,
    db: Mutex<rusqlite::Connection>,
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
fn app_info(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<AppInfo, String> {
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
fn settings_set(state: State<'_, AppState>, patch: serde_json::Value) -> Result<serde_json::Value, String> {
    settings::update(&state.paths.settings, &patch)
}

#[tauri::command]
fn user_icons(state: State<'_, AppState>) -> Vec<icons::UserIcon> {
    icons::list(&state.paths.icons)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let paths = datadir::prepare(&datadir::bootstrap_file(), &datadir::default_data_dir())?;
            let conn = db::open(&paths.db)?;
            app.manage(AppState { paths, db: Mutex::new(conn) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![app_info, settings_get, settings_set, user_icons])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}
