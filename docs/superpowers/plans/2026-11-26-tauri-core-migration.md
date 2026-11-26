# AI LX Music Core Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在独立 ai-lx-music 项目交付可实际运行的 Tauri 音乐助手核心，保留 LX 页面结构并优化必要的视觉细节。

**Architecture:** Vue 3 与 TypeScript 管理页面、状态和 HTMLAudioElement；Rust 提供 SQLite、受控网络和本地媒体访问。统一桌面适配接口，自定义源运行于不暴露 Tauri IPC 的独立脚本 Worker，通过主界面代理受控请求。

**Tech Stack:** Tauri 2、Vue 3、TypeScript、Vite、Vue Router、Vitest、Vue Test Utils、Rust、rusqlite、reqwest、Tokio。

## Global Constraints

- 源项目：../lx-music-desktop（LX Music 2.12.6）；目标项目独立存储，原项目及原用户数据不修改。
- 使用 Tauri 2、Vue 3、TypeScript、Vite 和 Rust。
- 保留现有页面结构和主要交互，在必要处优化字体、间距、色彩、列表密度、播放区域和状态反馈。
- 复用代码时保留原始许可证、版权和项目使用条款。
- 前端不得依赖 Electron 和 Node.js，不通过 mock 或空实现宣称完成迁移。
- 未迁移页面明确说明状态，不提供假按钮。
- 首次版本不直接打开或修改原 LX 数据库，提供列表文件导入导出路径。
- 外部服务不可用时如实记录，不以模拟数据代替联调结果。
- 打包验证以当前 macOS 为起点，其余系统需各自环境验证。
- 用户要求每次启动 superpower 前获得批准；本计划不授权启动任何其他技能或子代理。

## 当前执行记录（2026-11-26）

- Tasks 1–4：核心实现已落地；本地播放、持久化与原生窗口已验证。备份的原生交互和最小窗口人工检查尚未全部完成。
- Task 5：酷我、酷狗实现并完成真实请求；QQ、网易、咪咕保留为后续迁移，不在 UI 暴露。
- Tasks 6–7：基础音源协议、隔离、HTTP、部分工具与 LRC 已实现。原生契约脚本通过；外部真实音源联调、RSA、二进制 HTTP 和源歌词仍有缺口。
- Task 8：前端 31 项测试、Rust 7 项本地测试、真实搜索、编译与 Release .app 通过。人工原生验收范围以 docs/VALIDATION.md 为准。
- 追加：用户指定 pdone/lx-music-source，已实现实时获取 latest.js 的原生入口；已下载并保存 qingliang 2.1.0。审查后的媒体流式转发与状态修复已落地，3 项真实网络检查通过。
- 下列原始复选框保留，未将未执行的细项标记为完成。当前交付为可运行核心版本，不宣称全部计划或完整重构已完成。

## Scope and execution

本计划覆盖设计的第一阶段。下载、同步、桌面歌词、托盘、快捷键、Scheme 和开放 API 作为独立后续迁移计划，不以本阶段完成宣称整体重构完成。先完成任务 1–4 得到可用的本地播放器，再完成任务 5–8 得到在线核心。采用当前独立仓库即可，不需要额外 worktree。

## File structure

- `src/domain/music.ts`：歌曲、歌单、搜索结果和应用设置类型。
- `src/platform/desktop.ts`：Tauri command 封装；`src/platform/contracts.ts`：跨边界请求类型。
- `src/features/library/{store.ts,LibraryView.vue,importExport.ts}`：歌单状态、页面和格式校验。
- `src/features/player/{engine.ts,store.ts,PlayerBar.vue,queue.ts}`：音频状态与队列。
- `src/features/lyrics/{parse.ts,LyricsPanel.vue}`：LRC 时间轴与展示。
- `src/features/search/{providers.ts,SearchView.vue,store.ts}`：平台搜索和请求竞态处理。
- `src/features/sources/{protocol.ts,runtime.ts,source.worker.ts,SettingsView.vue}`：音源协议、生命周期与设置。
- `src/components/{AppSidebar.vue,TrackTable.vue,StatePanel.vue}`：共用交互组件。
- `src/{App.vue,main.ts,router.ts,styles/tokens.css,styles/app.css}`：布局、入口与主题。
- `src-tauri/src/{lib.rs,error.rs,commands.rs,models.rs,db.rs,network.rs,media.rs}`：原生服务与权限边界。
- `tests/{library,player,lyrics,search,sources}/*.test.ts`：行为测试。
- `docs/{MIGRATION.md,VALIDATION.md,SOURCE-COMPATIBILITY.md}`：迁移矩阵、验证证据和脚本兼容表。

