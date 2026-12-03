# Desktop Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the approved system tray, optional global shortcuts and independent desktop lyrics window for the existing Tauri player.

**Architecture:** Rust owns system resources, preferences and a versioned lyrics snapshot. The main renderer remains the only audio/source/library owner. A separate lyrics HTML entry receives bounded display state and can request only a small playback action enum.

**Tech Stack:** Tauri 2, tauri-plugin-global-shortcut =2.4.1 (official crates.io rust_version 1.90; installed Rust 1.92.0), Vue 3, TypeScript, Vitest, Rust unit tests.

## Global Constraints

- User approved docs/superpowers/specs/2026-12-03-desktop-integration-design.md and this batch's superpower development/test/verification workflow. Continue without additional routine approval questions.
- Work in <worktree>/ai-lx-music on codex/desktop-integration. Writes/tests/git require exec_command sandbox_permissions=require_escalated because this managed worktree is outside the original writable roots.
- Native Rust commands must use PATH=$HOME/.cargo/bin:$PATH. node_modules and src-tauri/target are ignored links to the source checkout's existing caches. Do not replace these links or start another worktree.
- Default closeToTray=false, globalShortcuts=false, lyricsVisible=false. Default closing the main window exits. Only successful tray creation plus closeToTray=true permits hiding instead.
- Main is the only player/source/library owner. The lyrics window label is desktop-lyrics, entry lyrics.html. Never initialize another player or custom source in it.
- No extra HTTP, local-file, download, source-host or library-write capability for the lyrics window. Existing sandbox/network policy is unchanged. No macOS private transparency feature.
- Shortcuts are CommandOrControl+Alt+Space, CommandOrControl+Alt+Left, CommandOrControl+Alt+Right; trigger on Pressed only. New registrations roll back if any key fails; preserve unrelated registrations.
- Rust backend persists desktop-settings.json separately from library snapshot/backup, atomically; malformed/unreadable preferences fall back with a reported error. Do not silently overwrite corrupt preferences merely by loading them.
- Keep P0 native playback/cancellation acceptance gaps explicit. Tests/builds do not prove GUI or sound acceptance.
- Use meaningful failing tests before behavior implementation, focused checks during iteration, full related suite before commits. Do not execute third-party sources or expand host grants without the existing concrete authorization.

## Shared IPC Contract

Commands use snake_case names and Tauri camelCase argument keys. All return Result<T, AppError>.

```ts
export type DesktopAction = 'toggle' | 'previous' | 'next'
export type LyricStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'
export interface DesktopSettings {
  closeToTray: boolean
  globalShortcuts: boolean
  lyricsVisible: boolean
  lyricsPosition: { x: number; y: number } | null
}
export type DesktopSettingsPatch = Partial<Pick<DesktopSettings,
  'closeToTray' | 'globalShortcuts' | 'lyricsVisible'>>
export interface DesktopStatus {
  settings: DesktopSettings
  trayAvailable: boolean
  shortcutsActive: boolean
  error: string | null
}
export interface DesktopPlayerState {
  trackId: string
  title: string
  singer: string
  playing: boolean
  loading: boolean
  canPrevious: boolean
  canNext: boolean
  currentLine: string
  nextLine: string
  lyricStatus: LyricStatus
}
export interface DesktopLyricsSnapshot { revision: number; state: DesktopPlayerState }
```

- desktop_get_status() -> DesktopStatus: main only.
- desktop_update_settings({patch: DesktopSettingsPatch}) -> DesktopStatus: main only. Do not accept position changes from this patch.
- desktop_publish_player({state: DesktopPlayerState}) -> void: main only. Limit trackId to 1024 Unicode scalar values, and title/singer/currentLine/nextLine to 4096 each; reject oversized or invalid data. Native snapshot revision increments for each accepted update.
- desktop_get_lyrics() -> DesktopLyricsSnapshot: main or desktop-lyrics only.
- desktop_player_action({action: DesktopAction}) -> void: main or desktop-lyrics only. Check current snapshot has a track; toggle requires !loading, previous/next require corresponding flags. Send accepted action to main with event desktop-player-action.
- desktop_hide_lyrics() -> void: main or desktop-lyrics only. Hide window, persist lyricsVisible=false, notify main.
- Native event desktop-status targets main and carries DesktopStatus. Native event desktop-lyrics-state targets desktop-lyrics and carries DesktopLyricsSnapshot. Do not broadcast sensitive/full track DTOs.
- All global/tray actions use the same native action gate; actual togglePlay()/skip() are called by the main renderer. Unknown action strings must fail deserialization.

