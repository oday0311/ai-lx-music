use crate::{
    error::{AppError, Result},
    models::Track,
    network,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use serde_json::Value;
use std::{collections::HashSet, io::Read};
const IMAGE_LIMIT: usize = 2 * 1024 * 1024;
const TEXT_LIMIT: usize = 256 * 1024;
#[derive(Serialize)]
pub struct LyricPayload {
    pub lyric: String,
    pub tlyric: String,
    pub rlyric: String,
}
fn invalid() -> AppError {
    AppError::new("METADATA", "平台元数据格式无效")
}
fn checked_text(bytes: Vec<u8>) -> Result<String> {
    let text = String::from_utf8(bytes).map_err(|_| invalid())?;
    if text.chars().count() > 51200 {
        return Err(AppError::new("SIZE", "歌词过大"));
    }
    Ok(text)
}
fn decode_kg(text: &str) -> Result<String> {
    if text.len() > TEXT_LIMIT {
        return Err(invalid());
    }
    checked_text(STANDARD.decode(text).map_err(|_| invalid())?)
}
fn decode_kw(bytes: &[u8]) -> Result<String> {
    let split = bytes
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(invalid)?;
    let header = std::str::from_utf8(&bytes[..split]).map_err(|_| invalid())?;
    if !header.lines().any(|l| l == "TP=content") {
        return Err(invalid());
    }
    let mut out = Vec::new();
    flate2::read::ZlibDecoder::new(&bytes[split + 4..])
        .take((TEXT_LIMIT + 1) as u64)
        .read_to_end(&mut out)
        .map_err(|_| invalid())?;
    if out.len() > TEXT_LIMIT {
        return Err(AppError::new("SIZE", "解压歌词过大"));
    }
    if header.lines().any(|l| l == "lrcx=1") {
        out = STANDARD.decode(&out).map_err(|_| invalid())?;
        for (i, b) in out.iter_mut().enumerate() {
            *b ^= b"yeelion"[i % 7];
        }
    }
    let text = checked_text(out)?;
    let mut clean = String::new();
    let mut remaining = text.as_str();
    while !remaining.is_empty() {
        if remaining.starts_with('<') {
            // Word timing is exactly two signed integers, bounded to avoid
            // searching through ordinary lyric text for a closing delimiter.
            let end = remaining.bytes().take(65).position(|b| b == b'>');
            if let Some(end) = end {
                let tag = &remaining[1..end];
                let number = |s: &str| {
                    let digits = s.strip_prefix('-').unwrap_or(s);
                    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())
                };
                if let Some((start, duration)) = tag.split_once(',') {
                    if number(start) && number(duration) {
                        remaining = &remaining[end + 1..];
                        continue;
                    }
                }
            }
        }
        let character = remaining.chars().next().unwrap();
        clean.push(character);
        remaining = &remaining[character.len_utf8()..];
    }
    Ok(clean)
}
fn image_data(bytes: &[u8]) -> Result<String> {
    if bytes.len() > IMAGE_LIMIT {
        return Err(AppError::new("SIZE", "封面超过 2 MiB"));
    }
    let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        "image/gif"
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        return Err(AppError::new("IMAGE", "封面不是支持的位图格式"));
    };
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}
fn validate(track: &Track) -> Result<()> {
    if !["kw", "kg"].contains(&track.source.as_str())
        || track.name.chars().count() > 200
        || !track.duration.is_finite()
        || track.duration < 0.0
        || track.duration > 86400.0
    {
        return Err(AppError::new("VALIDATION", "歌曲参数无效"));
    }
    let id = &track.source_id;
    let valid = if track.source == "kw" {
        !id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit())
    } else {
        (!id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit()))
            || (id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()))
    };
    if !valid {
        return Err(AppError::new("VALIDATION", "歌曲编号无效"));
    }
    Ok(())
}
fn kg_hash(track: &Track) -> Result<&str> {
    track
        .source_data
        .as_ref()
        .and_then(|data| {
            [
                data.get("hash"),
                data.pointer("/raw/FileHash"),
                data.pointer("/raw/hash"),
            ]
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .find(|s| s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        })
        .or_else(|| {
            let s = track.source_id.as_str();
            (s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit())).then_some(s)
        })
        .ok_or_else(|| AppError::new("VALIDATION", "酷狗歌词缺少有效歌曲 hash"))
}
fn validate_artwork(track: &Track, url: Option<&str>) -> Result<()> {
    let Some(url) = url else {
        return validate(track);
    };
    if url.len() > 8192 {
        return Err(AppError::new("SIZE", "封面地址过长"));
    }
    let parsed = reqwest::Url::parse(url).map_err(|_| invalid())?;
    if !["http", "https"].contains(&parsed.scheme())
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.host_str().is_none()
    {
        return Err(AppError::new("URL", "仅支持公开 HTTP/HTTPS 封面"));
    }
    if let Ok(ip) = parsed
        .host_str()
        .unwrap()
        .trim_matches(['[', ']'])
        .parse::<std::net::IpAddr>()
    {
        if !network::public_ip(ip) {
            return Err(AppError::new("NETWORK_POLICY", "封面不能访问保留地址"));
        }
    }
    Ok(())
}
async fn bytes(url: &str, builtin: bool, hosts: &HashSet<String>, limit: usize) -> Result<Vec<u8>> {
    network::fetch_bounded(url, builtin, hosts, limit).await
}
async fn json(url: &str) -> Result<Value> {
    serde_json::from_slice(&bytes(url, true, &HashSet::new(), TEXT_LIMIT).await?)
        .map_err(|_| invalid())
}
pub async fn lyrics(track: &Track) -> Result<LyricPayload> {
    validate(track)?;
    let lyric = if track.source == "kw" {
        decode_kw(
            &bytes(
                &format!(
                    "http://mlyric.kuwo.cn/mobi.s?f=web&type=lyric&lrcx=1&rid={}&encode=utf8",
                    track.source_id
                ),
                true,
                &HashSet::new(),
                TEXT_LIMIT,
            )
            .await?,
        )?
    } else {
        let mut url = reqwest::Url::parse("http://lyrics.kugou.com/search").unwrap();
        url.query_pairs_mut().extend_pairs(&[
            ("ver", "1"),
            ("man", "yes"),
            ("client", "pc"),
            ("keyword", &track.name),
            ("hash", kg_hash(track)?),
            ("timelength", &track.duration.to_string()),
            ("lrctxt", "1"),
        ]);
        let result = json(url.as_str()).await?;
        let candidate = result.pointer("/candidates/0").ok_or_else(invalid)?;
        let id = candidate["id"].as_str().ok_or_else(invalid)?;
        let key = candidate["accesskey"].as_str().ok_or_else(invalid)?;
        let mut url = reqwest::Url::parse("http://lyrics.kugou.com/download").unwrap();
        url.query_pairs_mut().extend_pairs(&[
            ("ver", "1"),
            ("client", "pc"),
            ("id", id),
            ("accesskey", key),
            ("fmt", "lrc"),
            ("charset", "utf8"),
        ]);
        let result = json(url.as_str()).await?;
        decode_kg(result["content"].as_str().ok_or_else(invalid)?)?
    };
    Ok(LyricPayload {
        lyric,
        tlyric: String::new(),
        rlyric: String::new(),
    })
}
pub async fn artwork(
    track: &Track,
    url: Option<&str>,
    hosts: &HashSet<String>,
) -> Result<Option<String>> {
    let result = artwork_once(track, url, hosts).await;
    if result.is_err() && url.is_none() {
        let mut fallback = track.clone();
        fallback.artwork = None;
        if let Some(raw) = fallback.source_data.as_mut().and_then(|d| d.get_mut("raw")) {
            if let Some(object) = raw.as_object_mut() {
                object.remove("album_sizable_cover");
            }
            if let Some(object) = raw.get_mut("trans_param").and_then(Value::as_object_mut) {
                object.remove("union_cover");
            }
        }
        if fallback != *track {
            return artwork_once(&fallback, None, hosts).await;
        }
    }
    result
}
async fn artwork_once(
    track: &Track,
    url: Option<&str>,
    hosts: &HashSet<String>,
) -> Result<Option<String>> {
    validate_artwork(track, url)?;
    let mut target = url.map(str::to_owned).or_else(|| track.artwork.clone());
    if target.is_none() && track.source == "kg" {
        if let Some(raw) = track.source_data.as_ref().and_then(|d| d.get("raw")) {
            target = raw
                .get("album_sizable_cover")
                .or_else(|| raw.pointer("/trans_param/union_cover"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(|s| s.replace("{size}", "500"));
        }
    }
    if target.is_none() {
        if track.source == "kw" {
            target=Some(String::from_utf8(bytes(&format!("http://artistpicserver.kuwo.cn/pic.web?corp=kuwo&type=rid_pic&pictype=500&size=500&rid={}",track.source_id),true,&HashSet::new(),8192).await?).map_err(|_|invalid())?.trim().to_owned());
        } else if let Some(id) = track
            .source_data
            .as_ref()
            .and_then(|d| {
                d.get("albumId")
                    .or_else(|| d.pointer("/raw/album_id"))
                    .or_else(|| d.pointer("/raw/albumid"))
            })
            .and_then(|v| {
                v.as_str()
                    .map(str::to_owned)
                    .or_else(|| v.as_u64().map(|v| v.to_string()))
            })
        {
            if id.len() > 20 || !id.bytes().all(|b| b.is_ascii_digit()) {
                return Err(invalid());
            }
            let result = json(&format!(
                "http://mobilecdnbj.kugou.com/api/v3/album/info?albumid={id}"
            ))
            .await?;
            target = result
                .pointer("/data/imgurl")
                .and_then(Value::as_str)
                .map(|s| s.replace("{size}", "500"));
        }
    }
    let Some(target) = target.filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    // Only fixed, known platform image hosts qualify for built-in Fake-IP trust.
    let host = reqwest::Url::parse(&target)
        .map_err(|_| invalid())?
        .host_str()
        .unwrap_or("")
        .to_owned();
    let builtin = [
        "img1.kwcdn.kuwo.cn",
        "img1.kuwo.cn",
        "img2.kuwo.cn",
        "img3.kuwo.cn",
        "img4.kuwo.cn",
        "kwimg1.kuwo.cn",
        "imge.kugou.com",
    ]
    .contains(&host.as_str())
        && url.is_none();
    Ok(Some(image_data(
        &bytes(&target, builtin, hosts, IMAGE_LIMIT).await?,
    )?))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_bad_lyrics() {
        assert!(decode_kw(b"bad").is_err());
        assert!(decode_kg("!!!").is_err());
    }
    #[test]
    fn rejects_non_images() {
        for bytes in [b"<svg/>".as_slice(), b"<!DOCTYPE html>", b"RIFFxxxxWAVE"] {
            assert!(image_data(bytes).is_err());
        }
    }
    #[test]
    fn image_headers_and_size() {
        assert!(image_data(b"\x89PNG\r\n\x1a\nrest")
            .unwrap()
            .starts_with("data:image/png;base64,"));
        assert!(image_data(&vec![0; IMAGE_LIMIT + 1]).is_err());
    }
    #[test]
    fn decompression_is_bounded() {
        use std::io::Write;
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(&vec![b'a'; TEXT_LIMIT + 1]).unwrap();
        let mut data = b"TP=content\r\nlrcx=0\r\n\r\n".to_vec();
        data.extend(z.finish().unwrap());
        assert!(decode_kw(&data).is_err());
    }
    #[test]
    fn kw_preserves_plain_angle_brackets() {
        use std::io::Write;
        for plain in ["[00:01]<3 and a < b\n[00:02]still text", "[00:01]<1,> <-,2> <1,2,3> <html> end", "[00:01]这是一段带有 < 普通符号的歌词，而且这个符号后面的文字很长很长，超过六十四字节也必须完整保留"] {
            let mut z=flate2::write::ZlibEncoder::new(Vec::new(),flate2::Compression::default());
            z.write_all(plain.as_bytes()).unwrap();
            let mut data=b"TP=content\r\nlrcx=0\r\n\r\n".to_vec();data.extend(z.finish().unwrap());
            assert_eq!(decode_kw(&data).unwrap(),plain);
        }
    }
    #[test]
    fn kw_decode_and_word_tags() {
        use std::io::Write;
        let plain = b"[00:01.00]<1,2>hello<3,4> world";
        let xor: Vec<u8> = plain
            .iter()
            .enumerate()
            .map(|(i, b)| b ^ b"yeelion"[i % 7])
            .collect();
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        z.write_all(STANDARD.encode(xor).as_bytes()).unwrap();
        let mut data = b"TP=content\r\nlrcx=1\r\n\r\n".to_vec();
        data.extend(z.finish().unwrap());
        assert_eq!(decode_kw(&data).unwrap(), "[00:01.00]hello world");
    }
}
#[cfg(test)]
mod live_tests {
    use super::*;
    fn track(source: &str) -> Track {
        Track {
            id: "smoke".into(),
            source: source.into(),
            source_id: if source == "kw" {
                "228908".into()
            } else {
                "123456".into()
            },
            name: "晴天".into(),
            singer: "周杰伦".into(),
            album: String::new(),
            duration: 269.0,
            local_path: None,
            artwork: None,
            lyric: None,
            source_data: Some(
                serde_json::json!({"hash":"B3A52A7A958BF0AED0EBFBA2E9A818B7", "albumId":"1645030"}),
            ),
        }
    }
    #[test]
    fn normalized_kg_track_and_explicit_artwork_validation() {
        let mut t = track("kg");
        assert!(validate(&t).is_ok());
        assert_eq!(kg_hash(&t).unwrap(), "B3A52A7A958BF0AED0EBFBA2E9A818B7");
        t.source_data = None;
        assert!(validate(&t).is_ok(), "artwork ID does not require hash");
        assert!(kg_hash(&t).is_err());
        t.source_id = "B3A52A7A958BF0AED0EBFBA2E9A818B7".into();
        assert!(kg_hash(&t).is_ok());
        t.source_data =
            Some(serde_json::json!({"raw":{"FileHash":"0123456789abcdef0123456789abcdef"}}));
        assert_eq!(kg_hash(&t).unwrap(), "0123456789abcdef0123456789abcdef");
        for source in ["tx", "wy", "mg", "local"] {
            t.source = source.into();
            assert!(validate_artwork(&t, Some("https://example.com/cover.png")).is_ok());
            assert!(validate_artwork(&t, None).is_err());
        }
        for url in [
            "file:///tmp/image.png",
            "data:image/png;base64,abcd",
            "https://user:pass@example.com/a",
            "http://127.0.0.1/a",
        ] {
            assert!(validate_artwork(&t, Some(url)).is_err());
        }
    }
    #[test]
    fn rejects_invalid_inputs() {
        let mut t = track("kw");
        t.source_id = "../1".into();
        assert!(validate(&t).is_err());
        t = track("kg");
        t.duration = f64::NAN;
        assert!(validate(&t).is_err());
        t = track("kg");
        t.source_id = "xyz".into();
        assert!(validate(&t).is_err());
    }
    #[tokio::test]
    #[ignore = "requires live Kuwo and Kugou metadata services"]
    async fn platform_metadata_smoke() {
        for source in ["kw", "kg"] {
            let t = track(source);
            let lyrics =
                tokio::time::timeout(std::time::Duration::from_secs(20), super::lyrics(&t))
                    .await
                    .unwrap()
                    .unwrap();
            let lines = lyrics
                .lyric
                .lines()
                .filter(|l| l.starts_with('[') && l.contains(':'))
                .count();
            assert!(lines > 10);
            println!(
                "{source}: lyrics {} bytes, {lines} timed lines",
                lyrics.lyric.len()
            );
            let image = tokio::time::timeout(
                std::time::Duration::from_secs(20),
                artwork(&t, None, &HashSet::new()),
            )
            .await
            .unwrap()
            .unwrap()
            .unwrap();
            assert!(image.starts_with("data:image/"));
            println!("{source}: verified artwork data URL {} bytes", image.len());
        }
    }
}
