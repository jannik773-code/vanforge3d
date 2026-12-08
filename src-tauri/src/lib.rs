mod storage;

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

#[tauri::command]
fn save_project(path: String, contents: String) -> Result<(), String> {
    storage::save_project(&PathBuf::from(path), &contents)
}

#[tauri::command]
fn load_project(path: String) -> Result<String, String> {
    storage::load_project(&PathBuf::from(path))
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    storage::write_atomic(&PathBuf::from(path), contents.as_bytes())
}

#[tauri::command]
fn write_binary_file(path: String, contents: Vec<u8>) -> Result<(), String> {
    storage::write_atomic(&PathBuf::from(path), &contents)
}

#[tauri::command]
fn write_autosave(app: tauri::AppHandle, contents: String) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| format!("App-Datenordner nicht verfügbar: {e}"))?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    storage::write_autosave(&dir, &contents, stamp).map(|p| p.display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_project, load_project, write_text_file, write_binary_file, write_autosave])
        .run(tauri::generate_context!())
        .expect("VanForge 3D konnte nicht gestartet werden");
}
