use crate::error::{AppError, Result};
use reqwest::Url;

fn urls(source: &str, operation: &str, id: &str, sort: &str, page: u32) -> Result<Vec<Url>> {
    if !["kw", "kg"].contains(&source)
        || !["playlists", "playlist", "boards", "board"].contains(&operation)
        || !["recommend", "hot"].contains(&sort)
        || !(1..=1000).contains(&page)
        || id.len() > 20
        || (!id.is_empty() && !id.bytes().all(|b| b.is_ascii_digit()))
        || (["playlist", "board"].contains(&operation) && id.is_empty())
    {
        return Err(AppError::new(
            "VALIDATION",
            "平台、操作、编号、排序或页码无效",
        ));
    }
    let zero = (page - 1).to_string();
    let page = page.to_string();
    let addresses = match (source, operation) {
        ("kw", "playlists") => vec![format!("http://wapi.kuwo.cn/api/pc/classify/playlist/getRcmPlayList?loginUid=0&loginSid=0&appUid=76039576&pn={page}&rn=20&order={}", if sort == "hot" {"hot"} else {"new"})],
        ("kw", "playlist") => vec![format!("http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid={id}&pn={zero}&rn=30&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.0.5.0_W1&newver=1")],
        ("kw", "boards") => vec!["http://qukudata.kuwo.cn/q.k?op=query&cont=tree&node=2&pn=0&rn=1000&fmt=json&level=2".into()],
        ("kw", "board") => vec![format!("http://kbangserver.kuwo.cn/ksong.s?from=pc&fmt=json&pn={zero}&rn=30&type=bang&data=content&id={id}&show_copyright_off=0&pcmp4=1&isbang=1")],
        ("kg", "playlists") => vec![format!("http://www2.kugou.kugou.com/yueku/v9/special/getSpecial?is_ajax=1&cdn=cdn&t={}&c=&p={page}",if sort=="hot" {"6"} else {"5"})],
        ("kg", "playlist") => vec![format!("http://mobilecdnbj.kugou.com/api/v3/special/song?specialid={id}&page={page}&pagesize=30&version=9108&plat=0"),format!("http://mobilecdnbj.kugou.com/api/v5/special/info?specialid={id}")],
        ("kg", "boards") => vec!["http://mobilecdnbj.kugou.com/api/v5/rank/list?version=9108&plat=0&showtype=2&parentid=0&apiver=6&area_code=1&withsong=1".into()],
        ("kg", "board") => vec![format!("http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=1&plat=0&pagesize=30&area_code=1&page={page}&rankid={id}&with_res_tag=0&show_portrait_mv=1")],
        _ => unreachable!(),
    };
    addresses
        .iter()
        .map(|address| Url::parse(address).map_err(|e| AppError::new("URL", e)))
        .collect()
}

