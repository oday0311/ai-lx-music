use crate::error::{AppError, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    net::IpAddr,
    time::{Duration, Instant},
};
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequest {
    pub url: String,
    #[serde(default = "get_method")]
    pub method: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
    #[serde(default)]
    pub body_base64: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
}
fn get_method() -> String {
    "GET".into()
}
const MAX_REQUEST_BODY: usize = 2 * 1024 * 1024;
const DEFAULT_REQUEST_TIMEOUT_MS: u64 = 20_000;
const MIN_REQUEST_TIMEOUT_MS: u64 = 1_000;

fn request_body(req: &HttpRequest) -> Result<Vec<u8>> {
    if req.body.is_some() && req.body_base64.is_some() {
        return Err(AppError::new(
            "BODY",
            "请求体不能同时使用 body 和 bodyBase64",
        ));
    }
    let bytes = match (&req.body, &req.body_base64) {
        (Some(body), None) => body.as_bytes().to_vec(),
        (None, Some(encoded)) => STANDARD
            .decode(encoded)
            .map_err(|e| AppError::new("BODY", e))?,
        (None, None) => Vec::new(),
        (Some(_), Some(_)) => unreachable!(),
    };
    if bytes.len() > MAX_REQUEST_BODY {
        return Err(AppError::new("SIZE", "请求体超过 2 MB"));
    }
    Ok(bytes)
}

pub(crate) fn request_timeout(req: &HttpRequest) -> Result<Duration> {
    let milliseconds = req.timeout_ms.unwrap_or(DEFAULT_REQUEST_TIMEOUT_MS);
    if !(MIN_REQUEST_TIMEOUT_MS..=DEFAULT_REQUEST_TIMEOUT_MS).contains(&milliseconds) {
        return Err(AppError::new(
            "TIMEOUT",
            "请求 timeout 必须在 1000–20000 毫秒之间",
        ));
    }
    Ok(Duration::from_millis(milliseconds))
}

