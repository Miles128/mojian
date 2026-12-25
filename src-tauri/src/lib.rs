mod commands;
mod fs_ops;
mod search;
mod state;
mod watcher;

use state::AppState;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<AppState>();
            if let Some(root) = state::last_workspace(&handle) {
                let _ = handle.asset_protocol_scope().allow_directory(&root, true);
                {
                    let mut guard = state.workspace.lock().unwrap_or_else(|e| e.into_inner());
                    *guard = Some(root.clone());
                }
                if let Err(e) = watcher::start_watcher(&handle, &state, root) {
                    eprintln!("[warn] restore workspace watcher failed: {}", e);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::pick_workspace,
            commands::set_workspace,
            commands::get_workspace,
            commands::list_dir,
            commands::read_note,
            commands::write_note,
            commands::create_note,
            commands::create_folder,
            commands::save_untitled_note,
            commands::rename_path,
            commands::move_path,
            commands::trash_path,
            commands::search_workspace,
            commands::open_in_finder,
            commands::open_external,
            commands::get_prefs,
            commands::save_prefs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running mojian");
}
