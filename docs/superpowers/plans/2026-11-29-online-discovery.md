# Online discovery implementation plan

**Goal:** 两平台真实歌单与排行榜浏览、详情、分页、播放与收藏。
**Architecture:** Rust 固定接口请求，Vue 独立规范化层与页面，沿用播放器和资料库。
**Tech Stack:** Tauri 2、Rust/reqwest、Vue 3/TypeScript、Vitest。

## Constraints
保留原有未提交工作；不扩大脚本授权；不引入聚合服务；先失败测试再实现；在现有 codex/tauri-core-migration 分支开发。

## Shared contract
Command discovery_request args: requestId:string, source:'kw'|'kg', operation:'playlists'|'playlist'|'boards'|'board', id:string, sort:'recommend'|'hot', page:number.
列表每页20、歌曲每页30。返回原上游JSON；kg playlist 特例返回 {songs: special/song原JSON, info: special/info原JSON}。
Rust 构造固定 URL，主窗口鉴权、32并发、20秒总超时、8MiB读取限额、取消和私网策略沿用。只扩展 builtin 请求的固定域名。
前端 DiscoverySource = 'kw'|'kg'; DiscoverySort='recommend'|'hot'; DiscoveryOperation同上。在线条目{id,name,description,author,artwork?}。条目页{items,page,hasMore,total?:number}。歌曲页{tracks,page,limit,total,name,description,author,artwork?}。
请求函数 getPlaylists(source,sort,page,signal)、getPlaylist(source,id,page,signal)、getBoards(source,signal)、getBoard(source,id,page,signal)。所有信号均桥接cancel_request。

## Task 1: native APIs
Files: src-tauri/src/discovery.rs (new), network.rs, commands.rs, lib.rs.
- [x] 单测先验证非法来源/id/操作/排序/页码拒绝及固定URL参数，运行观察未实现错误。
- [x] 实现URL构建和受控JSON请求，注册主窗口命令及取消逻辑。
- [x] 增加单独ignored的两平台真实列表→详情和目录→歌曲联调，运行测试和真实请求。

## Task 2: normalization and UI
Files: src/features/discovery/{types,providers,PlaylistsView,PlaylistDetailView,LeaderboardView,DiscoveryTracks}.ts/.vue, scoped CSS, tests/discovery/*.
- [x] 对原上游形状编写失败解析测试，非JSON/错误响应必须抛错；kw sourceid与kg hash映射、song_duration和音质hash保真。
- [x] 实现解析、固定command适配与AbortSignal桥接。
- [x] 组件先写失败测试，覆盖平台切换、详情路由、分页、重试、播放和收藏。
- [x] 实现3页面与共享歌曲组件，按路由query读取状态；先清除过期数据、取消旧请求，使用generation避免迟到结果覆盖；保留列表返回上下文。
- [x] 接入现有路由，复用TrackTable/player/library；封面仅平台https图床，不改CSP；空态、错误、键盘与长文本支持。

## Task 3: integration and verification
- [x] 审查任务代码，修复阻塞发现，执行独立整体验证。
- [x] npm test、npm run build、npm run format:check；Rust1.92 cargo test --offline、cargo fmt --check；单独运行真实discovery联调。
- [x] 尽可能观察界面布局与导航，明确浏览器预览不等于原生音频验收。
- [x] 更新MIGRATION与本轮VALIDATION，准确记录实际平台支持及尚未验收项；仅提交本轮变更。
