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
        Ok(text) => serde_json::from_str::<Value>(&text)
            .ok()
            .filter(|v| v.is_object())
            .unwrap_or_else(|| Value::Object(Default::default())),
        Err(_) => Value::Object(Default::default()),
    }
}

/// Merge UI-owned preferences from `incoming` while keeping workspace fields
/// that are managed by the Rust side (`last_workspace`, `recent_workspaces`).
/// This prevents a debounced frontend prefs save from clobbering workspace history.
pub fn merge_prefs(existing: &Value, incoming: Value) -> Result<Value, String> {
    let mut out = incoming;
    if !out.is_object() {
        return Err("偏好设置格式无效".into());
    }
    if let Some(obj) = out.as_object_mut() {
        for key in ["last_workspace", "recent_workspaces"] {
            if let Some(value) = existing.get(key) {
                obj.insert(key.to_string(), value.clone());
            } else {
                obj.remove(key);
            }
        }
    }
    Ok(out)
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merge_prefs_preserves_server_managed_fields() {
        let existing = json!({
            "last_workspace": "/notes",
            "recent_workspaces": ["/notes", "/other"],
            "theme": "dark"
        });
        let incoming = json!({
            "theme": "light",
            "layout": "split",
            "sidebarHidden": false
        });
        let merged = merge_prefs(&existing, incoming).unwrap();
        assert_eq!(merged["theme"], "light");
        assert_eq!(merged["layout"], "split");
        assert_eq!(merged["last_workspace"], "/notes");
        assert_eq!(merged["recent_workspaces"], json!(["/notes", "/other"]));
    }

    #[test]
    fn merge_prefs_rejects_non_object() {
        assert!(merge_prefs(&json!({}), json!([])).is_err());
        assert!(merge_prefs(&json!({}), json!("text")).is_err());
    }
}


