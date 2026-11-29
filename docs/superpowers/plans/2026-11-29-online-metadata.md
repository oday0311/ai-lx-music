# Online metadata implementation plan

**Goal:** 两平台在线歌词与封面，兼容源动作，独立加载与失败恢复。
**Architecture:** Rust固定平台查询及有界图片读取；源runtime泛化动作；播放器拥有按代次取消的资源任务；Vue组件展示状态。
**Constraints:** 已批准设计见同日online-metadata-design；不改原用户数据/不混入已有未提交工作；本地LRC优先；不阻塞播放；不扩大任意IPC/CSP权限。

## Shared interfaces
LyricPayload {lyric:string,tlyric:string,rlyric:string}。
Native commands fetch_track_lyrics({requestId,track}) -> LyricPayload; fetch_track_artwork({requestId,track,url:null|string}) -> string|null (validated image data URL)。共享cancel_request，限定主窗口。
Player additions tlyric,rlyric,artwork:string; lyricsLoading,artworkLoading:boolean; lyricsError,artworkError:string。保留player.lyric。
Player exports setMetadataResolvers({lyrics:(track,signal)=>Promise<LyricPayload|null>,artwork:(track,signal)=>Promise<string|null>}), retryLyrics(),retryArtwork(),setLocalLyrics(text)。源store安装resolver；无源或未声明动作直接平台回退，源动作失败亦回退。
SourceRuntime保持resolve(track,quality)，新增getLyrics(track,signal?)和getPicture(track,signal?)，检查manifest动作、返回类型/大小，getPicture仅返回经校验publicHTTP(S)URL交原生读取。

## Task 1: native metadata (backend agent)
Own src-tauri/src/metadata.rs(new),network.rs,commands.rs,lib.rs,Cargo.toml/Cargo.lock if needed.
- [x] 先写失败的解码/限额/参数/图片文件头测试，再实现固定平台接口与受控fetch。
- [x] 两命令接通既有登记、取消、20sec、32并发、私网策略；大响应/解压有界。
- [x] 增加单独ignored的真实两平台歌词/封面smoke，跑Rust1.92单测与真实测试。

## Task 2: source and playback integration (integration agent)
Own src/features/sources/{protocol,runtime,store}.ts; src/features/player/store.ts; new src/features/metadata/*; tests/sources and tests/player additions.
- [x] 先测试源动作声明/响应校验/取消，复用runtime请求流程，保持resolve兼容。
- [x] 先测独立元数据任务、换曲/换源迟到结果丢弃、错误不污染播放、重试与本地导入优先，再实现player加载状态。
- [x] source store组装已有数据→声明源能力→原生平台回退，并保留FakeIP授权反馈。

## Task 3: UI (root)
Own LyricsPanel.vue,PlayerBar.vue,SettingsView.vue only necessary hunk, tests/lyrics and tests/player component tests.
- [x] 先写组件行为测试，再显示原文/翻译/罗马音、加载/失败/重试及安全封面。
- [x] 本地LRC导入改用setLocalLyrics；保留用户其他改动。

## Task 4: integration and review
- [x] 独立审查前后端边界，修复具体发现。
- [x] 完整前端测试/build/format、Rust测试/format、单独真实联调；尽可能原生验收，不重复已知失效UI工具。
- [x] 更新迁移/兼容/验证记录和README过时说明；只提交本轮文件和共享文件必要hunk。