fn redirect_as_get(req: &mut HttpRequest) {
    req.method = "GET".into();
    req.body = None;
    req.body_base64 = None;
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status_code: u16,
    pub headers: HashMap<String, String>,
    pub body: String,
    pub raw_base64: String,
}
impl HttpResponse {
    fn from_bytes(status_code: u16, headers: HashMap<String, String>, bytes: &[u8]) -> Self {
        Self {
            status_code,
            headers,
            body: String::from_utf8_lossy(bytes).into_owned(),
            raw_base64: STANDARD.encode(bytes),
        }
    }
}
pub fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, _, _] = v.octets();
            !(v.is_private()
                || v.is_loopback()
                || v.is_link_local()
                || v.is_unspecified()
                || v.is_multicast()
                || v.is_broadcast()
                || a == 0
                || a >= 224
                || (a == 100 && (64..=127).contains(&b))
                || (a == 192 && b == 0)
                || (a == 198 && (b == 18 || b == 19))
                || v.is_documentation())
        }
        IpAddr::V6(v) => {
            if let Some(v4) = v.to_ipv4_mapped() {
                return public_ip(IpAddr::V4(v4));
            }
            let s = v.segments();
            !v.is_loopback()
                && !v.is_unspecified()
                && (s[0] & 0xe000) == 0x2000
                && !(s[0] == 0x2001 && (s[1] == 0xdb8 || s[1] == 0))
        }
    }
}
#[cfg(test)]
pub async fn fetch(req: HttpRequest) -> Result<HttpResponse> {
    fetch_with_policy(req, false, &HashSet::new()).await
}
pub async fn fetch_approved(req: HttpRequest, hosts: &HashSet<String>) -> Result<HttpResponse> {
    fetch_with_policy(req, false, hosts).await
}
async fn fetch_with_policy(
    req: HttpRequest,
    builtin_search: bool,
    approved_hosts: &HashSet<String>,
) -> Result<HttpResponse> {
    let is_head = req.method.eq_ignore_ascii_case("HEAD");
    let mut response = open_response(req, builtin_search, approved_hosts).await?;
    let status_code = response.status().as_u16();
    let headers = response
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.to_string(), v.to_str().ok()?.to_string())))
        .collect();
    if !is_head
        && response
            .content_length()
            .is_some_and(|n| n > 8 * 1024 * 1024)
    {
        return Err(AppError::new("SIZE", "响应超过 8 MB"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| AppError::new("NETWORK", e))?
    {
        if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
            return Err(AppError::new("SIZE", "响应超过 8 MB"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(HttpResponse::from_bytes(status_code, headers, &bytes))
}
fn response_client(remaining: Duration, streaming: bool) -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(remaining)
        .read_timeout(remaining);
    if streaming {
        builder
    } else {
        builder.timeout(remaining)
    }
}
pub async fn open_response(
    req: HttpRequest,
    builtin_search: bool,
    approved_hosts: &HashSet<String>,
) -> Result<reqwest::Response> {
    open_response_inner(req, builtin_search, approved_hosts, false).await
}
pub async fn open_stream_response(
    req: HttpRequest,
    approved_hosts: &HashSet<String>,
) -> Result<reqwest::Response> {
    open_response_inner(req, false, approved_hosts, true).await
}
async fn open_response_inner(
    mut req: HttpRequest,
    builtin_search: bool,
    approved_hosts: &HashSet<String>,
    streaming: bool,
) -> Result<reqwest::Response> {
    if req.headers.len() > 64 || req.url.len() > 8192 {
        return Err(AppError::new("SIZE", "请求过大"));
    }
    let deadline = Instant::now() + request_timeout(&req)?;
    for _ in 0..5 {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(AppError::new("TIMEOUT", "请求超时"));
        }
        let url = reqwest::Url::parse(&req.url).map_err(|e| AppError::new("URL", e))?;
        if !["http", "https"].contains(&url.scheme())
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(AppError::new("URL", "仅支持公开 HTTP/HTTPS 地址"));
        }
        let host = url
            .host_str()
            .ok_or_else(|| AppError::new("URL", "缺少主机"))?;
        let port = url
            .port_or_known_default()
            .ok_or_else(|| AppError::new("URL", "无效端口"))?;
        let dns_host = host.trim_start_matches('[').trim_end_matches(']');
        let addresses: Vec<_> = tokio::net::lookup_host((dns_host, port))
            .await
            .map_err(|e| AppError::new("DNS", e))?
            .collect();
        let fake_ip = |ip: IpAddr| matches!(ip, IpAddr::V4(v) if v.octets()[0] == 198 && (v.octets()[1] == 18 || v.octets()[1] == 19));
        let trusted = approved_hosts.contains(host)
            || (builtin_search
                && [
                    "mlyric.kuwo.cn",
                    "artistpicserver.kuwo.cn",
                    "lyrics.kugou.com",
                    "img1.kwcdn.kuwo.cn",
                    "img1.kuwo.cn",
                    "img2.kuwo.cn",
                    "img3.kuwo.cn",
                    "img4.kuwo.cn",
                    "kwimg1.kuwo.cn",
                    "imge.kugou.com",
                    "search.kuwo.cn",
                    "wapi.kuwo.cn",
                    "nplserver.kuwo.cn",
                    "qukudata.kuwo.cn",
                    "kbangserver.kuwo.cn",
                    "www2.kugou.kugou.com",
                    "mobilecdnbj.kugou.com",
                    "songsearch.kugou.com",
                    "c.y.qq.com",
                    "u.y.qq.com",
                    "music.163.com",
                    "app.c.nf.migu.cn",
                    "c.musicapp.migu.cn",
                    "jadeite.migu.cn",
                    "raw.githubusercontent.com",
                ]
                .contains(&host));
        if !addresses.is_empty()
            && addresses
                .iter()
                .all(|a| public_ip(a.ip()) || fake_ip(a.ip()))
            && addresses.iter().any(|a| fake_ip(a.ip()))
            && !trusted
        {
            return Err(AppError::new("FAKE_IP_HOST", host));
        }
        if addresses.is_empty()
            || addresses
                .iter()
                .any(|a| !public_ip(a.ip()) && !(trusted && fake_ip(a.ip())))
        {
            return Err(AppError::new(
                "NETWORK_POLICY",
                "音源不能访问本机、内网或保留地址",
            ));
        }
        let client = response_client(remaining, streaming)
            .resolve_to_addrs(host, &addresses)
            .build()
            .map_err(|e| AppError::new("NETWORK", e))?;
        let method = reqwest::Method::from_bytes(req.method.to_uppercase().as_bytes())
            .map_err(|e| AppError::new("METHOD", e))?;
        if ![
            reqwest::Method::GET,
            reqwest::Method::POST,
            reqwest::Method::PUT,
            reqwest::Method::DELETE,
            reqwest::Method::HEAD,
            reqwest::Method::PATCH,
        ]
        .contains(&method)
        {
            return Err(AppError::new("METHOD", "不支持的请求方法"));
        }
        let body = request_body(&req)?;
        let mut builder = client
            .request(method, &url.to_string())
            .header("User-Agent", "Mozilla/5.0 AI-LX-Music/0.1");
        for (name, value) in &req.headers {
            if [
                "host",
                "connection",
                "content-length",
                "proxy-authorization",
                "proxy-connection",
            ]
            .contains(&name.to_lowercase().as_str())
            {
                continue;
            }
            builder = builder.header(name, value);
        }
        if req.body.is_some() || req.body_base64.is_some() {
            builder = builder.body(body);
        }
        let response = tokio::time::timeout(remaining, builder.send())
            .await
            .map_err(|_| AppError::new("TIMEOUT", "请求超时"))?
            .map_err(|e| {
                if e.is_timeout() {
                    AppError::new("TIMEOUT", "请求超时")
                } else {
                    AppError::new("NETWORK", e)
                }
            })?;
        if response.status().is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| AppError::new("REDIRECT", "重定向缺少地址"))?;
            let next = url
                .join(location)
                .map_err(|e| AppError::new("REDIRECT", e))?;
            if next.origin() != url.origin() {
                req.headers.retain(|k, _| {
                    !["authorization", "cookie"].contains(&k.to_lowercase().as_str())
                });
            }
            if response.status() == 303
                || ((response.status() == 301 || response.status() == 302)
                    && req.method.eq_ignore_ascii_case("post"))
            {
                redirect_as_get(&mut req);
            }
            req.url = next.to_string();
            continue;
        }
        return Ok(response);
    }
    Err(AppError::new("REDIRECT", "重定向次数过多"))
}
const MIGU_DEVICE_ID: &str = "963B7AA0D21511ED807EE5846EC87D20";