## Task 1: Native desktop resources, policies and IPC

**Files:**
- Create src-tauri/src/desktop/mod.rs (commands, managed state, lifecycle orchestration).
- Create src-tauri/src/desktop/contracts.rs (DTOs, authorization, bounded state validation, action gate and versioned snapshot).
- Create src-tauri/src/desktop/settings.rs (defaults, atomic persistence, patching and position clamping).
- Create src-tauri/src/desktop/shortcuts.rs (official plugin adapter and testable transaction/rollback logic).
- Create src-tauri/src/desktop/tray.rs (menu creation/update and action dispatch).
- Create src-tauri/src/desktop/lyrics.rs (window creation/show/hide and position lifecycle).
- Modify src-tauri/src/lib.rs, src-tauri/Cargo.toml, src-tauri/Cargo.lock.
- Create src-tauri/capabilities/desktop-lyrics.json.
- Tests live in these Rust modules; do not add production test-only cleanup APIs.

**Interfaces:** Consume the shared IPC contract; produce all native commands and tauri::generate_handler entries, plus setup/lifecycle hooks. Frontend implementation is Task 2. Any native compile-time include of lyrics.html must wait for that task; use WebviewUrl::App("lyrics.html".into()) without an include_bytes dependency.

- [ ] **Step 1: Write failing behavior tests.** Test the exact authorization matrix, invalid action/state, action gating, atomic revision ordering, preference defaults/corruption/save errors, out-of-bounds monitor placement and shortcut rollback with an OS adapter double. Example boundary assertions:

```rust
assert!(!command_allowed("desktop-lyrics", "desktop_publish_player"));
assert!(!command_allowed("source-sandbox", "desktop_player_action"));
assert!(command_allowed("desktop-lyrics", "desktop_get_lyrics"));
let state = DesktopPlayerState::default();
assert!(!state.allows(DesktopAction::Toggle));
let mut state = state;
state.track_id = "kw:7".into();
assert!(state.allows(DesktopAction::Toggle));
state.loading = true;
assert!(!state.allows(DesktopAction::Toggle));
```

A shortcut adapter double must reject the second requested shortcut and record ownership. Assert that the first new registration was undone and a pre-existing unrelated registration remains. Persistence tests must use real temporary files, preserve an old valid file on failed update, and expose corruption without modifying the original.

- [ ] **Step 2: Run the new focused Rust tests and record RED.** For newly missing types/functions, compilation failure is the expected initial RED; after compilation, add/observe a behavior failure before implementing rollback/persistence branch fixes. Run `PATH=$HOME/.cargo/bin:$PATH cargo test --manifest-path src-tauri/Cargo.toml desktop`.

- [ ] **Step 3: Implement the contracts and native resources.** Use serde rename_all="camelCase" on DTOs, Default settings false/null, and an explicit command_allowed(label, command) matrix. Keep source windows denied for all new commands. Use default_window_icon for the tray; menu includes current title, show main, toggle, previous, next, lyrics show/hide, quit. Disabled controls follow DesktopPlayerState::allows. Menu/status refresh uses the last snapshot and current preference state. Tray failure is nonfatal, appears in status, and prevents closeToTray activation.

Registration implementation must add exact shortcuts one at a time, track successful new additions and unregister those additions on failure. On settings save or resource transition failure, restore the previous effective preference/resources; surface errors. Startup can retain the user's desired globalShortcuts=true preference with shortcutsActive=false and a clear error if registration fails. Do not claim active merely from preference.

