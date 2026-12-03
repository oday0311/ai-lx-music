use crate::{
    commands::{main_only, Requests, SourceHosts},
    error::{AppError, Result},
    network,
};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    future::Future,
    io::Write,
    path::Path,
    time::Duration,
};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
const LIMIT: usize = 2 * 1024 * 1024;
const REPORT_FILE: &str = "source-benchmark-latest.json";
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    passed: bool,
    reason: String,
    sample_bytes: usize,
    total_bytes: Option<u64>,
    content_type: String,
    status: u16,
}
fn total_length(range: Option<&str>, length: Option<u64>, status: u16) -> Option<u64> {
    if status == 206 {
        range
            .and_then(|r| r.strip_prefix("bytes "))
            .and_then(|r| r.rsplit_once('/'))
            .and_then(|(_, n)| n.parse().ok())
    } else {
        length
    }
}
fn inspect_audio(
    status: u16,
    content_type: &str,
    total: Option<u64>,
    bytes: &[u8],
    duration: f64,
) -> ProbeResult {
    let mime = content_type.to_ascii_lowercase();
    let signature = bytes.starts_with(b"ID3")
        || bytes.starts_with(b"fLaC")
        || bytes.starts_with(b"OggS")
        || (bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WAVE")
        || (bytes.len() > 12 && &bytes[4..8] == b"ftyp")
        || (bytes.len() > 2 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0);
    let reason = if !duration.is_finite() || duration < 0.0 || duration > 86400.0 {
        "无效的歌曲时长"
    } else if status != 200 && status != 206 {
        "音频服务器返回错误状态"
    } else if bytes.is_empty() {
        "音频内容为空"
    } else if mime.starts_with("text/")
        || mime.contains("json")
        || mime.contains("html")
        || !signature
    {
        "未检测到受支持的音频文件头"
    } else if total.is_some_and(|n| n < (duration * 3000.0).max(128000.0) as u64) {
        "文件过短，疑似试听片段"
    } else if total.is_none() {
        "音频文件头有效；服务器未提供完整长度，无法排除试听"
    } else {
        "音频文件头与长度校验通过"
    };
    let passed = reason.starts_with("音频文件头");
    ProbeResult {
        passed,
        reason: reason.into(),
        sample_bytes: bytes.len(),
        total_bytes: total,
        content_type: content_type.chars().take(120).collect(),
        status,
    }
}
async fn probe(url: String, duration: f64, approved: &HashSet<String>) -> Result<ProbeResult> {
    if !duration.is_finite() || !(0.0..=86400.0).contains(&duration) {
        return Err(AppError::new("DURATION", "无效的歌曲时长"));
    }
    let mut response = network::open_response(
        network::HttpRequest {
            url,
            method: "GET".into(),
            headers: HashMap::from([
                ("Range".into(), "bytes=0-65535".into()),
                ("Accept-Encoding".into(), "identity".into()),
            ]),
            body: None,
            body_base64: None,
            timeout_ms: None,
        },
        false,
        approved,
    )
    .await?;
    let status = response.status().as_u16();
    let mime = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let total = total_length(
        response
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok()),
        response.content_length(),
        status,
    );
    let mut bytes = Vec::with_capacity(65536);
    while bytes.len() < 65536 {
        match response
            .chunk()
            .await
            .map_err(|_| AppError::new("NETWORK", "读取音频样本失败"))?
        {
            Some(chunk) => bytes.extend_from_slice(&chunk[..chunk.len().min(65536 - bytes.len())]),
            None => break,
        }
    }
    Ok(inspect_audio(status, &mime, total, &bytes, duration))
}
struct Slot<'a> {
    requests: &'a Requests,
    id: String,
}
impl Drop for Slot<'_> {
    fn drop(&mut self) {
        if let Ok(mut map) = self.requests.0.lock() {
            map.remove(&self.id);
        }
    }
}
async fn cancellable<T>(
    requests: &Requests,
    id: String,
    timeout: Duration,
    operation: impl Future<Output = Result<T>>,
) -> Result<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut map = requests
            .0
            .lock()
            .map_err(|_| AppError::new("LOCK", "请求锁失败"))?;
        if !id.starts_with("benchmark-")
            || id.len() > 100
            || map.len() >= 32
            || map.contains_key(&id)
        {
            return Err(AppError::new("LIMIT", "测试请求编号无效或并发过多"));
        }
        map.insert(id.clone(), tx);
    }
    let _slot = Slot { requests, id };
    tokio::select! {result=operation=>result,_=rx=>Err(AppError::new("CANCELLED","测试请求已取消")),_=tokio::time::sleep(timeout)=>Err(AppError::new("TIMEOUT","测试请求超时"))}
}
fn validate_report(value: &Value) -> Result<()> {
    let valid = value.get("version").and_then(Value::as_u64) == Some(1)
        && value
            .get("runId")
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty() && s.len() < 100)
        && value.get("startedAt").and_then(Value::as_str).is_some()
        && matches!(
            value.get("status").and_then(Value::as_str),
            Some("completed" | "cancelled")
        )
        && value.get("quality").and_then(Value::as_str) == Some("128k")
        && value
            .get("rounds")
            .and_then(Value::as_u64)
            .is_some_and(|n| (1..=3).contains(&n))
        && value
            .get("samples")
            .and_then(Value::as_array)
            .is_some_and(|a| a.len() <= 20)
        && value
            .get("rows")
            .and_then(Value::as_array)
            .is_some_and(|a| a.len() <= 19);
    if !valid
        || serde_json::to_vec(value)
            .map_err(|e| AppError::new("REPORT", e))?
            .len()
            > LIMIT
    {
        return Err(AppError::new("REPORT", "测试报告格式无效或超过 2 MB"));
    }
    Ok(())
}
fn save_report(dir: &Path, value: &Value) -> Result<()> {
    validate_report(value)?;
    std::fs::create_dir_all(dir).map_err(|e| AppError::new("FILE", e))?;
    let tmp = dir.join(format!(".benchmark-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| AppError::new("FILE", e))?;
        file.write_all(&serde_json::to_vec_pretty(value).map_err(|e| AppError::new("REPORT", e))?)
            .map_err(|e| AppError::new("FILE", e))?;
        file.sync_all().map_err(|e| AppError::new("FILE", e))?;
        std::fs::rename(&tmp, dir.join(REPORT_FILE)).map_err(|e| AppError::new("FILE", e))
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    result
}
fn load_report(dir: &Path) -> Result<Option<Value>> {
    let path = dir.join(REPORT_FILE);
    if !path.exists() {
        return Ok(None);
    }
    if std::fs::metadata(&path)
        .map_err(|e| AppError::new("FILE", e))?
        .len()
        > LIMIT as u64
    {
        return Err(AppError::new("REPORT", "报告过大"));
    }
    let value = serde_json::from_slice(&std::fs::read(path).map_err(|e| AppError::new("FILE", e))?)
        .map_err(|e| AppError::new("REPORT", e))?;
    validate_report(&value)?;
    Ok(Some(value))
}
#[tauri::command]
pub async fn benchmark_download(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    request_id: String,
    name: String,
) -> Result<Value> {
    main_only(&window)?;
    cancellable(
        &requests,
        request_id,
        Duration::from_secs(20),
        network::latest_source(&name),
    )
    .await
}
#[tauri::command]
pub async fn benchmark_probe(
    window: WebviewWindow,
    requests: State<'_, Requests>,
    hosts: State<'_, SourceHosts>,
    request_id: String,
    url: String,
    duration: f64,
) -> Result<ProbeResult> {
    main_only(&window)?;
    let approved = hosts
        .0
        .lock()
        .map_err(|_| AppError::new("LOCK", "权限锁失败"))?
        .clone();
    cancellable(
        &requests,
        request_id,
        Duration::from_secs(12),
        probe(url, duration, &approved),
    )
    .await
}
#[tauri::command]
pub async fn benchmark_load_report(window: WebviewWindow, app: AppHandle) -> Result<Option<Value>> {
    main_only(&window)?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::new("FILE", e))?;
    tauri::async_runtime::spawn_blocking(move || load_report(&dir))
        .await
        .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
pub async fn benchmark_save_report(
    window: WebviewWindow,
    app: AppHandle,
    report: Value,
) -> Result<()> {
    main_only(&window)?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::new("FILE", e))?;
    tauri::async_runtime::spawn_blocking(move || save_report(&dir, &report))
        .await
        .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
pub async fn benchmark_export(
    window: WebviewWindow,
    app: AppHandle,
    format: String,
    content: String,
) -> Result<bool> {
    main_only(&window)?;
    if !matches!(format.as_str(), "json" | "md") || content.len() > LIMIT {
        return Err(AppError::new("REPORT", "无效的导出格式或报告过大"));
    }
    if format == "json" {
        validate_report(&serde_json::from_str(&content).map_err(|e| AppError::new("REPORT", e))?)?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("音源测试报告", &[format.as_str()])
            .set_file_name(format!("source-benchmark.{}", format))
            .blocking_save_file()
        else {
            return Ok(false);
        };
        std::fs::write(
            file.into_path().map_err(|e| AppError::new("FILE", e))?,
            content,
        )
        .map_err(|e| AppError::new("FILE", e))?;
        Ok(true)
    })
    .await
    .map_err(|e| AppError::new("TASK", e))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn accepts_mp3_and_flac_signatures_but_rejects_disguised_text() {
        assert!(inspect_audio(206, "audio/mpeg", Some(4_000_000), b"ID3sample", 200.0).passed);
        assert!(inspect_audio(206, "audio/flac", Some(20_000_000), b"fLaCsample", 200.0).passed);
        assert!(!inspect_audio(200, "audio/mpeg", None, b"<html>error</html>", 200.0).passed);
        assert!(
            !inspect_audio(
                200,
                "application/octet-stream",
                None,
                b"{\"error\":true}",
                200.0
            )
            .passed
        );
    }
    #[test]
    fn rejects_short_empty_failed_and_invalid_duration_probes() {
        assert!(!inspect_audio(206, "audio/mpeg", Some(80_000), b"ID3sample", 200.0).passed);
        assert!(!inspect_audio(200, "audio/mpeg", None, b"", 200.0).passed);
        assert!(!inspect_audio(403, "audio/mpeg", None, b"ID3sample", 200.0).passed);
        assert!(!inspect_audio(200, "audio/mpeg", None, b"ID3sample", f64::NAN).passed);
        assert!(inspect_audio(206, "audio/mpeg", None, b"ID3sample", 200.0).passed);
    }
    #[test]
    fn reads_total_size_from_range_without_confusing_chunk_length() {
        assert_eq!(
            total_length(Some("bytes 0-65535/4317292"), Some(65536), 206),
            Some(4317292)
        );
        assert_eq!(total_length(None, Some(65536), 206), None);
        assert_eq!(total_length(None, Some(4_000_000), 200), Some(4_000_000));
    }
    fn report() -> serde_json::Value {
        json!({"version":1,"runId":"test","startedAt":"2026-11-29T00:00:00Z","finishedAt":null,"status":"completed","quality":"128k","rounds":1,"samples":[],"rows":[]})
    }
    #[test]
    fn report_roundtrip_and_rejected_save_preserve_previous_data() {
        let dir = tempfile::tempdir().unwrap();
        let good = report();
        save_report(dir.path(), &good).unwrap();
        assert_eq!(load_report(dir.path()).unwrap(), Some(good.clone()));
        assert!(save_report(dir.path(), &json!({"version":99})).is_err());
        assert_eq!(load_report(dir.path()).unwrap(), Some(good));
    }
    #[tokio::test]
    async fn cancellation_drops_inflight_probe_and_releases_request_slot() {
        use crate::commands::Requests;
        let requests = Requests(std::sync::Mutex::new(std::collections::HashMap::new()));
        let operation = cancellable(
            &requests,
            "benchmark-test".into(),
            std::time::Duration::from_secs(1),
            std::future::pending::<crate::error::Result<()>>(),
        );
        let cancel = async {
            tokio::task::yield_now().await;
            requests
                .0
                .lock()
                .unwrap()
                .remove("benchmark-test")
                .unwrap()
                .send(())
                .unwrap();
        };
        let (result, ()) = tokio::join!(operation, cancel);
        assert_eq!(result.unwrap_err().code, "CANCELLED");
        assert!(requests.0.lock().unwrap().is_empty());
    }
}