// Public client protocol from LX's mg/musicSearch.js; MD5 is required by this API.
fn migu_search_signature(query: &str, timestamp: &str) -> String {
    let payload = format!(
        "{query}6cdc72a439cef99a3418d2a78aa28c73yyapp2d16148780a1dcc7408e06336b98cfd50{MIGU_DEVICE_ID}{timestamp}"
    );
    format!("{:x}", Md5::digest(payload.as_bytes()))
}

fn search_request(source: &str, query: &str, page: u32) -> Result<HttpRequest> {
    if query.trim().is_empty() || query.chars().count() > 200 || page == 0 || page > 1000 {
        return Err(AppError::new("VALIDATION", "搜索词或页码无效"));
    }
    let mut headers = HashMap::new();
    let (url, method, body) = match source {
        "kw" => {
            let mut url = reqwest::Url::parse("https://search.kuwo.cn/r.s").unwrap();
            url.query_pairs_mut().extend_pairs(&[
                ("client", "kt"),
                ("all", query),
                ("pn", &(page - 1).to_string()),
                ("rn", "30"),
                ("uid", "794762570"),
                ("ver", "kwplayer_ar_9.2.2.1"),
                ("vipver", "1"),
                ("show_copyright_off", "1"),
                ("newver", "1"),
                ("ft", "music"),
                ("cluster", "0"),
                ("strategy", "2012"),
                ("encoding", "utf8"),
                ("rformat", "json"),
                ("vermerge", "1"),
                ("mobi", "1"),
                ("issubtitle", "1"),
            ]);
            (url, "GET", None)
        }
        "kg" => {
            let mut url =
                reqwest::Url::parse("https://songsearch.kugou.com/song_search_v2").unwrap();
            url.query_pairs_mut().extend_pairs(&[
                ("platform", "AndroidFilter"),
                ("iscorrection", "1"),
                ("keyword", query),
                ("hifiquality", "0"),
                ("pagesize", "30"),
                ("PrivilegeFilter", "0"),
                ("page", &page.to_string()),
            ]);
            (url, "GET", None)
        }
        "tx" => {
            let mut url =
                reqwest::Url::parse("https://c.y.qq.com/soso/fcgi-bin/client_search_cp").unwrap();
            url.query_pairs_mut().extend_pairs(&[
                ("format", "json"),
                ("p", &page.to_string()),
                ("n", "30"),
                ("w", query),
                ("aggr", "1"),
                ("cr", "1"),
                ("lossless", "1"),
            ]);
            (url, "GET", None)
        }
        "wy" => {
            let mut form = reqwest::Url::parse("https://music.163.com/").unwrap();
            form.query_pairs_mut().extend_pairs(&[
                ("s", query),
                ("type", "1"),
                ("offset", &((page - 1) * 30).to_string()),
                ("limit", "30"),
                ("total", if page == 1 { "true" } else { "false" }),
            ]);
            let body = form.query().unwrap_or_default().to_string();
            headers.insert(
                "Content-Type".into(),
                "application/x-www-form-urlencoded".into(),
            );
            (
                reqwest::Url::parse("https://music.163.com/api/cloudsearch/pc").unwrap(),
                "POST",
                Some(body),
            )
        }
        "mg" => {
            let mut url =
                reqwest::Url::parse("https://jadeite.migu.cn/music_search/v3/search/searchAll")
                    .unwrap();
            url.query_pairs_mut().extend_pairs(&[
                ("isCorrect", "0"),
                ("isCopyright", "1"),
                ("searchSwitch", r#"{"song":1,"album":0,"singer":0,"tagSong":1,"mvSong":0,"bestShow":1,"lyricSong":0}"#),
                ("pageSize", "30"),
                ("text", query),
                ("pageNo", &page.to_string()),
                ("sort", "0"),
                ("sid", "USS"),
            ]);
            let timestamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|e| AppError::new("TIME", e))?
                .as_millis()
                .to_string();
            headers.insert("uiVersion".into(), "A_music_3.6.1".into());
            headers.insert("deviceId".into(), MIGU_DEVICE_ID.into());
            headers.insert("sign".into(), migu_search_signature(query, &timestamp));
            headers.insert("timestamp".into(), timestamp);
            headers.insert("channel".into(), "0146921".into());
            headers.insert("User-Agent".into(), "Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30".into());
            (url, "GET", None)
        }
        _ => return Err(AppError::new("PROVIDER", "该平台搜索尚未迁移")),
    };
    Ok(HttpRequest {
        url: url.to_string(),
        method: method.into(),
        headers,
        body,
        body_base64: None,
        timeout_ms: None,
    })
}

