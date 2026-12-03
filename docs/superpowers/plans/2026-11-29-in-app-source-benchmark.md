# In-app Source Benchmark Implementation Plan

> **For agentic workers:** Execute inline with executing-plans, as explicitly approved by the user. Use test-driven-development and verification-before-completion. No subagents or other skill launches are authorized for this change.

**Goal:** Add deterministic source testing, cancellation, ranking and report export to Settings, without AI or Python runtime dependencies.

**Architecture:** A pure TypeScript controller runs independent production SourceRuntime instances sequentially. Rust handles bounded/cancellable audio probes and report files through narrow main-window commands. The selected playback source is never saved, replaced, activated or stopped by the benchmark.

**Tech Stack:** Existing Vue 3, TypeScript/Vitest, Tauri 2, Rust/reqwest/Tokio.

## Global Constraints

- Test and scoring code does not call AI or require a model/API key.
- Use the four fixed sample tracks from the prior comparison, quality 128k, 1–3 rounds.
- Initialization failures, missing network approval, cancellation and preparation failures are unscored; unsupported samples are counted as failed cases only after a source initializes.
- Formula: 100 * verified success rate * (1 - .03 * min(success median seconds, 10)).
- SourceRuntime is independent of the singleton used for playback.
- Keep existing URL, DNS pinning, redirects, private-IP and Fake-IP approval protections.
- Only read 64 KiB of media. No full-track or acoustic correctness claims.
- Reports include metadata, hash, case results and timing; no source bodies, keys or signed media URLs.
- Reuse this separate ai-lx-music checkout; preserve all existing icon/DMG/report changes and the original LX repository.

## Task 1 — Pure scoring, report and run controller

Files: `src/features/source-benchmark/{types.ts,metrics.ts,controller.ts,samples.ts}`, `tests/source-benchmark/{metrics,controller}.test.ts`.
Interfaces: `summarize(row): {score:number|null,passed:number,total:number,medianMs:number|null}`; `createBenchmarkController(deps)` exposes `state`, `start(sourceIds,rounds)`, `cancel()`. Dependencies: `download(id,signal)`, `runtime()` returning `{load,resolve,dispose,onHostApproval}`, `probe(url,duration,signal)`, `hash(script)` and `now()`.
- [x] Write failing scoring tests for known 4/4, 2/4, zero success and unscored cancellation/permission states. Example: 4 successes at 1000ms gives 97 points; 2 successes/4 at 1000ms gives 49.
- [x] Run targeted tests, verify red, implement the types and metric functions, rerun green.
- [x] Write controller tests for real state transitions, monotonic progress, download failure isolation, source disposal, permission classification, unsupported cases, cancellation and late results. External boundaries use controlled promises.
- [x] Implement sequential execution with run generation + AbortController. Cap ids to the catalog and rounds 1–3; empty selection rejects before side effects. Each sample records outcome and elapsedMs, each row retains requested sample count. Only terminal complete rows receive scores. Preserve previous report when a new run starts.
- [x] Verify targeted tests and redact URLs/token-like data in exported error descriptions. Reuse immutable fixed Track fixtures with platform sourceData.

## Task 2 — Rust audio inspection and report storage

Files: `src-tauri/src/benchmark.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/commands.rs`; tests inline Rust.
Interfaces: `inspect_audio(status,content_type,total_bytes,bytes,duration)->ProbeResult`; commands `benchmark_probe(requestId,url,duration)`, `benchmark_download(requestId,name)`, `benchmark_load_report()`, `benchmark_save_report(report)`, `benchmark_export(format,content)`.
- [x] Add failing tests before the inspection implementation: MP3/FLAC signatures, HTML/JSON masquerading as audio, empty body, HTTP failures, short clips, unknown lengths and nonfinite duration.
- [x] Implement bounded GET Range 0–65535 via network::open_response and existing approved hosts; inspect bytes, content range and length. Read loop stops at 64 KiB regardless of server range support. Cancellation uses the existing Requests map; remove entries on all completion paths. Apply a total timeout covering headers and body.
- [x] Add storage tests: roundtrip, malformed report rejection, rejected invalid save preserves previous valid content; writes use atomic temp-write/rename. Keep the report in an independent app_data JSON file with atomic temp-write/rename.
- [x] Export JSON or Markdown through a native save dialog, with bounded content and validated formats. Native commands check main_only. Store no active source or library modifications.
- [x] Run Rust tests and compilation.

## Task 3 — Production adapter and Settings panel

Files: `src/features/source-benchmark/{adapter.ts,store.ts,BenchmarkPanel.vue}`, `src/features/sources/catalog.ts`; modify SettingsView and optional narrow SourceRuntime cancellation hooks only if needed. Tests: `tests/source-benchmark/{report,panel}.test.ts`.
- [x] Extract the existing 19-entry catalog for both download settings and tests.
- [x] Adapter uses new cancellable commands, SHA-256, performance.now and new SourceRuntime per tested source. Abort immediately disposes the sandbox; no import of playback source actions.
- [x] Add failing component/report tests for start/cancel, unscored incomplete state, expanded errors and no automatic activation. Validate restored reports before display; prior interrupted runs appear interrupted, not freshly measured.
- [x] Build selection/round controls, explicit script-execution/network notice, progress bar, current step, sortable results, permission details and JSON/Markdown export. Include score formula and media-validation limitations in the UI. Selecting or granting a pending domain is explicit and must not activate the playback source.
- [x] Persist latest completed/cancelled report with serialized writes and show export/persistence failures. Handle unavailable native runtime with a clear preview notice.

## Task 4 — Verify and package

Files: README and a focused validation note; generated DMG under existing ignored build target.
- [x] Run the full frontend suite, formatting/type checks and production build; run cargo test/check/fmt.
- [x] Use controlled source fixtures to test cancellation and audio classification. Do not infer real third-party playback from mocked tests.
- [x] Launch the real app and inspect the Settings panel. Request any required CUA third-party execution confirmation at the action boundary; record the actual native verification scope.
- [x] Generate and inspect the new DMG (app, Applications shortcut, code signature, current icon). Report exact artifact path, checks and material limitations. Keep branch and unrelated edits intact; do not merge/push or invoke further skills.

## Self-review

Scoring/state → Task 1; bounded media/network/cancel/storage → Task 2; Settings UI and isolated production runtime → Task 3; real verification and DMG → Task 4. No independent CLI, AI integration, quality estimation, auto source switching, SQLite migration or network-permission widening is included.


## Completion evidence

Implemented inline in the existing checkout. See `docs/reports/2026-11-29-in-app-source-benchmark-validation.md` for commands, native UI checks and exact scope. Native third-party execution was not performed in this delivery; no new live-source rankings are claimed. SourceRuntime protocol tests use controlled messages, and controller/probe tests exercise deterministic boundaries. The native export save dialog was implemented and compiled; it was not interactively completed. No merge, push, active-source replacement or library migration was performed.
