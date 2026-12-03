#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn pending_host_approval_preserves_partial_file_and_allows_resume() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("partial.part");
        fs::write(&path, b"already downloaded").unwrap();
        let mut task =
            DownloadTask::queued("id", "https://car-er.kuwo.cn/music.flac", "/tmp/music.flac");
        task.temp_path = Some(path.to_string_lossy().into());
        let host = fail_task(&mut task, AppError::new("FAKE_IP_HOST", "car-er.kuwo.cn"));
        assert_eq!(host.as_deref(), Some("car-er.kuwo.cn"));
        assert_eq!(task.status, "interrupted");
        assert_eq!(fs::read(&path).unwrap(), b"already downloaded");
    }

    #[test]
    fn detects_actual_download_container_instead_of_assuming_mp3() {
        assert_eq!(audio_extension(b"\0\0\0 ftypmp42\0\0\0\0").unwrap(), "m4a");
        assert_eq!(audio_extension(b"fLaCsample").unwrap(), "flac");
        assert_eq!(audio_extension(b"ID3sample").unwrap(), "mp3");
        assert_eq!(audio_extension(&[0xff, 0xf1, 0x50, 0x80]).unwrap(), "aac");
        assert!(audio_extension(b"<html>not music</html>").is_err());
    }

    #[test]
    fn recovers_inflight_tasks_as_interrupted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("downloads.json");
        let task = DownloadTask::queued("a", "https://example.com/a.mp3", "/tmp/a.mp3");
        save_tasks(
            &path,
            &[DownloadTask {
                status: "downloading".into(),
                ..task
            }],
        )
        .unwrap();
        let tasks = load_tasks(&path).unwrap();
        assert_eq!(tasks[0].status, "interrupted");
    }

    #[test]
    fn rejects_invalid_destination_and_preserves_atomic_target_rules() {
        assert!(validate_destination(std::path::Path::new("/tmp")).is_err());
        assert!(validate_destination(std::path::Path::new("/tmp/a/../b.mp3")).is_err());
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("song.mp3");
        fs::write(&target, b"existing").unwrap();
        assert!(temp_path(&target, "id").is_ok());
        assert!(target.exists());
    }

    #[test]
    fn resumes_from_existing_temp_file_and_builds_range_header() {
        let dir = tempfile::tempdir().unwrap();
        let destination = dir.path().join("song.mp3");
        let temp = temp_path(&destination, "id").unwrap();
        fs::write(&temp, b"partial").unwrap();
        assert_eq!(resume_offset(&temp).unwrap(), 7);
        assert_eq!(range_header(7), "bytes=7-");
    }

    #[test]
    fn rejects_empty_temp_files_for_resume() {
        let dir = tempfile::tempdir().unwrap();
        let temp = dir.path().join("empty.part");
        fs::write(&temp, b"").unwrap();
        assert_eq!(resume_offset(&temp).unwrap(), 0);
    }

    #[test]
    fn completion_never_overwrites_a_file_created_during_download() {
        let dir = tempfile::tempdir().unwrap();
        let destination = dir.path().join("song.mp3");
        let temp = dir.path().join("download.part");
        fs::write(&temp, b"downloaded").unwrap();
        fs::write(&destination, b"user file").unwrap();
        assert!(publish_download(&temp, &destination).is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"user file");
        assert_eq!(fs::read(&temp).unwrap(), b"downloaded");
    }

    #[test]
    fn concurrent_progress_updates_preserve_all_tasks_on_disk() {
        let dir = tempfile::tempdir().unwrap();
        let state = Arc::new(DownloadState::open(dir.path().join("downloads.json")).unwrap());
        for id in 0..8 {
            state.tasks.lock().unwrap().push(DownloadTask::queued(
                &id.to_string(),
                "https://example.com/a.mp3",
                "/tmp/a.mp3",
            ));
        }
        let barrier = Arc::new(std::sync::Barrier::new(8));
        std::thread::scope(|scope| {
            let mut handles = vec![];
            for id in 0..8 {
                let state = state.clone();
                let barrier = barrier.clone();
                handles.push(scope.spawn(move || {
                    barrier.wait();
                    for progress in 1..=50 {
                        let mut task = DownloadTask::queued(
                            &id.to_string(),
                            "https://example.com/a.mp3",
                            "/tmp/a.mp3",
                        );
                        task.downloaded = progress;
                        update(&state, &task)?;
                    }
                    Ok::<_, AppError>(())
                }));
            }
            for handle in handles {
                handle.join().unwrap().unwrap();
            }
        });
        let tasks = load_tasks(&state.path).unwrap();
        assert_eq!(tasks.len(), 8);
        assert!(tasks.iter().all(|task| task.downloaded == 50));
    }

    #[test]
    fn repeated_resume_keeps_the_first_worker_and_cancel_handle() {
        let dir = tempfile::tempdir().unwrap();
        let state = DownloadState::open(dir.path().join("downloads.json")).unwrap();
        let mut task = DownloadTask::queued("id", "https://example.com/song", "/tmp/song.mp3");
        task.status = "interrupted".into();
        state.tasks.lock().unwrap().push(task);
        let (_, mut cancel) = claim_resume(&state, "id").unwrap();
        assert!(claim_resume(&state, "id").is_err());
        state
            .cancels
            .lock()
            .unwrap()
            .remove("id")
            .unwrap()
            .send(())
            .unwrap();
        assert_eq!(cancel.try_recv(), Ok(()));
        assert_eq!(state.tasks.lock().unwrap()[0].status, "queued");
    }

    #[test]
    fn rejects_mismatched_partial_responses_before_appending() {
        assert!(validate_resume_response(7, 206, Some("bytes 0-9/10")).is_err());
        assert!(validate_resume_response(7, 206, None).is_err());
        assert!(validate_resume_response(7, 206, Some("bytes 7-3/10")).is_err());
        assert!(validate_resume_response(0, 206, Some("bytes 1-9/10")).is_err());
        assert!(validate_resume_response(7, 206, Some("bytes 7-9/10")).unwrap());
        assert!(!validate_resume_response(7, 200, None).unwrap());
        assert!(!validate_resume_response(0, 206, Some("bytes 0-9/10")).unwrap());
    }

    #[test]
    fn limits_active_downloads_to_two() {
        let dir = tempfile::tempdir().unwrap();
        let state = DownloadState::open(dir.path().join("downloads.json")).unwrap();
        assert_eq!(state.permits.available_permits(), 2);
    }
}
use crate::{
    error::{AppError, Result},
    models::Track,
    network::{self, HttpRequest},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Emitter, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;
use tokio::sync::Semaphore;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub track: Track,
    pub url: String,
    pub destination: String,
    pub temp_path: Option<String>,
    pub status: String,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub error: Option<String>,
}
impl DownloadTask {
    #[allow(dead_code)]
    pub fn queued(id: &str, url: &str, destination: &str) -> Self {
        Self {
            id: id.into(),
            track: Track {
                id: id.into(),
                source: "kw".into(),
                source_id: id.into(),
                name: id.into(),
                singer: String::new(),
                album: String::new(),
                duration: 0.0,
                local_path: None,
                artwork: None,
                lyric: None,
                source_data: None,
            },
            url: url.into(),
            destination: destination.into(),
            temp_path: None,
            status: "queued".into(),
            downloaded: 0,
            total: None,
            error: None,
        }
    }
}
pub fn validate_destination(path: &Path) -> Result<()> {
    if path.as_os_str().is_empty() || path.file_name().is_none() || path.parent().is_none() {
        return Err(AppError::new("FILE", "下载目标路径无效"));
    }
    if path.exists() && path.is_dir() {
        return Err(AppError::new("FILE", "下载目标不能是目录"));
    }
    let parent = path.parent().unwrap();
    if !parent.exists() || !parent.is_dir() {
        return Err(AppError::new("FILE", "下载目标目录不存在"));
    }
    if path
        .components()
        .any(|component| matches!(component, std::path::Component::ParentDir))
    {
        return Err(AppError::new("FILE", "下载目标路径不能包含 .."));
    }
    Ok(())
}
pub fn temp_path(destination: &Path, id: &str) -> Result<PathBuf> {
    validate_destination(destination)?;
    let name = destination.file_name().unwrap().to_string_lossy();
    let safe_id: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(64)
        .collect();
    Ok(destination
        .parent()
        .unwrap()
        .join(format!(".{}.{}.part", name, safe_id)))
}
fn resume_offset(path: &Path) -> Result<u64> {
    if !path.exists() {
        return Ok(0);
    }
    fs::metadata(path)
        .map(|metadata| metadata.len())
        .map_err(|e| AppError::new("FILE", e))
}
fn audio_extension(bytes: &[u8]) -> Result<&'static str> {
    if bytes.starts_with(b"fLaC") {
        return Ok("flac");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        return Ok("m4a");
    }
    if bytes.starts_with(b"OggS") {
        return Ok("ogg");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WAVE" {
        return Ok("wav");
    }
    if bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xf6 == 0xf0 {
        return Ok("aac");
    }
    if bytes.starts_with(b"ID3")
        || (bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0)
    {
        return Ok("mp3");
    }
    Err(AppError::new("FORMAT", "下载地址未返回受支持的音频文件"))
}
async fn probe_extension(
    url: &str,
    approved: &std::collections::HashSet<String>,
) -> Result<&'static str> {
    let mut response = network::open_response(
        HttpRequest {
            url: url.into(),
            method: "GET".into(),
            headers: HashMap::from([("Range".into(), "bytes=0-31".into())]),
            body: None,
            body_base64: None,
            timeout_ms: None,
        },
        false,
        approved,
    )
    .await?;
    if !response.status().is_success() {
        return Err(AppError::new(
            "HTTP",
            format!("音频检查返回 HTTP {}", response.status()),
        ));
    }
    let mut bytes = Vec::new();
    while bytes.len() < 32 {
        let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| AppError::new("NETWORK", e))?
        else {
            break;
        };
        bytes.extend_from_slice(&chunk[..chunk.len().min(32 - bytes.len())]);
    }
    audio_extension(&bytes)
}
fn publish_download(temp: &Path, destination: &Path) -> Result<()> {
    fs::hard_link(temp, destination).map_err(|e| AppError::new("FILE", e))?;
    let _ = fs::remove_file(temp);
    Ok(())
}
fn validate_resume_response(offset: u64, status: u16, content_range: Option<&str>) -> Result<bool> {
    if status != 206 {
        return Ok(false);
    }
    let invalid = || AppError::new("RANGE", "服务器返回的续传范围无效");
    let range = content_range
        .and_then(|value| value.strip_prefix("bytes "))
        .ok_or_else(invalid)?;
    let (bounds, total) = range.split_once('/').ok_or_else(invalid)?;
    let (start, end) = bounds.split_once('-').ok_or_else(invalid)?;
    let start: u64 = start.parse().map_err(|_| invalid())?;
    let end: u64 = end.parse().map_err(|_| invalid())?;
    let total: u64 = total.parse().map_err(|_| invalid())?;
    if start != offset || end < start || end >= total || end != total - 1 {
        return Err(invalid());
    }
    Ok(offset > 0)
}
fn range_header(offset: u64) -> String {
    format!("bytes={offset}-")
}
pub fn save_tasks(path: &Path, tasks: &[DownloadTask]) -> Result<()> {
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_vec_pretty(tasks).map_err(|e| AppError::new("DOWNLOADS", e))?;
    fs::write(&tmp, data).map_err(|e| AppError::new("DOWNLOADS", e))?;
    fs::rename(&tmp, path).map_err(|e| AppError::new("DOWNLOADS", e))?;
    Ok(())
}
pub fn load_tasks(path: &Path) -> Result<Vec<DownloadTask>> {
    if !path.exists() {
        return Ok(vec![]);
    }
    let data = fs::read(path).map_err(|e| AppError::new("DOWNLOADS", e))?;
    let mut tasks: Vec<DownloadTask> =
        serde_json::from_slice(&data).map_err(|e| AppError::new("DOWNLOADS", e))?;
    for task in &mut tasks {
        if task.status == "queued" || task.status == "downloading" {
            task.status = "interrupted".into();
        }
    }
    Ok(tasks)
}