## Task 1: Launchable Tauri application and typed boundary

**Files:** Create `package.json`, `package-lock.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `src/main.ts`, `src/App.vue`, `src/domain/music.ts`, `src/platform/contracts.ts`, `src/platform/desktop.ts`, `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/main.json`, `src-tauri/src/{main.rs,lib.rs,commands.rs,error.rs,models.rs}`, `.gitignore`, `README.md`, `LICENSE`, `NOTICE`.

**Interfaces:** Produces these shared types; Rust uses serde camelCase to match fields.

```ts
export type SourceId = 'local' | 'kw' | 'kg' | 'tx' | 'wy' | 'mg'
export type Quality = '128k' | '320k' | 'flac' | 'flac24bit'
export interface Track {
  id: string; source: SourceId; sourceId: string; name: string;
  singer: string; album: string; duration: number;
  localPath?: string; artwork?: string; lyric?: string;
  sourceData?: Record<string, unknown>
}
export interface Playlist { id: string; name: string; tracks: Track[] }
export interface Settings { volume: number; theme: 'light' | 'dark'; sourceId: string | null }
export interface LibrarySnapshot { version: 1; playlists: Playlist[]; settings: Settings }
export interface SearchPage { tracks: Track[]; total: number; page: number; limit: number }
export interface AppError { code: string; message: string }
```

- [ ] Create the Vue/TypeScript/Vite project with Tauri 2 CLI/API, dialog plugin, Vitest, Vue Test Utils and vue-tsc. Pin resolved dependencies with both lockfiles; scripts: `dev` (Vite), `build` (vue-tsc then vite build), `test` (vitest run), `tauri` (tauri). Use Node 22+.
- [ ] Configure native window label `main`, identifier `app.ailx.music`, 1100×760 initial size and 800×560 minimum size. Vite uses strict port 1420; Tauri points to it and bundles `../dist`. Do not enable global Tauri injection. Grant dialog open/save to main only.
- [ ] Implement serializable `AppError`, a `health` command returning app version, and the typed adapter:

```ts
import { invoke } from '@tauri-apps/api/core'
export const health = () => invoke<string>('health')
```

- [ ] Copy upstream license and retain supplemental terms in NOTICE, explicitly identify reused code. Explain the new data directory in README.
- [ ] Run `npm run build`, `cargo check --manifest-path src-tauri/Cargo.toml`, then `npm run tauri dev`; verify a native window loads and displays the real health response. Capture failed dependency downloads as blockers, not successful checks.
- [ ] Commit explicit task files with `chore: establish Tauri Vue application`.

## Task 2: SQLite library, settings and validated import/export

**Files:** Create `src-tauri/src/db.rs`, `src/features/library/{store.ts,importExport.ts}`, `tests/library/importExport.test.ts`; modify `models.rs`, `commands.rs`, `lib.rs`, `desktop.ts`.

**Interfaces:** `loadLibrary(): Promise<LibrarySnapshot>`; `saveLibrary(snapshot: LibrarySnapshot): Promise<void>`; `parseLibraryJson(text: string): LibrarySnapshot`; `serializeLibrary(snapshot: LibrarySnapshot): string`. Commands `load_library`, `save_library` restricted to window `main`.

- [ ] Add a failing import test:

```ts
import { expect, it } from 'vitest'
import { parseLibraryJson } from '../../src/features/library/importExport'
it('rejects unsupported backup versions', () => {
  expect(() => parseLibraryJson('{"version":99}')).toThrow()
})
it('rejects incomplete tracks', () => {
  expect(() => parseLibraryJson(JSON.stringify({ version: 1,
    playlists: [{ id: 'a', name: 'A', tracks: [{}] }],
    settings: { volume: .5, theme: 'light', sourceId: null } }))).toThrow()
})
```

- [ ] Run `npm test -- tests/library/importExport.test.ts`, confirm failure. Implement complete structural validation: version, finite volume 0–1, theme, unique playlist IDs, bounded names, track required fields and finite nonnegative duration. Validate Rust-deserialized data again before persistence.
- [ ] Open `library.sqlite3` beneath Tauri app_data_dir, enable WAL, create a schema-versioned snapshot table. Write validated snapshots in a transaction; migrations are explicit and never target the old LX database. A default snapshot contains an empty favorites playlist and volume .7.
- [ ] Add Rust tempfile-backed tests verifying save/reopen equality, invalid data leaves old snapshot intact, and schema initializes only once. Use a mutex for a single connection and move blocking DB work off the async event loop.
- [ ] Implement a reactive library store: create/rename/delete playlist, add/remove tracks with stable `(source,sourceId)` duplicate handling, serialized save operations, visible persistence errors. Restore the last persisted state if an operation fails. Debounce volume writes while serializing them with library writes.
- [ ] Implement import/export via user-selected files and Rust commands limited to JSON; validate before replacement and require UI confirmation for replacement. Imported local paths are not automatically granted media access.
- [ ] Run library tests and `cargo test --manifest-path src-tauri/Cargo.toml`. Commit with `feat: persist library and settings`.

## Task 3: Authorized local media and actual playback

**Files:** Create `src-tauri/src/media.rs`, `src/features/player/{engine.ts,queue.ts,store.ts,PlayerBar.vue}`, `tests/player/queue.test.ts`; modify commands, capabilities, desktop adapter and App.

**Interfaces:** `importLocalTracks(): Promise<Track[]>`; `resolveLocalUrl(track: Track): Promise<string>`; `createPlayer(audio: HTMLAudioElement)` exposing `play(track)`, `pause()`, `seek(seconds)`, `setVolume(volume)`, `dispose()`; `nextIndex(index:number,length:number,mode:'sequence'|'repeat-one'|'repeat-all'):number|null`.

- [ ] Write and run failing queue tests:

```ts
import { expect, it } from 'vitest'
import { nextIndex } from '../../src/features/player/queue'
it('stops at sequential queue end', () => expect(nextIndex(1, 2, 'sequence')).toBeNull())
it('wraps repeat-all', () => expect(nextIndex(1, 2, 'repeat-all')).toBe(0))
it('handles empty queues', () => expect(nextIndex(0, 0, 'repeat-all')).toBeNull())
```

- [ ] Implement multi-file audio selection through a native dialog. Canonicalize selected regular files, reject directories and nonaudio extensions, register only selected media paths for native access; persist grants only for explicitly imported tracks. Use file stem as initial title when metadata is unavailable.
- [ ] Enable Tauri asset protocol with runtime scopes extended only for approved files; use `convertFileSrc` for media URLs. Do not read whole audio files into base64 or grant the home directory. Re-select moved/unapproved tracks instead of silently widening scope. Add Rust tests for grant rejection and canonical path handling.
- [ ] Implement HTMLAudioElement event-driven state: metadata duration, timeupdate progress, playing/pause/ended/error, seek clamping and volume 0–1. Handle the promise from play(); show playback errors. Guard async track resolution with a generation counter so old resolutions cannot override a new selection.
- [ ] Connect queue, previous/next, seek, volume and playback modes. Release listeners on disposal; revoke any created object URLs. Disable controls when no track exists.
- [ ] Run tests and build. In native window, import a user-selected MP3, play/pause, seek, skip and restart the app; verify library restores and authorized file remains playable. Record WebKit formats actually verified.
- [ ] Commit with `feat: play local media with persistent library`.

## Task 4: Familiar navigation, library UI and necessary visual improvements

**Files:** Create `src/router.ts`, `src/components/{AppSidebar.vue,TrackTable.vue,StatePanel.vue}`, `src/features/library/LibraryView.vue`, `src/styles/{tokens.css,app.css}`, `tests/library/LibraryView.test.ts`; modify App and PlayerBar.

**Interfaces:** TrackTable props `{ tracks: Track[], activeId?: string }`, emits `play(track)`, `add(track)`, `remove(track)`. Routes `/search`, `/songList/list`, `/songList/detail`, `/leaderboard`, `/list`, `/download`, `/setting`.

- [ ] Preserve original sidebar/content/bottom-player organization. Create the routes; unimplemented online song lists, rankings and download views explicitly state migration status. Do not generate fake rankings or search results.
- [ ] Build playlist selection, create/rename/delete, native local import, track removal and backup import/export. Destructive actions have a clear confirm/cancel flow; errors preserve the last usable UI state.
- [ ] Add component tests using Vue Test Utils: deleting a playlist requires confirmation; cancel retains it; empty lists display an import action; play emits the selected Track. Run failing tests before event wiring.
- [ ] Introduce CSS variables: 4/8/12/16/24px spacing, 13/14/18/24px text, 224px sidebar, 88px player. Use restrained blue accent, distinct text hierarchy, light/dark surfaces, readable focus outlines. Keep row actions available to keyboard users and long titles truncated with accessible full labels.
- [ ] Run tests/build and inspect native window at 1100×760 and 800×560, light/dark, long Chinese names and empty/error states. Verify no content is hidden behind the fixed player.
- [ ] Commit with `feat: migrate library interface and refine layout`.

## Task 5: Platform search with cancellation and honest support matrix

**Files:** Create `src-tauri/src/network.rs`, `src/features/search/{providers.ts,store.ts,SearchView.vue}`, `tests/search/{providers,store}.test.ts`, `docs/MIGRATION.md`; modify commands, desktop adapter and models.

**Interfaces:** `searchMusic(source: Exclude<SourceId,'local'>, query: string, page: number): Promise<SearchPage>`; `SearchProvider.search(query:string,page:number,signal:AbortSignal):Promise<SearchPage>`. Platform-specific IDs and raw source fields are retained in Track.sourceData for LX musicInfo compatibility.

- [ ] Audit each original adapter in `../lx-music-desktop/src/renderer/utils/musicSdk/{kw,kg,tx,wy,mg}` plus request/crypto helpers. Port pure response normalization with attribution; route privileged requests to Rust. Start with kw, then kg, tx, wy, mg; expose only working adapters in selectable sources.
- [ ] Write provider normalization tests with committed, anonymized fixtures captured from actual responses or documented upstream shapes. Test empty results, malformed response, missing duration, singer arrays and sourceId mapping. Keep fixtures separate from runtime data.
- [ ] Implement reqwest Client with 15s timeout, response-size limit 8 MiB, explicit HTTP status handling, and cancellation handles keyed by request ID. Search accepts source/query/page rather than arbitrary URL. Bound query length 200 and pages 1–1000; build provider URLs server-side.
- [ ] Implement per-source parsing and classify endpoint/API changes as provider-specific errors, retaining other working sources. Do not claim any fixture test proves a live endpoint works.
- [ ] In search store cancel previous query; use generation counter as a second guard. Test query B resolves first and remains displayed when query A later resolves. Render loading, empty, retryable error, pagination and add-to-playlist controls.
- [ ] Run tests/build/cargo tests; issue a real search for each exposed source from Tauri and document date/result. Add matching search tracks to the queue, with an explicit source-configuration prompt before online playback.
- [ ] Commit with `feat: migrate platform search through native requests`.

## Task 6: Isolated custom-source protocol and compatibility

**Files:** Create `src/features/sources/{protocol.ts,runtime.ts,source.worker.ts,SettingsView.vue}`, `tests/sources/{runtime,protocol}.test.ts`, `tests/sources/fixtures/contract-source.js`, `docs/SOURCE-COMPATIBILITY.md`; modify network, commands, models and desktop adapter.

**Interfaces:** `SourceRuntime.load(script:string):Promise<SourceManifest>`; `resolve(track:Track,quality:Quality):Promise<string>`; `dispose():void`. `SourceManifest = {id:string,name:string,sources:Partial<Record<SourceId,{actions:string[],qualitys:Quality[]}>>}`. Messages are discriminated unions with requestId, generation, action and payload; responses include result or AppError.

- [ ] Inventory the original preload's entire `lx` API, including EVENT_NAMES, on/send, request callback/cancellation, utils crypto/buffer/zlib, environment and script metadata. Document each item as implemented/tested or unsupported. Do not guess callback signatures; use original preload as the contract.
- [ ] Write failing protocol tests: initialization success, missing request handler, invalid URL scheme, timeout, stale response, malformed manifest, throwing handler and reload cancellation. A fixture source returns a controlled HTTPS URL; label this as contract testing, not external source verification.
- [ ] Create the source runtime in a dedicated Worker. Imported source text is stored as data; execution Worker has CSP denying direct connect, navigation, nested workers and script imports. It contains no Tauri imports and cannot call invoke. Terminate Worker on initialization timeout (5s), request timeout (20s), reload or disposal. Validate message sizes and action names on the main side.
- [ ] Implement compatible lx event initialization and request responses, with `musicUrl` required. Preserve source-specific `musicInfo` using provider mappings; intersect advertised qualities/actions with actually implemented support. Reject unsupported action/utility explicitly with useful diagnostics.
- [ ] Expose network only through main-thread RPC to Rust, with http/https validation, bounded response/request sizes, redirect revalidation, timeout and abort. Source requests may use public hosts; block loopback/private/link-local/metadata IPs including IPv6 and DNS-resolved/redirect destinations, or require explicit host approval. Pin validated resolution to the connection to avoid DNS rebinding. No raw arbitrary privileged command relay.
- [ ] Implement compatible crypto, compression and buffer helpers only where contract tests establish parity, using browser APIs/pure JS or restricted Rust functions. Do not pass browser CryptoKey objects across RPC. Document unsupported algorithms rather than silently returning incorrect output.
- [ ] Settings supports native .js selection, metadata review, activation/removal, persisted script text and errors. Run script only after explicit activation. A disabled source does not execute on startup.
- [ ] Run source tests and Rust network-policy tests. Verify from imported script that Tauri/FS/Shell are unavailable; verify an infinite loop is terminated; verify reloading frees callbacks. Use a user-provided real source when available and record exact exercised capabilities; otherwise mark external compatibility unverified.
- [ ] Commit with `feat: isolate and adapt custom audio sources`.

## Task 7: Online playback integration and synchronized lyrics

**Files:** Create `src/features/lyrics/{parse.ts,LyricsPanel.vue}`, `tests/lyrics/parse.test.ts`; modify player engine/store, sources runtime, SettingsView and SearchView.

**Interfaces:** `parseLrc(text:string):Array<{time:number,text:string}>`; `lyricAt(lines:Array<{time:number,text:string}>,seconds:number):number`; online player resolves `SourceRuntime.resolve(track,quality)` and then uses the existing audio engine.

- [ ] Write and run failing LRC tests:

```ts
import { expect, it } from 'vitest'
import { parseLrc, lyricAt } from '../../src/features/lyrics/parse'
it('expands repeated tags', () => {
  expect(parseLrc('[00:01.20][00:02.30]Hello').map(x => x.time)).toEqual([1.2, 2.3])
})
it('has no active line before start', () => {
  expect(lyricAt([{ time: 2, text: 'Hello' }], 1)).toBe(-1)
})
```

- [ ] Implement LRC minute/second/fraction parsing, multiple tags, signed offset milliseconds, sorting and malformed-line handling. Escape display through Vue text interpolation. Load user-selected local LRC or source-returned lyric; missing lyrics show an empty state.
- [ ] Resolve online tracks using an active compatible source; never synthesize audio URLs. Show resolve progress and failures, prevent stale responses changing the current track, clear resolved URLs on source change, and allow retry of expired links. Unsupported quality selection is disabled.
- [ ] Connect lyrics to the real audio clock, with active-line scroll respecting reduced motion and user scrolling. Preserve current lyrics if a canceled older fetch completes.
- [ ] Verify missing source routes to Settings, source failure leaves queue usable, valid public HTTPS audio actually plays, and timed lyrics track seek/pause/next. Record format/CORS/WebKit issues separately from source-resolution success.
- [ ] Run relevant tests, frontend build and cargo tests. Commit with `feat: integrate source playback and synchronized lyrics`.

## Task 8: Native acceptance, documentation and delivery boundary

**Files:** Create `docs/VALIDATION.md`; update README, MIGRATION and SOURCE-COMPATIBILITY.

- [ ] Run `npm test`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`, `cargo check --manifest-path src-tauri/Cargo.toml`. Record command, date, exit code and limitations; fix failures before claiming success.
- [ ] Run `npm run tauri dev`; execute native acceptance: first start, local MP3 import, real audio output, seek/volume/next/end, playlist CRUD, restart restore, export/import, invalid backup, search/pagination, source absent/error, source activation/reload and lyrics. Observe every result; screenshots alone do not prove sound output.
- [ ] Verify script Worker cannot access privileged commands, local file access is limited to approved files, and source-network policy rejects private destinations. Confirm source errors never erase saved lists.
- [ ] Run `npm run tauri build` on current macOS. If signing credentials are absent, describe unsigned local artifact accurately; do not claim signed/notarized release. Other platforms remain unverified.
- [ ] Document quick start (`npm ci`, `npm run tauri dev`), supported formats/platform sources, data path, backup format, source compatibility and remaining migrations. Add feature matrix with implemented, verified and pending columns.
- [ ] Commit with `docs: record core migration validation and limitations`. Report actual artifact paths and remaining work; first-stage delivery is not full LX parity.

## Self-review and phase coverage

- Architecture/permission boundaries: Tasks 1, 2, 3, 5, 6.
- Local playback, queue and recovery: Tasks 3 and 7.
- Playlist CRUD, restart persistence, backup, settings: Tasks 2 and 4.
- Search/pagination/source matching: Task 5.
- Custom source initialization, request compatibility, isolation: Task 6.
- Lyrics and online playback: Task 7.
- Familiar navigation and visual optimization: Task 4.
- Real native verification, license attribution and limitations: Tasks 1 and 8.
- Deferred features from the approved design are explicitly excluded above; record them in MIGRATION rather than fake their implementation.
