# QQ、网易云与咪咕发现链路验证

日期：2026-12-01（Asia/Shanghai）

## 已验证

- Rust discovery 路由覆盖三平台歌单列表、榜单目录、歌单详情和榜单详情。
- Vue 端覆盖三平台列表、详情、歌曲字段、分页和平台切换。
- 发现曲目保留 `source` 与 `sourceData`，播放继续交给已激活的 source runtime。
- QQ、网易云和咪咕真实请求均返回预期数组结构：歌单列表、榜单目录、歌单歌曲、榜单歌曲。
- QQ 详情请求使用平台要求的 Origin/Referer；网易云详情使用 `result.tracks`；咪咕详情使用歌曲与目录响应组合。

## 自动化验证

```text
npm test                         138/138 通过
npm run build                    通过
cargo check --manifest-path ...  通过
cargo fmt --check                通过
cargo test discovery::tests      通过
```

真实联调命令：

```text
cargo test --manifest-path src-tauri/Cargo.toml \
  discovery::live_tests::migrated_platform_discovery_smoke -- --ignored --nocapture
```

结果：通过。2026-12-01 本次运行中三平台返回数据规模如下（仅记录响应体大小）：

- QQ：歌单 71903 字节，榜单 8877 字节，歌单详情 54067 字节，榜单详情 27092 字节。
- 网易云：歌单 65 字节，榜单 147 字节，歌单详情 334689 字节，榜单详情 620400 字节。
- 咪咕：歌单约 107 KB，榜单 185 字节，歌单详情 22952 字节，榜单详情 342359 字节。

## 仍需补充

本次 smoke 验证了 Rust 请求和响应结构，不等同于完整原生验收。仍需在桌面窗口逐项观察三平台页面、分页、播放本页、收藏、source runtime 取链、下载和实际声音输出。