Create lyrics windows on a safe async path; avoid a synchronous command creating a WebView on the event thread. Window is opaque, always-on-top, undecorated, resizable, 700x140 logical initial size, 360x110 minimum. Show without taking focus. Restore/clamp physical position to an available monitor work area, default near bottom center. Persist actual movement and visibility. A lyrics close request hides only that window and updates status. Main close request exits unless eligible for hiding. Programmatic quit always exits. macOS Reopen and tray Show restore/unminimize/show/focus main, creating it from saved app configuration if needed. Never hold a managed-state mutex across callbacks that reacquire it.

Configure the official plugin and tray feature in Cargo, pin the shortcut plugin to =2.4.1. The lyrics capability grants only core:event:allow-listen, core:event:allow-unlisten and core:window:allow-start-dragging; custom commands themselves must enforce label policy. No core:default, emit permissions, dialogs or network privileges for that window.

- [ ] **Step 4: Verify GREEN and self-review.** Run focused tests until passing, cargo fmt --check and full local cargo test once; update only changed Rust files with cargo fmt. Tests must not require a GUI session. Build Rust to verify actual Tauri APIs; frontend HTML existence is checked in Task 2/3. Record the command/output, unresolved GUI constraints and any warnings.
- [ ] **Step 5: Commit only Task 1 files.** `git add src-tauri && git commit -m "feat: add native desktop controls and lyrics window"`. Report file is provided in the dispatch.

## Task 2: Main renderer bridge, settings and lyrics page

**Files:**
- Create src/features/desktop/types.ts (shared IPC types, no runtime side effects).
- Create src/features/desktop/projection.ts (pure bounded lyric/player-state projection).
- Create src/features/desktop/store.ts (main-only listeners/settings/state publisher).
- Create src/features/desktop/DesktopSettingsPanel.vue (settings controls and truthful errors/availability).
- Create src/features/desktop/DesktopLyrics.vue and lyrics-store.ts (separate-window state/actions, revision handling).
- Create src/lyrics-main.ts, src/styles/desktop-lyrics.css, lyrics.html.
- Modify src/App.vue, src/features/sources/SettingsView.vue, vite.config.ts.
- Add tests/desktop/projection.test.ts, bridge.test.ts, lyrics.test.ts, settings.test.ts.

**Interfaces:** Consume Task 1's exact commands, events and DTO shapes in Shared IPC Contract. Import only type definitions into the lyrics runtime; do not import main store/player/source/library into lyrics-main.ts or DesktopLyrics.vue. Existing parseLrc()/lyricAt() from src/features/lyrics/parse.ts are pure and can be shared.

- [ ] **Step 1: Write failing meaningful frontend tests.** Project literal player fixtures into current/next lyrics, empty/error/loading status, queue bounds and bounded lengths. For `[00:01]First\n[00:03]Second`, at time=2 expect currentLine="First", nextLine="Second"; at time=0 expect currentLine="", nextLine="First". Model the native IPC/event edge only; keep the real projection/store/component. Verify a real control action reaches togglePlay/skip through the main store and guards no track/loading. Verify settings errors remain visible and successful retries update controls. Verify a later snapshot wins even when the initial snapshot request resolves afterward:

```ts
receive({ revision: 4, state: { ...baseState, currentLine: 'New' } })
initialSnapshot.resolve({ revision: 3, state: { ...baseState, currentLine: 'Old' } })
await flushPromises()
expect(wrapper.text()).toContain('New')
expect(wrapper.text()).not.toContain('Old')
```

- [ ] **Step 2: Run focused tests and record RED.** `npm test -- tests/desktop`; missing imports are expected initially. For integration branches, observe actual behavior/assertion failure against an implementation that lacks that branch before fixing.

- [ ] **Step 3: Implement main bridge and settings UI.** Register listeners before requesting status/publishing. Watch a stable serialized projection, not raw numeric timeupdate, so publication occurs only when displayed state changes. Serialize sends or otherwise preserve publication order across async calls. Main receives only the limited action values and invokes the existing togglePlay()/skip() with current player state guards. Display native errors without unhandled promises. Clean up listeners using actual lifecycle methods and prevent double registration on initialization.

