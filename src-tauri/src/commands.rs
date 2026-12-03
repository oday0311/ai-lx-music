use crate::{
    db::Database,
    error::{AppError, Result},
    models::{LibrarySnapshot, Track},
};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
pub struct AppState {
    pub db: Arc<Mutex<Database>>,
}
pub fn main_only(window: &WebviewWindow) -> Result<()> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err(AppError::new("PERMISSION", "不允许的调用窗口"))
    }
}
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
pub fn health(window: WebviewWindow) -> Result<String> {
    main_only(&window)?;
    Ok(format!(
        "AI LX Music {} · Tauri 2",
        env!("CARGO_PKG_VERSION")
    ))
}
#[tauri::command]
pub async fn load_library(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<LibrarySnapshot> {
    main_only(&window)?;
    let db = state.db.clone();
    blocking(move || db.lock().map_err(|e| AppError::new("LOCK", e))?.load()).await
}
#[tauri::command]
pub async fn save_library(
    window: WebviewWindow,
    state: State<'_, AppState>,
    snapshot: LibrarySnapshot,
) -> Result<()> {
    main_only(&window)?;
    let db = state.db.clone();
    blocking(move || {
        db.lock()
            .map_err(|e| AppError::new("LOCK", e))?
            .save(&snapshot)
    })
    .await
}
#[tauri::command]
pub async fn import_local_tracks(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<Track>> {
    main_only(&window)?;
    let db = state.db.clone();
    blocking(move || {
        let Some(files) = app
            .dialog()
            .file()
            .add_filter("音频", &["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus"])
            .blocking_pick_files()
        else {
            return Ok(vec![]);
        };
        let mut tracks = vec![];
        for file in files {
            let path = crate::media::canonical_audio(
                &file.into_path().map_err(|e| AppError::new("FILE", e))?,
            )?;
            let path_str = path.to_string_lossy().to_string();
            app.asset_protocol_scope()
                .allow_file(&path)
                .map_err(|e| AppError::new("SCOPE", e))?;
            db.lock()
                .map_err(|e| AppError::new("LOCK", e))?
                .grant(&path_str)?;
            tracks.push(Track {
                id: format!("local:{}", path_str),
                source: "local".into(),
                source_id: path_str.clone(),
                name: path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into(),
                singer: "本地音乐".into(),
                album: String::new(),
                duration: 0.0,
                local_path: Some(path_str),
                artwork: None,
                lyric: None,
                source_data: None,
            });
        }
        Ok(tracks)
    })
    .await
}
#[tauri::command]
pub async fn resolve_local_path(
    window: WebviewWindow,
    state: State<'_, AppState>,
    path: String,
) -> Result<String> {
    main_only(&window)?;
    let db = state.db.clone();
    blocking(move || {
        let canonical = crate::media::canonical_audio(std::path::Path::new(&path))?
            .to_string_lossy()
            .to_string();
        if !db
            .lock()
            .map_err(|e| AppError::new("LOCK", e))?
            .has_grant(&canonical)?
        {
            return Err(AppError::new("PERMISSION", "请重新导入该歌曲以授权访问"));
        }
        Ok(canonical)
    })
    .await
}
fn selected_text(app: &AppHandle, label: &str, ext: &[&str], limit: u64) -> Result<Option<String>> {
    let Some(file) = app
        .dialog()
        .file()
        .add_filter(label, ext)
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| AppError::new("FILE", e))?;
    if std::fs::metadata(&path)
        .map_err(|e| AppError::new("FILE", e))?
        .len()
        > limit
    {
        return Err(AppError::new("SIZE", "所选文件过大"));
    }
    Ok(Some(
        std::fs::read_to_string(path).map_err(|e| AppError::new("FILE", e))?,
    ))
}
#[tauri::command]
pub async fn import_backup(
    window: WebviewWindow,
    app: AppHandle,
) -> Result<Option<LibrarySnapshot>> {
    main_only(&window)?;
    blocking(move || {
        let Some(text) = selected_text(&app, "歌单备份", &["json"], 16 * 1024 * 1024)? else {
            return Ok(None);
        };
        let value: LibrarySnapshot =
            serde_json::from_str(&text).map_err(|e| AppError::new("BACKUP", e))?;
        value.validate()?;
        Ok(Some(value))
    })
    .await
}
#[tauri::command]
pub async fn export_backup(
    window: WebviewWindow,
    app: AppHandle,
    snapshot: LibrarySnapshot,
) -> Result<bool> {
    main_only(&window)?;
    snapshot.validate()?;
    blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("歌单备份", &["json"])
            .set_file_name("ai-lx-music-backup.json")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|e| AppError::new("FILE", e))?;
        let text =
            serde_json::to_string_pretty(&snapshot).map_err(|e| AppError::new("BACKUP", e))?;
        std::fs::write(path, text).map_err(|e| AppError::new("FILE", e))?;
        Ok(true)
    })
    .await
}
#[tauri::command]
pub async fn import_lyric(window: WebviewWindow, app: AppHandle) -> Result<Option<String>> {
    main_only(&window)?;
    blocking(move || selected_text(&app, "LRC 歌词", &["lrc"], 300000)).await
}
#[tauri::command]
pub async fn import_script(window: WebviewWindow, app: AppHandle) -> Result<Option<String>> {
    main_only(&window)?;
    blocking(move || selected_text(&app, "自定义音源", &["js"], 2 * 1024 * 1024)).await
}
#[tauri::command]
pub async fn load_script(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Option<String>> {
    main_only(&window)?;
    let db = state.db.clone();
    blocking(move || db.lock().map_err(|e| AppError::new("LOCK", e))?.script()).await
}
#[tauri::command]
pub async fn save_script(
    window: WebviewWindow,
    state: State<'_, AppState>,
    script: String,
) -> Result<()> {
    main_only(&window)?;
    if script.len() > 2 * 1024 * 1024 {
        return Err(AppError::new("SIZE", "脚本超过 2 MB"));
    }
    let db = state.db.clone();
    blocking(move || {
        db.lock()
            .map_err(|e| AppError::new("LOCK", e))?
            .save_script(&script)
    })
    .await
}
pub struct Requests(pub Mutex<std::collections::HashMap<String, tokio::sync::oneshot::Sender<()>>>);
pub struct SourceHosts(pub Mutex<std::collections::HashSet<String>>);
#[tauri::command]
pub fn approve_source_host(
    window: WebviewWindow,
    state: State<'_, SourceHosts>,
    host: String,
) -> Result<()> {
    main_only(&window)?;
    validate_source_host(&host)?;
    state
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .insert(host);
    Ok(())
}

fn validate_source_host(host: &str) -> Result<()> {
    let parsed =
        reqwest::Url::parse(&format!("https://{host}")).map_err(|e| AppError::new("HOST", e))?;
    if parsed.host_str() != Some(host)
        || host.len() > 253
        || !host.contains('.')
        || host.parse::<std::net::IpAddr>().is_ok()
        || parsed.path() != "/"
        || parsed.port().is_some()
    {
        return Err(AppError::new("HOST", "无效的域名"));
    }
    Ok(())
}

fn approve_hosts(state: &SourceHosts, hosts: Vec<String>) -> Result<()> {
    if hosts.len() > 256 {
        return Err(AppError::new("LIMIT", "每批最多授权 256 个域名"));
    }
    for host in &hosts {
        validate_source_host(host)?;
    }
    state
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .extend(hosts);
    Ok(())
}

#[tauri::command]
pub fn approve_source_hosts(
    window: WebviewWindow,
    state: State<'_, SourceHosts>,
    hosts: Vec<String>,
) -> Result<()> {
    main_only(&window)?;
    approve_hosts(&state, hosts)
}
#[tauri::command]
pub fn clear_source_hosts(window: WebviewWindow, state: State<'_, SourceHosts>) -> Result<()> {
    main_only(&window)?;
    state
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clear();
    Ok(())
}
#[tauri::command]
pub async fn http_request(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    request: crate::network::HttpRequest,
    hosts: State<'_, SourceHosts>,
) -> Result<crate::network::HttpResponse> {
    main_only(&window)?;
    let timeout = crate::network::request_timeout(&request)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests.0.lock().map_err(|e| AppError::new("LOCK", e))?;
        if map.len() >= 32 || request_id.len() > 100 {
            return Err(AppError::new("LIMIT", "并发请求过多"));
        }
        if map.contains_key(&request_id) {
            return Err(AppError::new("REQUEST_ID", "重复请求编号"));
        }
        map.insert(request_id.clone(), tx);
    }
    let approved = hosts
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone();
    let result = tokio::select! {value=crate::network::fetch_approved(request,&approved)=>value,_=rx=>Err(AppError::new("CANCELLED","请求已取消")),_=tokio::time::sleep(timeout)=>Err(AppError::new("TIMEOUT","请求超时"))};
    requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&request_id);
    result
}
#[tauri::command]
pub fn cancel_request(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
) -> Result<()> {
    main_only(&window)?;
    cancel_registered(&requests, &request_id)
}