pub async fn search(source: &str, query: &str, page: u32) -> Result<serde_json::Value> {
    let req = search_request(source, query, page)?;
    let response = fetch_with_policy(req, true, &HashSet::new()).await?;
    if !(200..300).contains(&response.status_code) {
        return Err(AppError::new(
            "HTTP",
            format!("平台返回 HTTP {}", response.status_code),
        ));
    }
    serde_json::from_str(&response.body)
        .map_err(|_| AppError::new("PROVIDER", "平台返回格式已变化或请求被限制"))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn streaming_keeps_reading_while_data_arrives_beyond_request_deadline() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut request = [0; 2048];
            let _ = stream.read(&mut request);
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\n")
                .unwrap();
            for _ in 0..6 {
                std::thread::sleep(Duration::from_millis(60));
                if stream.write_all(b"a").is_err() {
                    break;
                }
            }
        });
        let result = async {
            let client = response_client(Duration::from_millis(250), true)
                .build()
                .unwrap();
            let mut response = client.get(format!("http://{address}")).send().await?;
            let mut bytes = Vec::new();
            while let Some(chunk) = response.chunk().await? {
                bytes.extend_from_slice(&chunk);
            }
            Ok::<_, reqwest::Error>(bytes)
        }
        .await;
        server.join().unwrap();
        assert_eq!(result.unwrap(), b"aaaaaa");
    }

    #[test]
    fn builds_search_requests_for_migrated_platforms() {
        let tx = search_request("tx", "hello world", 2).unwrap();
        assert!(tx
            .url
            .starts_with("https://c.y.qq.com/soso/fcgi-bin/client_search_cp"));
        assert!(tx.url.contains("p=2"));

        let wy = search_request("wy", "hello world", 2).unwrap();
        assert_eq!(wy.method, "POST");
        assert_eq!(wy.url, "https://music.163.com/api/cloudsearch/pc");
        assert!(wy.body.unwrap().contains("s=hello+world"));

        let mg = search_request("mg", "hello", 1).unwrap();
        assert!(mg
            .url
            .starts_with("https://jadeite.migu.cn/music_search/v3/search/searchAll"));
        assert!(mg.url.contains("pageNo=1"));
    }

    #[test]
    fn migu_signature_matches_reference_vectors_for_unicode_and_ascii() {
        assert_eq!(
            migu_search_signature("晴天", "1700000000000"),
            "7ef69f00985e56ac8e4f70d7b50121e2"
        );
        assert_eq!(
            migu_search_signature("hello", "1700000000000"),
            "0004d001c8e323f5f4321aad38bfad30"
        );
        assert_ne!(
            migu_search_signature("晴天", "1700000000001"),
            migu_search_signature("晴天", "1700000000000")
        );
    }

    #[test]
    fn migu_search_supplies_time_bound_signature_headers() {
        let request = search_request("mg", "晴天", 2).unwrap();
        for header in ["deviceId", "timestamp", "sign", "uiVersion", "channel"] {
            assert!(request.headers.contains_key(header), "missing {header}");
        }
        assert!(request.headers["timestamp"].parse::<u128>().unwrap() > 0);
        let sign = &request.headers["sign"];
        assert_eq!(sign.len(), 32);
        assert!(sign.bytes().all(|b| b.is_ascii_hexdigit()));
        let url = reqwest::Url::parse(&request.url).unwrap();
        assert!(url.query_pairs().any(|(k, v)| k == "text" && v == "晴天"));
        assert!(url.query_pairs().any(|(k, v)| k == "pageNo" && v == "2"));
    }

    #[test]
    fn rejects_unknown_search_provider() {
        assert!(
            matches!(search_request("unknown", "hello", 1), Err(error) if error.code == "PROVIDER")
        );
    }
    #[test]
    fn excludes_private_ips() {
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "169.254.169.254",
            "192.168.0.1",
            "100.64.0.1",
            "::1",
            "::ffff:127.0.0.1",
            "fe80::1",
            "fc00::1",
            "2001:db8::1",
        ] {
            assert!(!public_ip(ip.parse().unwrap()), "{ip}");
        }
        assert!(public_ip("1.1.1.1".parse().unwrap()));
        assert!(public_ip("2606:4700:4700::1111".parse().unwrap()));
    }
    #[test]
    fn rejects_schema_without_network() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        assert!(rt
            .block_on(fetch(HttpRequest {
                url: "file:///etc/passwd".into(),
                method: "GET".into(),
                headers: HashMap::new(),
                body: None,
                body_base64: None,
                timeout_ms: None,
            }))
            .is_err());
    }

    #[test]
    fn validates_binary_body_and_timeout_bounds() {
        let binary = HttpRequest {
            url: "https://example.com".into(),
            method: "POST".into(),
            headers: HashMap::new(),
            body: None,
            body_base64: Some("AP+A".into()),
            timeout_ms: Some(1000),
        };
        assert_eq!(request_body(&binary).unwrap(), vec![0, 255, 128]);
        assert_eq!(
            request_timeout(&binary).unwrap(),
            Duration::from_millis(1000)
        );
        let max = HttpRequest {
            timeout_ms: Some(20_000),
            ..binary.clone()
        };
        assert_eq!(request_timeout(&max).unwrap(), Duration::from_secs(20));
        for timeout_ms in [Some(999), Some(20_001)] {
            let request = HttpRequest {
                timeout_ms,
                ..binary.clone()
            };
            assert!(request_timeout(&request).is_err());
        }
    }

    #[test]
    fn rejects_invalid_or_conflicting_request_bodies() {
        let invalid = HttpRequest {
            url: "https://example.com".into(),
            method: "POST".into(),
            headers: HashMap::new(),
            body: None,
            body_base64: Some("%%%".into()),
            timeout_ms: None,
        };
        assert!(request_body(&invalid).is_err());
        let conflicting = HttpRequest {
            body: Some("text".into()),
            body_base64: Some("dGV4dA==".into()),
            ..invalid
        };
        assert!(request_body(&conflicting).is_err());
        let oversized = HttpRequest {
            body_base64: Some(STANDARD.encode(vec![0_u8; 2 * 1024 * 1024 + 1])),
            body: None,
            ..conflicting
        };
        assert!(request_body(&oversized).is_err());
    }

    #[test]
    fn redirect_to_get_clears_text_and_binary_bodies() {
        let mut request = HttpRequest {
            url: "https://example.com".into(),
            method: "POST".into(),
            headers: HashMap::new(),
            body: Some("text".into()),
            body_base64: Some("dGV4dA==".into()),
            timeout_ms: None,
        };
        redirect_as_get(&mut request);
        assert_eq!(request.method, "GET");
        assert!(request.body.is_none());
        assert!(request.body_base64.is_none());
        assert!(request_body(&request).unwrap().is_empty());
    }
}