pub struct DownloadState {
    pub path: PathBuf,
    pub tasks: Arc<Mutex<Vec<DownloadTask>>>,
    pub cancels: Arc<Mutex<HashMap<String, oneshot::Sender<()>>>>,
    pub permits: Arc<Semaphore>,
}
impl DownloadState {
    pub fn open(path: PathBuf) -> Result<Self> {
        let tasks = load_tasks(&path)?;
        Ok(Self {
            path,
            tasks: Arc::new(Mutex::new(tasks)),
            cancels: Arc::new(Mutex::new(HashMap::new())),
            permits: Arc::new(Semaphore::new(2)),
        })
    }
}
fn emit(app: &AppHandle, task: &DownloadTask) {
    let _ = app.emit("download-updated", task);
}
fn persist(state: &DownloadState) -> Result<()> {
    let tasks = state.tasks.lock().map_err(|e| AppError::new("LOCK", e))?;
    save_tasks(&state.path, &tasks)
}
fn update(state: &DownloadState, task: &DownloadTask) -> Result<()> {
    let mut tasks = state.tasks.lock().map_err(|e| AppError::new("LOCK", e))?;
    if let Some(existing) = tasks.iter_mut().find(|item| item.id == task.id) {
        *existing = task.clone();
    }
    drop(tasks);
    persist(state)
}
fn fail_task(task: &mut DownloadTask, error: AppError) -> Option<String> {
    if error.code == "FAKE_IP_HOST" {
        task.status = "interrupted".into();
        task.error = Some(format!("请到设置授权 {} 后继续下载", error.message));
        return Some(error.message);
    }
    if let Some(path) = &task.temp_path {
        let _ = fs::remove_file(path);
    }
    task.status = if error.code == "CANCELLED" {
        "cancelled".into()
    } else {
        "failed".into()
    };
    task.error = Some(error.message);
    None
}

