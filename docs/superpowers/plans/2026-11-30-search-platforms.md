# Multi-platform Search Implementation Plan

> **For agentic workers:** Execute inline task-by-task with tests before implementation.

**Goal:** Enable QQ, NetEase Cloud Music, and Migu search in the existing Tauri search flow.

**Architecture:** Keep platform request construction and network policy in Rust, and keep response normalization in the Vue/TypeScript layer. Reuse the existing cancellation, pagination, request-ID, timeout, concurrency, response-size, and private-network protections.

**Tech Stack:** Rust, reqwest, Tauri commands, Vue 3, TypeScript, Vitest, Cargo test.

## Global Constraints

- Preserve existing cancellation and stale-result protection.
- Preserve 20-second timeout, concurrency limits, response-size limits, and private/DNS network restrictions.
- Reject malformed provider responses with provider errors.
- Keep the implementation limited to minimal search response parsing.

### Task 1: Add failing frontend normalization tests

**Files:**
- Modify: `tests/search/providers.test.ts`

- [x] Add one test each for representative QQ, NetEase, and Migu response shapes asserting source ID, title, singer, album, duration, and total.
- [x] Add malformed-response tests for each platform.
- [x] Run `npm test -- tests/search/providers.test.ts` and confirm the new tests fail because the platforms are unsupported.

### Task 2: Implement frontend providers and normalization

**Files:**
- Modify: `src/features/search/providers.ts`

- [x] Add `tx`, `wy`, and `mg` to the provider list.
- [x] Add platform-specific guards and field mappings with duplicate/empty-ID filtering.
- [x] Preserve the existing `SearchPage` shape, `limit: 30`, raw source data, and HTML decoding.
- [x] Run the provider tests and confirm they pass.

### Task 3: Add failing Rust routing tests

**Files:**
- Modify: `src-tauri/src/network.rs`

- [x] Add unit-testable URL/parameter construction coverage for `tx`, `wy`, and `mg`, plus unknown-provider rejection.
- [x] Run `cargo test --manifest-path src-tauri/Cargo.toml network::tests` and confirm the new routing tests fail before implementation.

### Task 4: Implement Rust requests and safe host allowlist

**Files:**
- Modify: `src-tauri/src/network.rs`

- [x] Add fixed endpoints, query/body parameters, and required headers/signature values based on the existing upstream adapters.
- [x] Extend only the built-in search host allowlist with the exact provider hosts.
- [x] Keep response status validation and JSON parsing unchanged.
- [x] Run the targeted Rust tests and confirm they pass.

### Task 5: Verify integration and build

**Files:**
- No source changes unless verification exposes a defect.

- [x] Run `npm test`.
- [ ] Run `cargo test --manifest-path src-tauri/Cargo.toml`.
- [x] Run `npm run build`.
- [ ] Run `npm run format:check` and format only changed files if needed.
- [x] Inspect `git diff` and report any pre-existing unrelated modifications separately.