DesktopSettingsPanel shows checkboxes for close-to-tray, shortcuts and desktop lyrics, initial disabled state until status is ready, and effective shortcut/tray availability. On failure re-read status so UI cannot lie about effective state; keep actionable error text. Disable close-to-tray when tray is unavailable; keep other player/source controls usable. Show the exact shortcut combinations, with macOS Command label when applicable. Browser preview is disabled with a concise desktop-only explanation, without invoking native commands.

Add bridge initialization to App.vue after initPlayer and before native desktop events can be acted on; keep existing initLibrary/initSources/initDownloads order valid. SettingsView embeds the desktop panel as its own card group. Existing tests importing SettingsView may require only minimal boundary fixtures for the new native API; do not replace the entire desktop feature with a dummy component just to silence failures.

- [ ] **Step 4: Implement independent lyrics page.** Add a Vite multi-page build using fileURLToPath(new URL('./index.html', import.meta.url)) and equivalent lyrics.html input. Lyrics entry mounts only DesktopLyrics. Listen to desktop-lyrics-state before fetching desktop_get_lyrics and accept only strictly newer revisions, allowing initial revision 0. Validate required fields at the JS boundary and ignore malformed events. Component shows title/singer, current and next line, truthful loading/empty/error/no-song text, playback button disabled with no song/loading, close button calling desktop_hide_lyrics, and a dedicated non-button drag region using startDragging. Render strings via Vue text interpolation. Main title/lyrics text does not leak into HTML or network requests.

Style the compact lyrics window with an opaque dark background, legible active line, subdued next line, clear hover/focus for controls, and overflow handling for long lines. The floating UI must not expose implementation terminology. No opacity/private APIs, font editor, click-through or duplicate Audio.

- [ ] **Step 5: Verify GREEN and commit.** Run focused desktop tests, then full npm test, npm run build and npm run format:check. Confirm dist/index.html and dist/lyrics.html both exist and the lyrics entry graph does not initialize sources/player. Commit only Task 2 files and any minimal test fixtures needed by existing tests, with `feat: connect desktop controls and floating lyrics UI`.

## Task 3: Integration validation, packaging and documentation

**Files:**
- Update README.md and docs/MIGRATION.md.
- Create docs/reports/2026-12-03-desktop-integration-validation.md.
- Update the task checkboxes and approved spec status only as supported by evidence.

**Interfaces:** Consume completed Task 1/2. Do not redesign IPC or add features. Primary controller performs any CUA native interaction and provides actual observations; until then report native acceptance as pending.

- [ ] **Step 1: Run final complete checks.** `npm test`, `npm run build`, `npm run format:check`, `PATH=$HOME/.cargo/bin:$PATH cargo test --manifest-path src-tauri/Cargo.toml`, `PATH=$HOME/.cargo/bin:$PATH cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`. Save compact test counts and any warning/error text. Do not run ignored external source/network tests unless these changes introduce a concrete network concern.
- [ ] **Step 2: Package.** `PATH=$HOME/.cargo/bin:$PATH npm run pack:mac`; verify app and DMG exist, record ad-hoc signing/no notarization. If a real failure occurs, report exact reproduction to controller; fixes stay within this integration scope and need tests when behavior changes.
- [ ] **Step 3: Document truthful outcome.** Report features, defaults, shortcuts, commands/window restrictions, actual test counts, build artifacts and native acceptance checklist. Mark each GUI check pending until observed by the primary controller: tray restore/control/quit; close-to-tray background playback; shortcut registration/conflict/unregister; lyrics updates/drag/close/position restore; settings restart restoration. Keep existing P0 sound/cancellation gaps separate.
- [ ] **Step 4: Commit documentation.** Commit only verified updates with `docs: record desktop integration validation`. Provide a report with command/output evidence. Root then attempts native checks, performs broad final review, merges to main under existing authorization and cleans up the managed worktree when no longer needed.