async fn run_download(
    app: AppHandle,
    state: Arc<DownloadState>,
    task: DownloadTask,
    cancel: oneshot::Receiver<()>,
    approved_hosts: std::collections::HashSet<String>,
) {
    let progress_app = app.clone();
    transfer_download(
        state,
        task,
        cancel,
        approved_hosts,
        move |task| emit(&progress_app, task),
        move |host| {
            let _ = app.emit("download-host-approval", host);
        },
    )
    .await;
}
async fn transfer_download(
    state: Arc<DownloadState>,
    mut task: DownloadTask,
    cancel: oneshot::Receiver<()>,
    approved_hosts: std::collections::HashSet<String>,
    progress: impl Fn(&DownloadTask),
    host_approval: impl Fn(String),
) {
    let result: Result<()> = async {
        tokio::pin!(cancel);
        let destination = PathBuf::from(&task.destination);
        let temp = temp_path(&destination, &task.id)?;
        if destination.exists() {
            return Err(AppError::new("FILE", "目标文件已存在"));
        }
        task.temp_path = Some(temp.to_string_lossy().into());
        let _permit = tokio::select! {
            permit = state.permits.clone().acquire_owned() => permit.map_err(|_| AppError::new("DOWNLOAD", "下载队列已停止"))?,
            _ = &mut cancel => return Err(AppError::new("CANCELLED", "下载已取消")),
        };
        task.status = "downloading".into();
        update(&state, &task)?;
        progress(&task);
        let offset = resume_offset(&temp)?;
        task.downloaded = offset;
        let mut headers = HashMap::new();
        if offset > 0 { headers.insert("Range".into(), range_header(offset)); }
        let request = HttpRequest {
            url: task.url.clone(),
            method: "GET".into(),
            headers,
            body: None,
            body_base64: None,
            timeout_ms: None,
        };
        let mut response = tokio::select! {
            result = network::open_stream_response(request, &approved_hosts) => result?,
            _ = &mut cancel => return Err(AppError::new("CANCELLED", "下载已取消")),
        };
        if !response.status().is_success() && response.status().as_u16() != 206 {
            return Err(AppError::new(
                "HTTP",
                format!("下载返回 HTTP {}", response.status()),
            ));
        }
        let resumed = validate_resume_response(
            offset, response.status().as_u16(),
            response.headers().get("content-range").and_then(|value| value.to_str().ok()),
        )?;
        if !resumed { task.downloaded = 0; }
        task.total = response.content_length().map(|length| if resumed { offset + length } else { length });
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true);
        if resumed { options.append(true); } else { options.truncate(true); }
        let mut file = options.open(&temp)
            .map_err(|e| AppError::new("FILE", e))?;
        loop {
            let chunk = tokio::select! {
                value = response.chunk() => value.map_err(|e| AppError::new("NETWORK", e))?,
                _ = &mut cancel => return Err(AppError::new("CANCELLED", "下载已取消")),
            };
            let Some(chunk) = chunk else { break };
            use std::io::Write;
            file.write_all(&chunk)
                .map_err(|e| AppError::new("FILE", e))?;
            task.downloaded += chunk.len() as u64;
            update(&state, &task)?;
            progress(&task);
        }
        file.sync_all().map_err(|e| AppError::new("FILE", e))?;
        publish_download(&temp, &destination)?;
        task.temp_path = None;
        task.status = "completed".into();
        update(&state, &task)?;
        progress(&task);
        Ok(())
    }
    .await;
    if let Err(error) = result {
        if let Some(host) = fail_task(&mut task, error) {
            host_approval(host);
        }
        let _ = update(&state, &task);
        progress(&task);
    }
    let _ = state.cancels.lock().map(|mut map| map.remove(&task.id));
}