#[cfg(test)]
mod live_tests {
    #[tokio::test]
    #[ignore = "requires live platform network"]
    async fn platform_search_smoke() {
        for source in ["kw", "kg", "mg"] {
            match super::search(source, "piano", 1).await {
                Ok(value) => {
                    let rows = if source == "kw" {
                        value.get("abslist")
                    } else if source == "kg" {
                        value.pointer("/data/lists")
                    } else {
                        value.pointer("/songResultData/resultList")
                    };
                    println!(
                        "{source}: result array present={}, returned rows={}",
                        rows.is_some_and(|v| v.is_array()),
                        rows.and_then(|v| v.as_array()).map_or(0, |v| v.len())
                    );
                    assert!(
                        rows.is_some_and(|v| v.is_array()),
                        "{source}: response shape changed"
                    );
                }
                Err(error) => panic!("{source}: {} {}", error.code, error.message),
            }
        }
    }
}

pub async fn latest_source(name: &str) -> Result<serde_json::Value> {
    if ![
        "changqing",
        "feichangdao",
        "fish",
        "flower",
        "grass",
        "helloworld",
        "huanyin",
        "huibq",
        "hyw",
        "ikun",
        "jiexiang",
        "juhe",
        "qdy",
        "qingliang",
        "sixyin",
        "suyin",
        "xinghai",
        "xinglan",
        "yuningxi",
    ]
    .contains(&name)
    {
        return Err(AppError::new("SOURCE", "不支持的仓库音源标识"));
    }
    let url =
        format!("https://raw.githubusercontent.com/pdone/lx-music-source/main/{name}/latest.js");
    let result = fetch_with_policy(
        HttpRequest {
            url: url.clone(),
            method: "GET".into(),
            headers: HashMap::new(),
            body: None,
            body_base64: None,
            timeout_ms: None,
        },
        true,
        &HashSet::new(),
    )
    .await?;
    if result.status_code != 200 {
        return Err(AppError::new(
            "HTTP",
            format!("仓库返回 HTTP {}", result.status_code),
        ));
    }
    if result.body.len() > 2 * 1024 * 1024 || !result.body.contains("@name") {
        return Err(AppError::new("SCRIPT", "仓库返回的脚本过大或缺少元信息"));
    }
    Ok(serde_json::json!({"script": result.body,"url":url}))
}

