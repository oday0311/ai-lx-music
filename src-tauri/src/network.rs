use crate::error::{AppError, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    net::IpAddr,
    time::Duration,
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
}
fn get_method() -> String {
    "GET".into()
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
pub async fn open_response(
    mut req: HttpRequest,
    builtin_search: bool,
    approved_hosts: &HashSet<String>,
) -> Result<reqwest::Response> {
    if req.body.as_ref().is_some_and(|b| b.len() > 2 * 1024 * 1024)
        || req.headers.len() > 64
        || req.url.len() > 8192
    {
        return Err(AppError::new("SIZE", "请求过大"));
    }
    for _ in 0..5 {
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
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(20))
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
        if let Some(body) = &req.body {
            builder = builder.body(body.clone());
        }
        let response = builder
            .send()
            .await
            .map_err(|e| AppError::new("NETWORK", e))?;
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
                req.method = "GET".into();
                req.body = None;
            }
            req.url = next.to_string();
            continue;
        }
        return Ok(response);
    }
    Err(AppError::new("REDIRECT", "重定向次数过多"))
}
pub async fn search(source: &str, query: &str, page: u32) -> Result<serde_json::Value> {
    if query.trim().is_empty() || query.chars().count() > 200 || page == 0 || page > 1000 {
        return Err(AppError::new("VALIDATION", "搜索词或页码无效"));
    }
    let mut url = match source {
        "kw" => reqwest::Url::parse("https://search.kuwo.cn/r.s").unwrap(),
        "kg" => reqwest::Url::parse("https://songsearch.kugou.com/song_search_v2").unwrap(),
        _ => return Err(AppError::new("PROVIDER", "该平台搜索尚未迁移")),
    };
    if source == "kw" {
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
    } else {
        url.query_pairs_mut().extend_pairs(&[
            ("platform", "AndroidFilter"),
            ("iscorrection", "1"),
            ("keyword", query),
            ("hifiquality", "0"),
            ("pagesize", "30"),
            ("PrivilegeFilter", "0"),
            ("page", &page.to_string()),
        ]);
    }
    let response = fetch_with_policy(
        HttpRequest {
            url: url.to_string(),
            method: "GET".into(),
            headers: HashMap::new(),
            body: None,
        },
        true,
        &HashSet::new(),
    )
    .await?;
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
                body: None
            }))
            .is_err());
    }
}

#[cfg(test)]
mod live_tests {
    #[tokio::test]
    #[ignore = "requires live platform network"]
    async fn platform_search_smoke() {
        for source in ["kw", "kg"] {
            match super::search(source, "piano", 1).await {
                Ok(value) => {
                    let rows = if source == "kw" {
                        value.get("abslist")
                    } else {
                        value.pointer("/data/lists")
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
    let response = fetch_with_policy(
        HttpRequest {
            url: url.into(),
            method: "GET".into(),
            headers: HashMap::new(),
            body: None,
        },
        true,
        &HashSet::new(),
    )
    .await?;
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