#[tauri::command]
pub async fn load_downloads(
    window: WebviewWindow,
    state: State<'_, DownloadState>,
) -> Result<Vec<DownloadTask>> {
    if window.label() != "main" {
        return Err(AppError::new("PERMISSION", "不允许的调用窗口"));
    }
    Ok(state
        .tasks
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone())
}

#[tauri::command]
pub async fn start_download(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, DownloadState>,
    hosts: State<'_, crate::commands::SourceHosts>,
    task_id: String,
    track: Track,
    url: String,
) -> Result<DownloadTask> {
    if window.label() != "main" {
        return Err(AppError::new("PERMISSION", "不允许的调用窗口"));
    }
    let parsed = reqwest::Url::parse(&url).map_err(|e| AppError::new("URL", e))?;
    if !["http", "https"].contains(&parsed.scheme())
        || parsed.username() != ""
        || parsed.password().is_some()
    {
        return Err(AppError::new("URL", "仅支持公开 HTTP/HTTPS 下载地址"));
    }
    let approved = hosts
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone();
    let extension = probe_extension(&url, &approved).await?;
    let name = format!("{} - {}.{extension}", track.singer, track.name)
        .chars()
        .filter(|c| !['/', '\\', ':', '*', '?', '"', '<', '>', '|'].contains(c))
        .collect::<String>();
    let Some(file) = app.dialog().file().set_file_name(name).blocking_save_file() else {
        return Err(AppError::new("CANCELLED", "已取消选择下载位置"));
    };
    let destination = file.into_path().map_err(|e| AppError::new("FILE", e))?;
    validate_destination(&destination)?;
    let task = DownloadTask {
        id: task_id,
        track,
        url,
        destination: destination.to_string_lossy().into(),
        temp_path: None,
        status: "queued".into(),
        downloaded: 0,
        total: None,
        error: None,
    };
    {
        let mut tasks = state.tasks.lock().map_err(|e| AppError::new("LOCK", e))?;
        if tasks.iter().any(|item| item.id == task.id) {
            return Err(AppError::new("DOWNLOAD", "下载任务已存在"));
        }
        tasks.push(task.clone());
    }
    persist(&state)?;
    emit(&app, &task);
    let (tx, rx) = oneshot::channel();
    state
        .cancels
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .insert(task.id.clone(), tx);
    let state_arc = Arc::new(DownloadState {
        path: state.path.clone(),
        tasks: state.tasks.clone(),
        cancels: state.cancels.clone(),
        permits: state.permits.clone(),
    });
    tauri::async_runtime::spawn(run_download(app, state_arc, task.clone(), rx, approved));
    Ok(task)
}