fn cancel_registered(requests: &Requests, request_id: &str) -> Result<()> {
    if let Some(tx) = requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .get_mut(request_id)
    {
        // Keep the ID reserved until the original command cleans up its slot.
        // Removing it here would let that cleanup delete a newer request's sender.
        let (placeholder, _) = tokio::sync::oneshot::channel();
        let original = std::mem::replace(tx, placeholder);
        let _ = original.send(());
    }
    Ok(())
}
#[tauri::command]
pub async fn search_music(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    source: String,
    query: String,
    page: u32,
) -> Result<serde_json::Value> {
    main_only(&window)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests.0.lock().map_err(|e| AppError::new("LOCK", e))?;
        if map.len() >= 32 || request_id.len() > 100 {
            return Err(AppError::new("LIMIT", "并发请求过多"));
        }
        if map.contains_key(&request_id) {
            return Err(AppError::new("REQUEST_ID", "重复请求编号"));
        }
        map.insert(request_id.clone(), tx);
    }
    let result = tokio::select! {value=crate::network::search(&source,&query,page)=>value,_=rx=>Err(AppError::new("CANCELLED","请求已取消")),_=tokio::time::sleep(std::time::Duration::from_secs(20))=>Err(AppError::new("TIMEOUT","请求超时"))};
    requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&request_id);
    result
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn discovery_request(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    source: String,
    operation: String,
    id: String,
    sort: String,
    page: u32,
) -> Result<serde_json::Value> {
    main_only(&window)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests.0.lock().map_err(|e| AppError::new("LOCK", e))?;
        if map.len() >= 32 || request_id.len() > 100 {
            return Err(AppError::new("LIMIT", "并发请求过多"));
        }
        if map.contains_key(&request_id) {
            return Err(AppError::new("REQUEST_ID", "重复请求编号"));
        }
        map.insert(request_id.clone(), tx);
    }
    let result = tokio::select! {value=crate::discovery::request(&source,&operation,&id,&sort,page)=>value,_=rx=>Err(AppError::new("CANCELLED","请求已取消")),_=tokio::time::sleep(std::time::Duration::from_secs(20))=>Err(AppError::new("TIMEOUT","请求超时"))};
    requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&request_id);
    result
}

