use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::fs_ops::{self, Entry, NoteContent, WriteResult};
use crate::search::{self, SearchHit};
use crate::state::{self, AppState};
use crate::watcher;

#[derive(Debug, Serialize)]
pub struct WorkspaceInfo {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct SavedNote {
    pub path: String,
    pub dir: String,
    pub name: String,
    pub mtime: u64,
}

fn workspace_root(state: &State<'_, AppState>) -> Result<PathBuf, String> {
    let guard = state.workspace.lock().unwrap_or_else(|e| e.into_inner());
    guard.clone().ok_or_else(|| "尚未打开工作区".to_string())
}

fn workspace_info(root: &PathBuf) -> WorkspaceInfo {
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| root.to_string_lossy().to_string());
    WorkspaceInfo {
        name,
        path: root.to_string_lossy().to_string(),
    }
}

#[tauri::command]
pub async fn pick_workspace(app: AppHandle) -> Option<String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |path| {
        let _ = tx.send(path);
    });
    rx.await
        .ok()
        .flatten()
        .and_then(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn set_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceInfo, String> {
    let root = fs::canonicalize(&path).map_err(|_| "无法打开该文件夹".to_string())?;
    if !root.is_dir() {
        return Err("路径不是文件夹".into());
    }
    watcher::start_watcher(&app, &state, root.clone())?;
    if let Err(e) = app.asset_protocol_scope().allow_directory(&root, true) {
        eprintln!("[warn] allow_directory failed: {}", e);
    }
    {
        let mut guard = state.workspace.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some(root.clone());
    }

    let mut prefs = state::load_prefs(&app);
    let path_str = root.to_string_lossy().to_string();
    if let Some(obj) = prefs.as_object_mut() {
        obj.insert("last_workspace".into(), Value::String(path_str.clone()));
        let mut recent: Vec<String> = obj
            .get("recent_workspaces")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        recent.retain(|p| p != &path_str);
        recent.insert(0, path_str);
        recent.truncate(8);
        obj.insert(
            "recent_workspaces".into(),
            Value::Array(recent.into_iter().map(Value::String).collect()),
        );
    }
    if let Err(e) = state::save_prefs(&app, &prefs) {
        eprintln!("[warn] save prefs failed: {}", e);
    }
    Ok(workspace_info(&root))
}

#[tauri::command]
pub async fn save_untitled_note(app: AppHandle, content: String) -> Result<Option<SavedNote>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("保存笔记")
        .set_file_name("未命名笔记.md")
        .add_filter("Markdown", &["md", "markdown", "mdown", "txt"])
        .save_file(move |path| {
            let _ = tx.send(path);
        });
    let Some(file_path) = rx.await.ok().flatten() else {
        return Ok(None);
    };
    let mut path = file_path.into_path().map_err(|_| "无效的保存路径".to_string())?;
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| "无效的文件名".to_string())?;
    if !fs_ops::is_note_file(&file_name) {
        path.set_file_name(format!("{}.md", file_name));
    }
    fs_ops::atomic_write(&path, content.as_bytes())?;
    let canonical = fs::canonicalize(&path).map_err(|e| format!("保存后无法定位文件: {}", e))?;
    let meta = fs::metadata(&canonical).map_err(|e| format!("保存后无法读取文件: {}", e))?;
    let dir = canonical
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .ok_or_else(|| "无效的保存目录".to_string())?;
    let name = canonical
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or(file_name);
    Ok(Some(SavedNote {
        path: canonical.to_string_lossy().to_string(),
        dir,
        name,
        mtime: fs_ops::mtime_millis(&meta),
    }))
}

#[tauri::command]
pub fn get_workspace(state: State<'_, AppState>) -> Option<WorkspaceInfo> {
    let guard = state.workspace.lock().unwrap_or_else(|e| e.into_inner());
    guard.as_ref().map(workspace_info)
}

#[tauri::command]
pub fn list_dir(state: State<'_, AppState>, rel: Option<String>) -> Result<Vec<Entry>, String> {
    let root = workspace_root(&state)?;
    fs_ops::list_dir(&root, &rel.unwrap_or_default())
}

#[tauri::command]
pub fn read_note(state: State<'_, AppState>, path: String) -> Result<NoteContent, String> {
    let root = workspace_root(&state)?;
    fs_ops::read_note(&root, &path)
}

#[tauri::command]
pub fn write_note(
    state: State<'_, AppState>,
    path: String,
    content: String,
    expected_mtime: Option<u64>,
) -> Result<WriteResult, String> {
    let root = workspace_root(&state)?;
    fs_ops::write_note(&root, &path, &content, expected_mtime)
}

#[tauri::command]
pub fn create_note(state: State<'_, AppState>, parent: String, name: String) -> Result<Entry, String> {
    let root = workspace_root(&state)?;
    fs_ops::create_note(&root, &parent, &name)
}

#[tauri::command]
pub fn create_folder(state: State<'_, AppState>, parent: String, name: String) -> Result<Entry, String> {
    let root = workspace_root(&state)?;
    fs_ops::create_folder(&root, &parent, &name)
}

#[tauri::command]
pub fn rename_path(state: State<'_, AppState>, path: String, new_name: String) -> Result<Entry, String> {
    let root = workspace_root(&state)?;
    fs_ops::rename_path(&root, &path, &new_name)
}

#[tauri::command]
pub fn move_path(state: State<'_, AppState>, src: String, dest_dir: String) -> Result<Entry, String> {
    let root = workspace_root(&state)?;
    fs_ops::move_path(&root, &src, &dest_dir)
}

#[tauri::command]
pub fn trash_path(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let root = workspace_root(&state)?;
    fs_ops::trash_path(&root, &path)
}

#[tauri::command]
pub async fn search_workspace(state: State<'_, AppState>, query: String) -> Result<Vec<SearchHit>, String> {
    let root = workspace_root(&state)?;
    tauri::async_runtime::spawn_blocking(move || search::search_workspace(&root, &query))
        .await
        .map_err(|e| format!("搜索失败: {}", e))
}

#[tauri::command]
pub fn open_in_finder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let root = workspace_root(&state)?;
    let target = fs_ops::ensure_within(&root, &path)?;
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("无法打开 Finder: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", target.display()))
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = if target.is_dir() {
            target
        } else {
            target.parent().map(|p| p.to_path_buf()).unwrap_or(root)
        };
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("无法打开文件管理器: {}", e))?;
    }
    Ok(())
}

fn is_supported_external_url(url: &str) -> bool {
    if url.chars().any(|c| c.is_control() || c == '\0') {
        return false;
    }
    let lower = url.to_lowercase();
    lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    if !is_supported_external_url(&url) {
        return Err("不支持的链接类型".into());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("无法打开链接: {}", e))?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|e| format!("无法打开链接: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("无法打开链接: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_prefs(app: AppHandle) -> Value {
    state::load_prefs(&app)
}

#[tauri::command]
pub fn save_prefs(app: AppHandle, prefs: Value) -> Result<(), String> {
    let existing = state::load_prefs(&app);
    let merged = state::merge_prefs(&existing, prefs)?;
    state::save_prefs(&app, &merged)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_urls_are_whitelisted() {
        assert!(is_supported_external_url("https://example.com/a?b=1"));
        assert!(is_supported_external_url("HTTP://example.com"));
        assert!(is_supported_external_url("mailto:me@example.com"));
        assert!(is_supported_external_url("tel:+8613800000000"));
        assert!(!is_supported_external_url("javascript:alert(1)"));
        assert!(!is_supported_external_url("file:///etc/passwd"));
        assert!(!is_supported_external_url("https://example.com/\nrm -rf"));
    }
}