#[tauri::command]
pub fn cancel_download(
    window: WebviewWindow,
    state: State<'_, DownloadState>,
    task_id: String,
) -> Result<()> {
    if window.label() != "main" {
        return Err(AppError::new("PERMISSION", "不允许的调用窗口"));
    }
    if let Some(sender) = state
        .cancels
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .remove(&task_id)
    {
        let _ = sender.send(());
    }
    Ok(())
}

fn claim_resume(
    state: &DownloadState,
    task_id: &str,
) -> Result<(DownloadTask, oneshot::Receiver<()>)> {
    let mut cancels = state.cancels.lock().map_err(|e| AppError::new("LOCK", e))?;
    if cancels.contains_key(task_id) {
        return Err(AppError::new("DOWNLOAD", "下载任务已在队列中"));
    }
    let mut tasks = state.tasks.lock().map_err(|e| AppError::new("LOCK", e))?;
    let index = tasks
        .iter()
        .position(|item| item.id == task_id && item.status == "interrupted")
        .ok_or_else(|| AppError::new("DOWNLOAD", "找不到可恢复的下载任务"))?;
    tasks[index].status = "queued".into();
    if let Err(error) = save_tasks(&state.path, &tasks) {
        tasks[index].status = "interrupted".into();
        return Err(error);
    }
    let task = tasks[index].clone();
    let (tx, rx) = oneshot::channel();
    cancels.insert(task.id.clone(), tx);
    Ok((task, rx))
}

