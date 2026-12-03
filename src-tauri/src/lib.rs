mod benchmark;
mod commands;
mod db;
mod desktop;
mod discovery;
mod downloads;
mod error;
mod media;
mod media_proxy;
mod metadata;
mod models;
mod network;
use tauri::Manager;

fn setup(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let proxy = tauri::async_runtime::block_on(media_proxy::MediaProxy::start())
        .map_err(|error| std::io::Error::other(error.message))?;
    app.manage(proxy);
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let downloads = downloads::DownloadState::open(dir.join("downloads.json"))
        .map_err(|error| std::io::Error::other(error.message))?;
    app.manage(downloads);
    let db = db::Database::open(&dir.join("library.sqlite3"))
        .map_err(|error| std::io::Error::other(error.message))?;
    for path in db
        .grants()
        .map_err(|error| std::io::Error::other(error.message))?
    {
        if let Ok(canonical) = media::canonical_audio(std::path::Path::new(&path)) {
            if canonical.to_string_lossy() == path {
                app.asset_protocol_scope().allow_file(canonical)?;
            }
        }
    }
    app.manage(commands::AppState {
        db: std::sync::Arc::new(std::sync::Mutex::new(db)),
    });
    desktop::setup(app.handle(), dir.join("desktop-settings.json"));
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .register_uri_scheme_protocol("source-sandbox", |_context, _request| {
            tauri::http::Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'")
                .body(include_bytes!("source-sandbox.html").to_vec()).unwrap()
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(commands::SourceHosts(std::sync::Mutex::new(std::collections::HashSet::new())))
        .manage(commands::Requests(std::sync::Mutex::new(std::collections::HashMap::new())))
        .on_window_event(desktop::window_event)
        .setup(setup)
        .invoke_handler(tauri::generate_handler![
            desktop::desktop_get_status,
            desktop::desktop_update_settings,
            desktop::desktop_publish_player,
            desktop::desktop_get_lyrics,
            desktop::desktop_subscribe_lyrics,
            desktop::desktop_unsubscribe_lyrics,
            desktop::desktop_player_action,
            desktop::desktop_hide_lyrics,
            benchmark::benchmark_download,
            benchmark::benchmark_probe,
            benchmark::benchmark_load_report,
            benchmark::benchmark_save_report,
            benchmark::benchmark_export,
            commands::fetch_track_lyrics,
            commands::fetch_track_artwork,
            commands::health,
            commands::load_library,
            commands::save_library,
            commands::import_local_tracks,
            commands::resolve_local_path,
            commands::import_backup,
            commands::export_backup,
            commands::import_lyric,
            commands::import_script,
            commands::load_script,
            commands::save_script,
            commands::http_request,
            commands::cancel_request,
            commands::search_music,
            commands::discovery_request,
            commands::approve_source_host,
            commands::approve_source_hosts,
            commands::clear_source_hosts,
            downloads::load_downloads,
            downloads::start_download,
            downloads::cancel_download,
            downloads::resume_download,
            downloads::clear_download,
            commands::register_remote_media,
            commands::revoke_remote_media,
            commands::download_source_script
        ])
        .build(tauri::generate_context!())
        .expect("无法启动 AI LX Music")
        .run(|_app,_event|{
            #[cfg(target_os="macos")]
            if matches!(_event,tauri::RunEvent::Reopen{..}) {desktop::restore_main(_app.clone())}
        });
}
