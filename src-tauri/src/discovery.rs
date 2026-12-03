use crate::error::{AppError, Result};
use reqwest::Url;

fn urls(source: &str, operation: &str, id: &str, sort: &str, page: u32) -> Result<Vec<Url>> {
    if !["kw", "kg", "tx", "wy", "mg"].contains(&source)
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
    let page_num = page;
    let zero = (page_num - 1).to_string();
    let page = page_num.to_string();
    let addresses = match (source, operation) {
        ("kw", "playlists") => vec![format!("http://wapi.kuwo.cn/api/pc/classify/playlist/getRcmPlayList?loginUid=0&loginSid=0&appUid=76039576&pn={page}&rn=20&order={}", if sort == "hot" {"hot"} else {"new"})],
        ("kw", "playlist") => vec![format!("http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid={id}&pn={zero}&rn=30&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.0.5.0_W1&newver=1")],
        ("kw", "boards") => vec!["http://qukudata.kuwo.cn/q.k?op=query&cont=tree&node=2&pn=0&rn=1000&fmt=json&level=2".into()],
        ("kw", "board") => vec![format!("http://kbangserver.kuwo.cn/ksong.s?from=pc&fmt=json&pn={zero}&rn=30&type=bang&data=content&id={id}&show_copyright_off=0&pcmp4=1&isbang=1")],
        ("kg", "playlists") => vec![format!("http://www2.kugou.kugou.com/yueku/v9/special/getSpecial?is_ajax=1&cdn=cdn&t={}&c=&p={page}",if sort=="hot" {"6"} else {"5"})],
        ("kg", "playlist") => vec![format!("http://mobilecdnbj.kugou.com/api/v3/special/song?specialid={id}&page={page}&pagesize=30&version=9108&plat=0"),format!("http://mobilecdnbj.kugou.com/api/v5/special/info?specialid={id}")],
        ("kg", "boards") => vec!["http://mobilecdnbj.kugou.com/api/v5/rank/list?version=9108&plat=0&showtype=2&parentid=0&apiver=6&area_code=1&withsong=1".into()],
        ("kg", "board") => vec![format!("http://mobilecdnbj.kugou.com/api/v3/rank/song?version=9108&ranktype=1&plat=0&pagesize=30&area_code=1&page={page}&rankid={id}&with_res_tag=0&show_portrait_mv=1")],
        ("tx", "playlists") => {
            let payload = serde_json::json!({"comm":{"cv":1602,"ct":20},"playlist":{"module":"music.playlist.PlaylistSquare","method":"GetRecommendWhole","param":{"IsReqFeed":true,"FeedReq":{"From":(page_num - 1) * 36,"Size":36}}}});
            let mut url = Url::parse("https://u.y.qq.com/cgi-bin/musicu.fcg").unwrap();
            url.query_pairs_mut().append_pair("format", "json").append_pair("data", &payload.to_string());
            vec![url.to_string()]
        }
        ("tx", "playlist") => {
            let payload = serde_json::json!({"comm":{"cv":4747474,"ct":24,"format":"json","uin":0},"req_1":{"module":"music.srfDissInfo.aiDissInfo","method":"uniform_get_Dissinfo","param":{"disstid":id.parse::<u64>().map_err(|e| AppError::new("VALIDATION",e))?,"userinfo":1,"tag":1,"orderlist":1,"song_begin":(page_num-1)*30,"song_num":30,"onlysonglist":0,"enc_host_uin":""}}});
            let mut url = Url::parse("https://u.y.qq.com/cgi-bin/musicu.fcg").unwrap();
            url.query_pairs_mut().append_pair("format","json").append_pair("data",&payload.to_string());
            vec![url.to_string()]
        }
        ("tx", "boards") => vec!["https://c.y.qq.com/v8/fcg-bin/fcg_myqq_toplist.fcg?g_tk=1928093487&inCharset=utf-8&outCharset=utf-8&notice=0&format=json&uin=0&needNewCode=1&platform=h5".into()],
        ("tx", "board") => vec![format!("https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid={id}&page={}&num=30&song_begin={}&song_num=30&format=json", page, (page_num - 1) * 30)],
        ("wy", "playlists") => vec![format!("https://music.163.com/api/playlist/list?cat=%E5%85%A8%E9%83%A8&order={}&limit=30&offset={}", if sort == "hot" { "hot" } else { "new" }, (page_num - 1) * 30)],
        ("wy", "playlist") | ("wy", "board") => vec![format!("https://music.163.com/api/playlist/detail?id={id}&limit=1000&offset={}", 0)],
        ("mg", "playlists") => vec![format!("https://app.c.nf.migu.cn/pc/bmw/page-data/playlist-square-recommend/v1.0?templateVersion=2&pageNo={page}")],
        ("mg", "playlist") => vec![format!("https://app.c.nf.migu.cn/MIGUM3.0/resource/playlist/song/v2.0?pageNo={page}&pageSize=30&playlistId={id}"), format!("https://c.musicapp.migu.cn/MIGUM3.0/resource/playlist/v2.0?playlistId={id}")],
        ("mg", "board") => vec![format!("https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/querycontentbyId.do?columnId={id}&needAll=0")],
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
    if operation == "boards" && source == "wy" {
        return Ok(serde_json::json!({"list":[
            {"id":19723756,"name":"飙升榜"},{"id":3779629,"name":"新歌榜"},{"id":2884035,"name":"原创榜"},{"id":3778678,"name":"热歌榜"}
        ]}));
    }
    if operation == "boards" && source == "mg" {
        return Ok(serde_json::json!({"list":[
            {"id":27553319,"name":"新歌榜"},{"id":27186466,"name":"热歌榜"},{"id":27553408,"name":"原创榜"},{"id":23189399,"name":"内地榜"},{"id":19190036,"name":"欧美榜"}
        ]}));
    }
    let urls = urls(source, operation, id, sort, page)?;
    let songs = if source == "tx" && operation == "playlist" {
        let mut headers = std::collections::HashMap::new();
        headers.insert("Origin".into(), "https://y.qq.com".into());
        headers.insert(
            "Referer".into(),
            format!("https://y.qq.com/n/yqq/playsquare/{id}.html"),
        );
        crate::network::fetch_builtin_json_request(crate::network::HttpRequest {
            url: urls[0].to_string(),
            method: "GET".into(),
            headers,
            body: None,
            body_base64: None,
            timeout_ms: None,
        })
        .await?
    } else {
        crate::network::fetch_builtin_json(urls[0].as_str()).await?
    };
    if source == "tx" && operation == "playlist" {
        if songs["code"] != 0
            || songs["req_1"]["code"] != 0
            || !songs["req_1"]["data"]["songlist"].is_array()
        {
            return Err(AppError::new("PLATFORM", "QQ 歌单访问受限或返回错误"));
        }
        return Ok(songs["req_1"]["data"].clone());
    }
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
    fn qq_playlist_requests_the_selected_page_through_current_api() {
        let urls = urls("tx", "playlist", "9466230618", "recommend", 2).unwrap();
        assert_eq!(urls[0].host_str(), Some("u.y.qq.com"));
        let data = urls[0]
            .query_pairs()
            .find(|(key, _)| key == "data")
            .unwrap()
            .1
            .into_owned();
        let payload: serde_json::Value = serde_json::from_str(&data).unwrap();
        assert_eq!(payload["req_1"]["param"]["song_begin"], 30);
        assert_eq!(payload["req_1"]["param"]["song_num"], 30);
        assert_eq!(payload["req_1"]["param"]["disstid"], 9466230618_u64);
    }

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

    #[test]
    fn fixed_urls_for_migrated_platforms() {
        for (source, operation, host, path) in [
            ("tx", "playlists", "u.y.qq.com", "/cgi-bin/musicu.fcg"),
            ("tx", "playlist", "u.y.qq.com", "/cgi-bin/musicu.fcg"),
            (
                "tx",
                "boards",
                "c.y.qq.com",
                "/v8/fcg-bin/fcg_myqq_toplist.fcg",
            ),
            (
                "tx",
                "board",
                "c.y.qq.com",
                "/v8/fcg-bin/fcg_v8_toplist_cp.fcg",
            ),
            ("wy", "playlists", "music.163.com", "/api/playlist/list"),
            ("wy", "playlist", "music.163.com", "/api/playlist/detail"),
            ("wy", "board", "music.163.com", "/api/playlist/detail"),
            (
                "mg",
                "playlists",
                "app.c.nf.migu.cn",
                "/pc/bmw/page-data/playlist-square-recommend/v1.0",
            ),
            (
                "mg",
                "playlist",
                "app.c.nf.migu.cn",
                "/MIGUM3.0/resource/playlist/song/v2.0",
            ),
            (
                "mg",
                "board",
                "app.c.nf.migu.cn",
                "/MIGUM2.0/v1.0/content/querycontentbyId.do",
            ),
        ] {
            let result = urls(
                source,
                operation,
                if operation == "playlists" || operation == "boards" {
                    ""
                } else {
                    "123"
                },
                "hot",
                2,
            )
            .unwrap();
            assert_eq!(result[0].host_str(), Some(host), "{source} {operation}");
            assert_eq!(result[0].path(), path, "{source} {operation}");
        }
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

    #[tokio::test]
    #[ignore = "requires live QQ, NetEase and Migu platform network"]
    async fn migrated_platform_discovery_smoke() {
        let cases = [
            ("tx", "7217720898", "26"),
            ("wy", "3779629", "3778678"),
            ("mg", "161044573", "27553319"),
        ];
        for (source, playlist_id, board_id) in cases {
            let lists = super::request(source, "playlists", "", "recommend", 1).await;
            assert!(lists.is_ok(), "{source} playlists: {:?}", lists.err());
            let boards = super::request(source, "boards", "", "recommend", 1).await;
            assert!(boards.is_ok(), "{source} boards: {:?}", boards.err());
            let playlist = super::request(source, "playlist", playlist_id, "recommend", 1).await;
            assert!(playlist.is_ok(), "{source} playlist: {:?}", playlist.err());
            let board = super::request(source, "board", board_id, "recommend", 1).await;
            assert!(board.is_ok(), "{source} board: {:?}", board.err());
            let lists = lists.unwrap();
            let boards = boards.unwrap();
            let playlist = playlist.unwrap();
            let board = board.unwrap();
            let arrays = match source {
                "tx" => [
                    lists.pointer("/playlist/data/FeedRsp/List"),
                    boards.pointer("/data/topList"),
                    playlist.get("songlist"),
                    board.pointer("/songlist"),
                ],
                "wy" => [
                    lists.get("playlists"),
                    boards.get("list"),
                    playlist.pointer("/result/tracks"),
                    board.pointer("/result/tracks"),
                ],
                _ => [
                    lists
                        .pointer("/data/contents")
                        .or_else(|| lists.pointer("/data/contentItemList")),
                    boards.get("list"),
                    playlist.pointer("/songs/data/songList"),
                    board.pointer("/columnInfo/contents"),
                ],
            };
            for (kind, value) in ["playlists", "boards", "playlist", "board"]
                .into_iter()
                .zip(arrays)
            {
                assert!(
                    value.is_some_and(Value::is_array),
                    "{source} {kind} response shape: {value:?}"
                );
            }
            println!(
                "{source}: playlists={}, boards={}, playlist={}, board={}",
                lists.to_string().len(),
                boards.to_string().len(),
                playlist.to_string().len(),
                board.to_string().len()
            );
        }
    }
}