#[tauri::command]
pub async fn register_remote_media(
    window: WebviewWindow,
    proxy: State<'_, crate::media_proxy::MediaProxy>,
    hosts: State<'_, SourceHosts>,
    url: String,
) -> Result<String> {
    main_only(&window)?;
    let approved = hosts
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone();
    proxy.register(url, approved).await
}
#[tauri::command]
pub fn revoke_remote_media(
    window: WebviewWindow,
    proxy: State<'_, crate::media_proxy::MediaProxy>,
    url: String,
) -> Result<()> {
    main_only(&window)?;
    proxy.revoke(&url)
}

#[tauri::command]
pub async fn download_source_script(
    window: WebviewWindow,
    name: String,
) -> Result<serde_json::Value> {
    main_only(&window)?;
    tokio::time::timeout(
        std::time::Duration::from_secs(20),
        crate::network::latest_source(&name),
    )
    .await
    .map_err(|_| AppError::new("TIMEOUT", "下载音源脚本超时"))?
}

#[cfg(test)]
mod cancellation_tests {
    use super::*;
    #[test]
    fn cancellation_reserves_id_until_cleanup_and_is_repeatable() {
        let requests = Requests(Mutex::new(std::collections::HashMap::new()));
        let (tx, mut rx) = tokio::sync::oneshot::channel();
        requests.0.lock().unwrap().insert("shared-id".into(), tx);
        cancel_registered(&requests, "shared-id").unwrap();
        assert_eq!(rx.try_recv(), Ok(()));
        assert!(
            requests.0.lock().unwrap().contains_key("shared-id"),
            "cancelled ID must remain occupied until its command exits"
        );
        cancel_registered(&requests, "shared-id").unwrap();
        assert!(requests.0.lock().unwrap().contains_key("shared-id"));
        requests.0.lock().unwrap().remove("shared-id");
        let (tx, mut next_rx) = tokio::sync::oneshot::channel();
        assert!(requests
            .0
            .lock()
            .unwrap()
            .insert("shared-id".into(), tx)
            .is_none());
        assert_eq!(
            next_rx.try_recv(),
            Err(tokio::sync::oneshot::error::TryRecvError::Empty)
        );
        cancel_registered(&requests, "unknown").unwrap();
    }
}