pub async fn request(
    source: &str,
    operation: &str,
    id: &str,
    sort: &str,
    page: u32,
) -> Result<serde_json::Value> {
    let urls = urls(source, operation, id, sort, page)?;
    let songs = crate::network::fetch_builtin_json(urls[0].as_str()).await?;
    if urls.len() == 2 {
        let info = crate::network::fetch_builtin_json(urls[1].as_str()).await?;
        Ok(serde_json::json!({"songs": songs, "info": info}))
    } else {
        Ok(songs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_requests() {
        for (source, op, id, sort, page) in [
            ("xx", "playlists", "", "hot", 1),
            ("kw", "other", "", "hot", 1),
            ("kw", "playlist", "1&url=bad", "hot", 1),
            ("kg", "board", "", "hot", 1),
            ("kw", "boards", "", "bad", 1),
            ("kw", "playlists", "", "hot", 0),
            ("kg", "playlists", "", "hot", 1001),
        ] {
            assert!(urls(source, op, id, sort, page).is_err());
        }
    }
    #[test]
    fn fixed_urls_and_pagination() {
        for source in ["kw", "kg"] {
            for op in ["playlists", "playlist", "boards", "board"] {
                let result = urls(source, op, "123", "hot", 2).unwrap();
                assert_eq!(
                    result.len(),
                    if source == "kg" && op == "playlist" {
                        2
                    } else {
                        1
                    }
                );
                let (host, path, key) = match (source, op) {
                    ("kw", "playlists") => (
                        "wapi.kuwo.cn",
                        "/api/pc/classify/playlist/getRcmPlayList",
                        "pn",
                    ),
                    ("kw", "playlist") => ("nplserver.kuwo.cn", "/pl.svc", "pn"),
                    ("kw", "boards") => ("qukudata.kuwo.cn", "/q.k", "pn"),
                    ("kw", "board") => ("kbangserver.kuwo.cn", "/ksong.s", "pn"),
                    ("kg", "playlists") => {
                        ("www2.kugou.kugou.com", "/yueku/v9/special/getSpecial", "p")
                    }
                    ("kg", "playlist") => ("mobilecdnbj.kugou.com", "/api/v3/special/song", "page"),
                    ("kg", "boards") => ("mobilecdnbj.kugou.com", "/api/v5/rank/list", "parentid"),
                    _ => ("mobilecdnbj.kugou.com", "/api/v3/rank/song", "page"),
                };
                assert_eq!(result[0].host_str(), Some(host));
                assert_eq!(result[0].path(), path);
                let expected_page = if op == "boards" {
                    "0"
                } else if source == "kw" && op != "playlists" {
                    "1"
                } else {
                    "2"
                };
                assert!(result[0]
                    .query_pairs()
                    .any(|(k, v)| k == key && v == expected_page));
                if op == "playlist" || op == "board" {
                    let id_key = match (source, op) {
                        ("kw", "playlist") => "pid",
                        ("kg", "playlist") => "specialid",
                        ("kg", _) => "rankid",
                        _ => "id",
                    };
                    assert!(result[0]
                        .query_pairs()
                        .any(|(k, v)| k == id_key && v == "123"));
                }
                if result.len() == 2 {
                    assert_eq!(result[1].host_str(), Some("mobilecdnbj.kugou.com"));
                    assert_eq!(result[1].path(), "/api/v5/special/info");
                    assert!(result[1]
                        .query_pairs()
                        .any(|(k, v)| k == "specialid" && v == "123"));
                }
            }
        }
        let kw = urls("kw", "playlist", "123", "hot", 2).unwrap();
        assert_eq!(kw[0].host_str(), Some("nplserver.kuwo.cn"));
        assert!(kw[0].query_pairs().any(|(k, v)| k == "pn" && v == "1"));
        assert!(kw[0].query_pairs().any(|(k, v)| k == "rn" && v == "30"));
        assert!(urls("kw", "playlists", "", "recommend", 1).unwrap()[0]
            .query_pairs()
            .any(|(k, v)| k == "order" && v == "new"));
        assert!(urls("kg", "playlists", "", "hot", 1).unwrap()[0]
            .query_pairs()
            .any(|(k, v)| k == "t" && v == "6"));
    }
}

#[cfg(test)]
mod live_tests {
    use serde_json::Value;
    fn id(value: &Value) -> String {
        value
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| value.as_u64().unwrap().to_string())
    }
    #[tokio::test]
    #[ignore = "requires live discovery platform network"]
    async fn discovery_smoke() {
        for source in ["kw", "kg"] {
            let lists = super::request(source, "playlists", "", "recommend", 1)
                .await
                .unwrap();
            let first = if source == "kw" {
                &lists["data"]["data"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|row| row["digest"] == "8")
                    .unwrap()["id"]
            } else {
                &lists["special_db"][0]["specialid"]
            };
            let playlist_id = id(first);
            let detail = super::request(source, "playlist", &playlist_id, "recommend", 1)
                .await
                .unwrap();
            assert!(
                detail.get("errcode").is_none_or(|code| code == 0),
                "{source}: {detail}"
            );
            let songs = if source == "kw" {
                &detail["musiclist"]
            } else {
                &detail["songs"]["data"]["info"]
            };
            assert!(
                songs.as_array().is_some_and(|rows| !rows.is_empty()),
                "{source} playlist {playlist_id}: {detail}"
            );
            println!(
                "{source} first playlist {playlist_id}: {} songs",
                songs.as_array().unwrap().len()
            );
            let boards = super::request(source, "boards", "", "recommend", 1)
                .await
                .unwrap();
            let first = if source == "kw" {
                &boards["child"][0]["sourceid"]
            } else {
                &boards["data"]["info"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|row| row["isvol"] == 1)
                    .unwrap()["rankid"]
            };
            let board_id = id(first);
            let detail = super::request(source, "board", &board_id, "recommend", 1)
                .await
                .unwrap();
            assert!(
                detail.get("errcode").is_none_or(|code| code == 0),
                "{source}: {detail}"
            );
            let songs = if source == "kw" {
                &detail["musiclist"]
            } else {
                &detail["data"]["info"]
            };
            println!(
                "{source} first board {board_id}: {}",
                detail.to_string().chars().take(500).collect::<String>()
            );
            assert!(
                songs.as_array().is_some_and(|rows| !rows.is_empty()),
                "{source} board {board_id}: {detail}"
            );
            println!(
                "{source} first board {board_id}: {} songs",
                songs.as_array().unwrap().len()
            );
        }
    }
}