#[cfg(test)]
mod repository_live_tests {
    #[tokio::test]
    #[ignore = "requires the user-selected GitHub source repository"]
    async fn latest_source_smoke() {
        let value = super::latest_source("qingliang").await.unwrap();
        let script = value["script"].as_str().unwrap();
        assert!(script.contains("globalThis.lx"));
        println!(
            "qingliang: {} bytes downloaded from {}",
            script.len(),
            value["url"]
        );
    }
}

#[cfg(test)]
mod response_tests {
    use super::*;

    #[test]
    fn response_serialization_preserves_non_utf8_bytes() {
        let response = HttpResponse::from_bytes(200, HashMap::new(), &[255, 0, 128]);
        let json = serde_json::to_value(response).unwrap();
        assert_eq!(json["rawBase64"], "/wCA");
        assert_eq!(json["body"], "\u{fffd}\0\u{fffd}");
        assert_eq!(json["statusCode"], 200);
    }

    #[test]
    fn response_serialization_preserves_json_text_and_empty_bytes() {
        let response = HttpResponse::from_bytes(200, HashMap::new(), br#"{"ok":true}"#);
        let json = serde_json::to_value(response).unwrap();
        assert_eq!(json["body"], r#"{"ok":true}"#);
        assert_eq!(json["rawBase64"], "eyJvayI6dHJ1ZX0=");
        let empty = HttpResponse::from_bytes(204, HashMap::new(), &[]);
        let json = serde_json::to_value(empty).unwrap();
        assert_eq!(json["body"], "");
        assert_eq!(json["rawBase64"], "");
    }
}

/// Built-in provider URLs only; never accepts a script-supplied URL.
pub(crate) async fn fetch_builtin_json(url: &str) -> Result<serde_json::Value> {
    fetch_builtin_json_request(HttpRequest {
        url: url.into(),
        method: "GET".into(),
        headers: HashMap::new(),
        body: None,
        body_base64: None,
        timeout_ms: None,
    })
    .await
}

pub(crate) async fn fetch_builtin_json_request(req: HttpRequest) -> Result<serde_json::Value> {
    let response = fetch_with_policy(req, true, &HashSet::new()).await?;
    if !(200..300).contains(&response.status_code) {
        return Err(AppError::new(
            "HTTP",
            format!("平台返回 HTTP {}", response.status_code),
        ));
    }
    serde_json::from_str(&response.body)
        .map_err(|_| AppError::new("PROVIDER", "平台返回格式已变化或请求被限制"))
}

/// Bounded binary reader sharing the DNS pinning and redirect policy.
pub(crate) async fn fetch_bounded(
    url: &str,
    builtin: bool,
    hosts: &HashSet<String>,
    limit: usize,
) -> Result<Vec<u8>> {
    let mut response = open_response(
        HttpRequest {
            url: url.into(),
            method: "GET".into(),
            headers: HashMap::new(),
            body: None,
            body_base64: None,
            timeout_ms: None,
        },
        builtin,
        hosts,
    )
    .await?;
    if !response.status().is_success() {
        return Err(AppError::new(
            "HTTP",
            format!("平台返回 HTTP {}", response.status().as_u16()),
        ));
    }
    if response.content_length().is_some_and(|n| n > limit as u64) {
        return Err(AppError::new("SIZE", "元数据响应过大"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| AppError::new("NETWORK", e))?
    {
        if bytes.len() + chunk.len() > limit {
            return Err(AppError::new("SIZE", "元数据响应过大"));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
