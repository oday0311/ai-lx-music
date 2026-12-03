# Download Manager MVP Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add safe single-track downloads with progress, cancellation, persistence, and a functional download page.

**Architecture:** Rust owns streaming I/O, temporary files, atomic rename, cancellation, and download persistence. Vue owns task state projection and controls; source playback resolution supplies the already-approved HTTPS URL.

**Tech Stack:** Vue 3 / TypeScript / Vitest, Tauri 2, Rust, Tokio, reqwest, serde JSON.

## Tasks

### Task 1: Rust download state and persistence

- [x] Add `src-tauri/src/downloads.rs` with task models, JSON persistence under app data, interrupted-state recovery, and atomic save.
- [x] Add failing tests for interrupted recovery, invalid paths, and state round-trip.
- [x] Add `start_download`, `cancel_download`, `load_downloads`, and `clear_download` commands with progress events.
- [x] Stream response bytes to a random temporary file, emit progress, flush/sync, atomically rename, and clean up on cancel/error.

### Task 2: Frontend download store and controls

- [x] Add `src/features/downloads/store.ts` and desktop adapters for commands/events.
- [x] Add failing tests for enqueue, progress, cancellation and clear behavior.
- [x] Add download action to search/discovery track rows where online URLs are available through the active source resolver.

### Task 3: Download page and documentation

- [x] Replace `PendingView` at `/download` with a task list showing state, progress, errors, cancel and clear actions.
- [x] Add empty and interrupted states.
- [x] Preserve `.part` files for interrupted tasks, resume with `Range`, fall back to a full response, and cap active downloads at two.
- [x] Update migration/docs and run frontend/Rust tests, build, format and diff checks.
