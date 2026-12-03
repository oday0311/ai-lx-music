# Online HTTP Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make custom-source HTTP requests support binary bodies, bounded multipart form data, and per-request timeouts without weakening the existing network policy.

**Architecture:** Keep request normalization in the isolated source Worker/runtime boundary, encode binary and multipart payloads into a single explicit `bodyBase64` transport field, and decode/send bytes in Rust. Carry a bounded timeout through the same command path while preserving cancellation, DNS pinning, redirect revalidation, host approval, and size limits.

**Tech Stack:** Vue 3 / TypeScript / Vitest, Tauri 2, Rust 2021, Tokio, reqwest 0.12, serde, base64.

## Global Constraints

- Do not implement RSA in this plan; it remains a separate follow-up.
- Keep HTTP/HTTPS-only validation, fixed DNS resolution, redirect revalidation, private-address rejection, request/response size limits, concurrency limits, and explicit cancellation.
- Do not write multipart files to disk or grant source scripts new filesystem access.
- Preserve existing text, JSON, URL-encoded form, and response `rawBase64` behavior.
- No production code before its failing test has been run.
- Do not modify or stage the user's existing unrelated working-tree changes.

## File Map

- `src/features/sources/runtime.ts`: normalize Worker request options, encode binary/multipart bodies, clamp and validate timeout, invoke Rust.
- `src/features/sources/source.worker.ts`: preserve request option shapes and expose the source-compatible request path.
- `tests/sources/worker-http.test.ts`: Worker request-body and response transport behavior.
- `tests/sources/runtime.test.ts`: runtime-to-host request payloads, validation errors, cancellation and single callback behavior.
- `src-tauri/src/network.rs`: typed request body, base64 decoding, byte sending, timeout-aware policy, redirect/body handling.
- `src-tauri/src/commands.rs`: pass per-request timeout through the command while retaining cancellation cleanup.
- `src-tauri/Cargo.toml`: only change dependencies if the existing stack cannot provide required encoding; prefer existing `base64` and `reqwest`.
- `docs/SOURCE-COMPATIBILITY.md`: update capability matrix and limitations.
- `docs/MIGRATION.md`: record the new implementation boundary and remaining RSA/real-source gaps.
- `docs/reports/2026-11-30-online-http-compatibility-validation.md`: record commands, test results, and real-source smoke observations.

### Task 1: Add failing Worker tests for binary and multipart request normalization

**Files:**
- Modify: `tests/sources/worker-http.test.ts`
- Modify: `src/features/sources/runtime.ts` only after the red test is observed

**Interfaces:**
- Input options may contain `body`, `bodyBase64`, `form`, `formData`, `headers`, `method`, and `timeout`.
- The host payload must contain at most one of `body` and `bodyBase64`.

- [x] **Step 1: Write failing tests** for a `Uint8Array` body becoming `bodyBase64`, multipart fields becoming a body with a generated boundary, conflicting body fields being rejected, and timeout bounds being rejected.
- [x] **Step 2: Run `npm test -- tests/sources/worker-http.test.ts`** and verify the new assertions fail because the current runtime rejects `formData` and has no binary body field.
- [x] **Step 3: Implement the smallest shared encoding helpers in `runtime.ts`**: byte conversion for `ArrayBuffer`/typed arrays/Buffer-like values, base64 conversion, multipart encoding with bounded field/file counts and generated boundary, and timeout validation.
- [x] **Step 4: Run the focused Worker/runtime tests** and verify the new payload assertions pass while existing response raw-byte tests remain green.

### Task 2: Add failing Rust tests for byte request bodies and timeout validation

**Files:**
- Modify: `src-tauri/src/network.rs`
- Modify: `src-tauri/src/commands.rs` only after the network tests are red

**Interfaces:**
- `HttpRequest.body: Option<String>` remains compatible for text bodies.
- Add `HttpRequest.body_base64: Option<String>` and `HttpRequest.timeout_ms: Option<u64>` with camelCase serde names.
- Internal request construction produces `Vec<u8>` plus a timeout `Duration`.

