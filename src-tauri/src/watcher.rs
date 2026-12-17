use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Path, PathBuf};
use std::sync::mpsc::RecvTimeoutError;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

use crate::fs_ops::is_skipped_name;
use crate::state::AppState;

pub struct WatchHandle {
    _watcher: RecommendedWatcher,
}

fn relevant_rel(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts: Vec<String> = Vec::new();
    for comp in rel.components() {
        let part = comp.as_os_str().to_string_lossy().to_string();
        if part.is_empty() {
            continue;
        }
        if is_skipped_name(&part) {
            return None;
        }
        if part.ends_with('~') || part.ends_with(".tmp") || part.ends_with(".swp") {
            return None;
        }
        parts.push(part);
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

pub fn start_watcher(app: &AppHandle, state: &AppState, root: PathBuf) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel::<notify::Result<Event>>();
    let mut watcher = notify::recommended_watcher(move |res| {
        let _ = tx.send(res);
    })
    .map_err(|e| format!("无法监听工作区: {}", e))?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| format!("无法监听工作区: {}", e))?;

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let mut pending: Vec<String> = Vec::new();
        loop {
            let next = if pending.is_empty() {
                rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
            } else {
                rx.recv_timeout(Duration::from_millis(150))
            };
            match next {
                Ok(Ok(event)) => {
                    for path in event.paths {
                        if let Some(rel) = relevant_rel(&root, &path) {
                            if !pending.contains(&rel) {
                                pending.push(rel);
                            }
                        }
                    }
                }
                Ok(Err(_)) => {}
                Err(RecvTimeoutError::Timeout) => {
                    if !pending.is_empty() {
                        let batch = std::mem::take(&mut pending);
                        let _ = app_handle.emit("workspace-changed", batch);
                    }
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    });

    let mut guard = state.watcher.lock().unwrap_or_else(|e| e.into_inner());
    *guard = Some(WatchHandle { _watcher: watcher });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relevant_rel_filters_hidden_and_temp_paths() {
        let root = Path::new("/tmp/ws");
        assert_eq!(
            relevant_rel(root, &root.join("notes/a.md")).as_deref(),
            Some("notes/a.md")
        );
        assert_eq!(relevant_rel(root, &root.join(".git/index")), None);
        assert_eq!(relevant_rel(root, &root.join("notes/a.md~")), None);
        assert_eq!(relevant_rel(root, &root.join("node_modules/x.md")), None);
        assert_eq!(relevant_rel(root, root), None);
        assert_eq!(relevant_rel(root, Path::new("/other/a.md")), None);
    }
}