#[tauri::command]
pub async fn fetch_track_lyrics(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    track: Track,
) -> Result<crate::metadata::LyricPayload> {
    main_only(&window)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests.0.lock().map_err(|e| AppError::new("LOCK", e))?;
        if map.len() >= 32 || request_id.is_empty() || request_id.len() > 100 {
            return Err(AppError::new("LIMIT", "请求编号无效或并发过多"));
        }
        if map.contains_key(&request_id) {
            return Err(AppError::new("REQUEST_ID", "重复请求编号"));
        }
        map.insert(request_id.clone(), tx);
    }
    let result = tokio::select! {value=crate::metadata::lyrics(&track)=>value,_=rx=>Err(AppError::new("CANCELLED","请求已取消")),_=tokio::time::sleep(std::time::Duration::from_secs(20))=>Err(AppError::new("TIMEOUT","请求超时"))};
    requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&request_id);
    result
}

#[tauri::command]
pub async fn fetch_track_artwork(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    track: Track,
    hosts: State<'_, SourceHosts>,
    url: Option<String>,
) -> Result<Option<String>> {
    main_only(&window)?;
    let approved = hosts
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests.0.lock().map_err(|e| AppError::new("LOCK", e))?;
        if map.len() >= 32 || request_id.is_empty() || request_id.len() > 100 {
            return Err(AppError::new("LIMIT", "请求编号无效或并发过多"));
        }
        if map.contains_key(&request_id) {
            return Err(AppError::new("REQUEST_ID", "重复请求编号"));
        }
        map.insert(request_id.clone(), tx);
    }
    let result = tokio::select! {value=crate::metadata::artwork(&track, url.as_deref(), &approved)=>value,_=rx=>Err(AppError::new("CANCELLED","请求已取消")),_=tokio::time::sleep(std::time::Duration::from_secs(20))=>Err(AppError::new("TIMEOUT","请求超时"))};
    requests
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&request_id);
    result
}

#[cfg(test)]
mod source_host_approval_tests {
    use super::*;
    fn state() -> SourceHosts {
        SourceHosts(Mutex::new(std::collections::HashSet::from([
            "existing.example".into(),
        ])))
    }
    #[test]
    fn bulk_deduplicates_and_preserves_existing_hosts() {
        let state = state();
        approve_hosts(&state, vec!["new.example".into(), "new.example".into()]).unwrap();
        assert_eq!(state.0.lock().unwrap().len(), 2);
    }
    #[test]
    fn invalid_late_host_leaves_approvals_unchanged() {
        let state = state();
        let before = state.0.lock().unwrap().clone();
        assert!(approve_hosts(&state, vec!["new.example".into(), "127.0.0.1".into()]).is_err());
        assert_eq!(*state.0.lock().unwrap(), before);
    }
    #[test]
    fn bulk_limit_counts_input_before_deduplication() {
        let state = state();
        approve_hosts(
            &state,
            (0..256).map(|i| format!("host{i}.example")).collect(),
        )
        .unwrap();
        assert_eq!(state.0.lock().unwrap().len(), 257);
        let before = state.0.lock().unwrap().clone();
        assert!(approve_hosts(&state, vec!["extra.example".into(); 257]).is_err());
        assert_eq!(*state.0.lock().unwrap(), before);
        approve_hosts(&state, vec![]).unwrap();
        assert_eq!(*state.0.lock().unwrap(), before);
    }
    #[test]
    fn shared_validation_preserves_single_host_rules() {
        for host in ["music.example", "sub.music.example"] {
            validate_source_host(host).unwrap();
        }
        for host in [
            "",
            "localhost",
            "127.0.0.1",
            "[::1]",
            "https://music.example",
            "music.example/path",
            "music.example:443",
            "user@music.example",
            "MUSIC.example",
            "music.example?x=1",
            "music.example#frag",
        ] {
            assert!(validate_source_host(host).is_err(), "{host}");
        }
        assert!(validate_source_host(&format!("{}.example", "a".repeat(254))).is_err());
    }
}