- [x] **Step 1: Write failing Rust tests** for decoding `[0, 255, 128]`, rejecting invalid base64, rejecting bodies over 2 MiB, accepting timeout 1000ms and 20000ms, and rejecting timeout values outside that range.
- [x] **Step 2: Run `cargo test --manifest-path src-tauri/Cargo.toml network::tests`** and confirm the failures identify the missing fields/validation.
- [x] **Step 3: Implement byte-body decoding and validation** with the existing `base64` crate; reject both body fields together, preserve text bodies as UTF-8 bytes, and keep the 2 MiB limit.
- [x] **Step 4: Run the focused Rust tests** and verify all new validation cases pass.

### Task 3: Send bytes through reqwest and preserve redirect semantics

**Files:**
- Modify: `src-tauri/src/network.rs`

**Interfaces:**
- `open_response` and its policy helper use the validated byte body and bounded timeout.
- Redirects to GET clear both text and binary bodies.

- [x] **Step 1: Add a failing unit-level assertion** that a redirect method change clears binary body state and that protected headers are still filtered.
- [x] **Step 2: Run the focused Rust test** and verify it fails against the current string-only implementation.
- [x] **Step 3: Build the reqwest request with `Vec<u8>`**, apply timeout to connect/read/overall control without resetting the deadline across redirects, preserve existing DNS pinning and redirect checks, and return stable `TIMEOUT` errors.
- [x] **Step 4: Run all network tests** including private-address, response-byte, redirect, cancellation-adjacent, and size-limit cases.

### Task 4: Thread timeout through the Tauri command and runtime

**Files:**
- Modify: `src/features/sources/runtime.ts`
- Modify: `src-tauri/src/commands.rs`
- Modify: `tests/sources/runtime.test.ts`

**Interfaces:**
- Runtime sends `timeoutMs` in the request DTO; default remains 20000.
- Command cancellation remains higher priority than timeout and always removes the request slot.

- [x] **Step 1: Add failing runtime tests** asserting `timeoutMs` reaches the host request, invalid values fail before invocation, and a timeout/cancel path produces one callback.
- [x] **Step 2: Run `npm test -- tests/sources/runtime.test.ts`** and confirm the new expectations fail.
- [x] **Step 3: Pass the validated timeout from runtime to Rust**, use it as the command's overall deadline, and preserve the existing reserved request-ID cleanup behavior.
- [x] **Step 4: Run focused frontend and Rust command tests** and verify cancellation and timeout do not double-deliver responses.

### Task 5: Update compatibility documentation and validation report

**Files:**
- Modify: `docs/SOURCE-COMPATIBILITY.md`
- Modify: `docs/MIGRATION.md`
- Create: `docs/reports/2026-11-30-online-http-compatibility-validation.md`

- [x] **Step 1: Document implemented binary request body, bounded multipart, and per-request timeout behavior** with exact limits and unsupported object types.
- [x] **Step 2: Document remaining RSA, real external-source full-track playback, actual audio-output, and cross-platform gaps** without claiming contract tests prove real compatibility.
- [x] **Step 3: Run `npm test`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`, and `cargo check --manifest-path src-tauri/Cargo.toml`; record command/date/results.**
- [x] **Step 4: Run `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --nocapture` where network access is available**, and record which live checks ran, the exact source/script capability exercised, and whether any source returned a playable HTTPS URL.
- [x] **Step 5: Run `git diff --check` and inspect only the files listed in this plan.**

## Final Verification

- [x] All focused red-green tests pass.
- [ ] Full frontend and Rust test/build/check commands pass; Rust media proxy tests are blocked by the sandbox's listen restriction.
- [x] Existing unrelated changes remain unstaged and unmodified.
- [x] Documentation clearly separates implemented transport support from unimplemented RSA and unverified real-source playback.
