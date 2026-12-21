use std::path::PathBuf;
use std::sync::Mutex;

#[cfg(any(target_os = "macos", target_os = "ios"))]
use tauri::Emitter;
use tauri::Manager;

mod commands;
mod menu;
mod webdav;

struct PendingOpenFiles(Mutex<Vec<String>>);

fn collect_existing_file_paths(candidates: impl IntoIterator<Item = PathBuf>) -> Vec<String> {
    candidates
        .into_iter()
        .filter(|path| path.is_file())
        .filter_map(|path| path.to_str().map(str::to_owned))
        .collect()
}

#[tauri::command]
fn take_pending_open_files(state: tauri::State<'_, PendingOpenFiles>) -> Vec<String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    std::mem::take(&mut *guard)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(PendingOpenFiles(Mutex::new(Vec::new())))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let startup = collect_existing_file_paths(std::env::args_os().skip(1).map(PathBuf::from));
            if !startup.is_empty() {
                let state = app.state::<PendingOpenFiles>();
                let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
                guard.extend(startup);
            }
            Ok(())
        })
        .menu(|app| menu::build_menu(app, "zh-CN", &[], &[]))
        .on_menu_event(menu::handle_menu_event)
        .invoke_handler(tauri::generate_handler![
            commands::read_text_file,
            commands::write_text_file,
            commands::list_directory_tree,
            commands::create_file,
            commands::create_directory,
            commands::rename_path,
            commands::delete_path,
            commands::search_workspace,
            commands::save_image_asset,
            commands::copy_image_asset,
            commands::get_file_mtime,
            commands::create_new_window,
            take_pending_open_files,
            menu::sync_menu,
            webdav::webdav_test_connection,
            webdav::webdav_list_remote_dirs,
            webdav::webdav_preview_sync,
            webdav::webdav_sync_folder,
            webdav::webdav_sync_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = event {
            let paths = collect_existing_file_paths(
                urls.into_iter().filter_map(|url| url.to_file_path().ok()),
            );
            if paths.is_empty() {
                return;
            }
            {
                let state = app_handle.state::<PendingOpenFiles>();
                let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
                guard.extend(paths.iter().cloned());
            }
            let target = app_handle
                .webview_windows()
                .into_values()
                .find(|w| w.is_focused().unwrap_or(false))
                .or_else(|| app_handle.get_webview_window("main"));
            if let Some(win) = target {
                let _ = win.unminimize();
                let _ = win.set_focus();
                let _ = win.emit("open-files", &paths);
            }
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        let _ = (&app_handle, &event);
    });
}

#[cfg(test)]
mod tests {
    use super::collect_existing_file_paths;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn collects_only_existing_regular_files() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("note.md");
        fs::write(&file_path, "# hello").unwrap();
        let sub_dir = dir.path().join("nested");
        fs::create_dir(&sub_dir).unwrap();
        let missing = dir.path().join("missing.md");

        let collected = collect_existing_file_paths([file_path.clone(), sub_dir, missing]);
        assert_eq!(collected, vec![file_path.to_str().unwrap().to_owned()]);
    }
}
