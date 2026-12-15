use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

use crate::watcher::WatchHandle;

#[derive(Default)]
pub struct AppState {
    pub workspace: Mutex<Option<PathBuf>>,
    pub watcher: Mutex<Option<WatchHandle>>,
}

pub fn prefs_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("无法定位配置目录: {}", e))?;
    Ok(dir.join("prefs.json"))
}

pub fn load_prefs(app: &AppHandle) -> Value {
    let Ok(path) = prefs_path(app) else {
        return Value::Object(Default::default());
    };
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|_| Value::Object(Default::default())),
        Err(_) => Value::Object(Default::default()),
    }
}

pub fn save_prefs(app: &AppHandle, prefs: &Value) -> Result<(), String> {
    let path = prefs_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建配置目录: {}", e))?;
    }
    let data = serde_json::to_vec_pretty(prefs).map_err(|e| e.to_string())?;
    crate::fs_ops::atomic_write(&path, &data)
}

pub fn last_workspace(app: &AppHandle) -> Option<PathBuf> {
    let prefs = load_prefs(app);
    let raw = prefs.get("last_workspace")?.as_str()?;
    let path = PathBuf::from(raw);
    if path.is_dir() {
        fs::canonicalize(path).ok()
    } else {
        None
    }
}


