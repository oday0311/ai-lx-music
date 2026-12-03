# QQ、网易云与咪咕搜索迁移设计

## 目标

在现有 Tauri 搜索链路中启用 `tx`（QQ 音乐）、`wy`（网易云音乐）和 `mg`（咪咕音乐），保持当前取消、分页、竞态保护、超时、请求并发上限、响应体大小上限和私网/DNS 防护。

## 方案

Rust `network::search` 按平台拼接各自公开搜索请求，统一复用 `fetch_with_policy(..., builtin_search = true, ...)`。平台只增加固定域名白名单，不开放任意地址。响应必须为 2xx JSON；状态码或 JSON 结构不符合预期时返回现有 `PROVIDER`/`HTTP` 错误。

前端 `providers.ts` 扩展下拉列表和 `normalizeSearch`。每个平台只解析搜索结果必要字段：稳定歌曲 ID、歌曲名、歌手、专辑、时长、总数和原始行数据；缺少稳定 ID 的行丢弃，平台内重复 ID 去重。所有返回轨道沿用 `source: SourceId` 和 `${source}:${sourceId}` 主键格式。QQ/网易云/咪咕的质量字段只在响应明确提供时映射到现有 `sourceData.types`。

## 平台接口和映射

- QQ：使用桌面搜索接口，请求页码从 1 开始；从 `body.song.list` 读取结果，ID 优先 `mid`/`id`，歌手读取 `singer[].name`，专辑读取 `album.name`，时长读取秒数或 `interval`。
- 网易云：使用 `/api/search/song/list/page` 兼容接口；从 `data.resources[].baseInfo.simpleSongData` 读取结果，ID 为 `id`，歌手来自 `ar[].name`，专辑来自 `al.name`，时长 `dt / 1000`，总数 `data.totalCount`。
- 咪咕：使用签名后的 `searchAll` 接口；从 `songResultData.resultList` 的分组行读取结果，ID 优先 `copyrightId`/`songId`，歌手读取 `singerList`，专辑读取 `album`，时长读取 `duration`，总数 `songResultData.totalCount`。

## 测试

先为三种响应写最小正常、空结果和结构变化失败测试；为 Rust 搜索路由写平台 URL/参数和未知平台拒绝测试。随后运行前端 Vitest、Rust `cargo test`、`npm run build` 和格式检查。只报告当前工作区实际结果，不覆盖已有未提交改动。
