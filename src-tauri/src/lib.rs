mod commands;
mod db;
mod error;
mod media;
mod models;
mod network;
use tauri::Manager;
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
 .setup(|app| { let dir=app.path().app_data_dir()?; std::fs::create_dir_all(&dir)?;
 let db=db::Database::open(&dir.join("library.sqlite3")).map_err(|e|std::io::Error::other(e.message))?;
 for path in db.grants().map_err(|e|std::io::Error::other(e.message))? { if let Ok(canonical)=media::canonical_audio(std::path::Path::new(&path)) { if canonical.to_string_lossy()==path { app.asset_protocol_scope().allow_file(canonical)?; } } }
 app.manage(commands::AppState {db:std::sync::Arc::new(std::sync::Mutex::new(db))}); Ok(()) })
 .invoke_handler(tauri::generate_handler![commands::health,commands::load_library,commands::save_library,commands::import_local_tracks,commands::resolve_local_path,commands::import_backup,commands::export_backup,commands::import_lyric,commands::import_script,commands::load_script,commands::save_script,commands::http_request,commands::cancel_request,commands::search_music,commands::approve_source_host,commands::clear_source_hosts])
 .run(tauri::generate_context!()).expect("无法启动 AI LX Music");
}