#[tauri::command]
pub fn resume_download(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, DownloadState>,
    hosts: State<'_, crate::commands::SourceHosts>,
    task_id: String,
) -> Result<()> {
    if window.label() != "main" {
        return Err(AppError::new("PERMISSION", "不允许的调用窗口"));
    }
    let (task, rx) = claim_resume(&state, &task_id)?;
    emit(&app, &task);
    let state_arc = Arc::new(DownloadState {
        path: state.path.clone(),
        tasks: state.tasks.clone(),
        cancels: state.cancels.clone(),
        permits: state.permits.clone(),
    });
    let approved = hosts
        .0
        .lock()
        .map_err(|e| AppError::new("LOCK", e))?
        .clone();
    tauri::async_runtime::spawn(run_download(app, state_arc, task, rx, approved));
    Ok(())
}

#[tauri::command]
pub fn clear_download(
    window: WebviewWindow,
    state: State<'_, DownloadState>,
    task_id: String,
) -> Result<()> {
    if window.label() != "main" {
        return Err(AppError::new("PERMISSION", "不允许的调用窗口"));
    }
    let mut tasks = state.tasks.lock().map_err(|e| AppError::new("LOCK", e))?;
    if let Some(task) = tasks.iter().find(|item| item.id == task_id) {
        if task.status == "queued" || task.status == "downloading" {
            return Err(AppError::new("DOWNLOAD", "下载进行中不能清理"));
        }
        if let Some(path) = &task.temp_path {
            let _ = fs::remove_file(path);
        }
    }
    tasks.retain(|item| item.id != task_id);
    drop(tasks);
    persist(&state)
}

#[cfg(test)]
mod live_download_tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires public CC0 audio network"]
    async fn cancels_real_transfer_after_received_bytes_and_cleans_partial_file() {
        let dir = tempfile::tempdir().unwrap();
        let state = Arc::new(DownloadState::open(dir.path().join("downloads.json")).unwrap());
        let destination = dir.path().join("cancelled.mp3");
        let task = DownloadTask::queued(
            "live-cancel",
            "https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3",
            destination.to_str().unwrap(),
        );
        state.tasks.lock().unwrap().push(task.clone());
        let (tx, rx) = oneshot::channel();
        state.cancels.lock().unwrap().insert(task.id.clone(), tx);
        let received = std::sync::atomic::AtomicU64::new(0);
        transfer_download(
            state.clone(),
            task.clone(),
            rx,
            std::collections::HashSet::from(["interactive-examples.mdn.mozilla.net".into()]),
            |progress| {
                if progress.status == "downloading" && progress.downloaded > 0 {
                    received.store(progress.downloaded, std::sync::atomic::Ordering::SeqCst);
                    if let Some(sender) = state.cancels.lock().unwrap().remove("live-cancel") {
                        let _ = sender.send(());
                    }
                }
            },
            |_| {},
        )
        .await;
        assert!(received.load(std::sync::atomic::Ordering::SeqCst) > 0);
        let tasks = load_tasks(&state.path).unwrap();
        assert_eq!(tasks[0].status, "cancelled");
        assert!(!destination.exists());
        assert!(!temp_path(&destination, &task.id).unwrap().exists());
    }
}
