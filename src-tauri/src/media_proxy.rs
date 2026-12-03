use crate::{
    error::{AppError, Result},
    network::{self, HttpRequest},
};
use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{Arc, Mutex},
    time::Duration,
};
#[derive(Clone)]
struct Entry {
    url: String,
    hosts: HashSet<String>,
}
#[derive(Default)]
struct Registry {
    entries: HashMap<String, Entry>,
    order: VecDeque<String>,
}
pub struct MediaProxy {
    port: u16,
    registry: Arc<Mutex<Registry>>,
}
impl MediaProxy {
    pub async fn start() -> Result<Self> {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| AppError::new("MEDIA_PROXY", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| AppError::new("MEDIA_PROXY", e))?
            .port();
        let registry = Arc::new(Mutex::new(Registry::default()));
        let router = Router::new()
            .route("/audio/{token}", get(stream))
            .with_state(registry.clone());
        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        Ok(Self { port, registry })
    }
    pub async fn register(&self, url: String, hosts: HashSet<String>) -> Result<String> {
        let request = HttpRequest {
            url: url.clone(),
            method: "GET".into(),
            headers: HashMap::from([("Range".into(), "bytes=0-0".into())]),
            body: None,
            body_base64: None,
            timeout_ms: None,
        };
        let probe = tokio::time::timeout(
            Duration::from_secs(20),
            network::open_response(request, false, &hosts),
        )
        .await
        .map_err(|_| AppError::new("TIMEOUT", "音频链接校验超时"))??;
        if !probe.status().is_success() {
            return Err(AppError::new(
                "HTTP",
                format!("音频服务器返回 {}", probe.status()),
            ));
        }
        drop(probe);
        let token = uuid::Uuid::new_v4().to_string();
        let mut registry = self.registry.lock().map_err(|e| AppError::new("LOCK", e))?;
        while registry.order.len() >= 32 {
            if let Some(old) = registry.order.pop_front() {
                registry.entries.remove(&old);
            }
        }
        registry.order.push_back(token.clone());
        registry.entries.insert(token.clone(), Entry { url, hosts });
        Ok(format!("http://127.0.0.1:{}/audio/{}", self.port, token))
    }
    pub fn revoke(&self, url: &str) -> Result<()> {
        let prefix = format!("http://127.0.0.1:{}/audio/", self.port);
        if let Some(token) = url.strip_prefix(&prefix) {
            let mut registry = self.registry.lock().map_err(|e| AppError::new("LOCK", e))?;
            registry.entries.remove(token);
            registry.order.retain(|id| id != token);
        }
        Ok(())
    }
}
async fn stream(
    State(registry): State<Arc<Mutex<Registry>>>,
    Path(token): Path<String>,
    headers: HeaderMap,
) -> Response {
    let entry = registry
        .lock()
        .ok()
        .and_then(|r| r.entries.get(&token).cloned());
    let Some(entry) = entry else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mut upstream_headers =
        HashMap::from([("Accept-Encoding".to_string(), "identity".to_string())]);
    if let Some(range) = headers.get("range") {
        let Ok(range) = range.to_str() else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        if range.len() > 100 || !range.starts_with("bytes=") || range.contains(',') {
            return StatusCode::RANGE_NOT_SATISFIABLE.into_response();
        };
        upstream_headers.insert("Range".into(), range.to_string());
    }
    let request = HttpRequest {
        url: entry.url,
        method: "GET".into(),
        headers: upstream_headers,
        body: None,
        body_base64: None,
        timeout_ms: None,
    };
    let response = match tokio::time::timeout(
        Duration::from_secs(20),
        network::open_stream_response(request, &entry.hosts),
    )
    .await
    {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => return StatusCode::FORBIDDEN.into_response(),
        Err(_) => return StatusCode::GATEWAY_TIMEOUT.into_response(),
    };
    let mut builder = axum::http::Response::builder()
        .status(response.status().as_u16())
        .header("Cache-Control", "no-store")
        .header("X-Content-Type-Options", "nosniff");
    for name in [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges",
        "content-encoding",
    ] {
        if let Some(value) = response.headers().get(name) {
            builder = builder.header(name, value);
        }
    }
    builder
        .body(Body::from_stream(response.bytes_stream()))
        .unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn rejects_private_and_mapped_media_destinations() {
        let proxy = MediaProxy::start().await.unwrap();
        for url in [
            "http://127.0.0.1/test",
            "http://[::ffff:127.0.0.1]/test",
            "http://localhost/test",
            "file:///etc/passwd",
        ] {
            assert!(
                proxy.register(url.into(), HashSet::new()).await.is_err(),
                "{url}"
            );
        }
    }
    #[tokio::test]
    async fn unknown_tokens_are_not_open_proxy() {
        let proxy = MediaProxy::start().await.unwrap();
        let response = reqwest::get(format!("http://127.0.0.1:{}/audio/unknown", proxy.port))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires a public CC0 audio endpoint"]
    async fn streaming_range_smoke() {
        let proxy = MediaProxy::start().await.unwrap();
        let url = "https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3";
        let approved = HashSet::from(["interactive-examples.mdn.mozilla.net".to_string()]);
        let local = proxy.register(url.to_string(), approved).await.unwrap();
        let response = reqwest::Client::builder()
            .no_proxy()
            .build()
            .unwrap()
            .get(&local)
            .header("Range", "bytes=0-31")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(response.bytes().await.unwrap().len(), 32);
        proxy.revoke(&local).unwrap();
        assert_eq!(
            reqwest::get(local).await.unwrap().status(),
            StatusCode::NOT_FOUND
        );
    }
}
