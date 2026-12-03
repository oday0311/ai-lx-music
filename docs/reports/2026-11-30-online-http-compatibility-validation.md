# 在线音源 HTTP 兼容层验证

日期：2026-11-30（Asia/Shanghai）

## 本轮范围

本轮补齐了自定义音源宿主请求的二进制请求体、受限 multipart/form-data 和逐请求 timeout。请求仍经过现有 HTTP/HTTPS、DNS 固定、重定向复核、私网地址拦截、并发与大小限制；multipart 不落盘。

## 自动化验证

| 命令 | 结果 |
|---|---|
| `npm test -- tests/sources/runtime.test.ts tests/sources/worker-http.test.ts` | 20 项通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml network::tests` | 4 项通过 |
| `cargo test --manifest-path src-tauri/Cargo.toml commands::tests` | 0 项匹配，编译通过 |
| `npm run build` | 通过 |
| `cargo check --manifest-path src-tauri/Cargo.toml` | 通过 |
| `git diff --check` | 通过 |

覆盖点包括：二进制 `[0,255,128]` 保真编码、multipart 字段和字节文件、body/bodyBase64 冲突、2 MiB 上限、timeout 边界、非法 timeout、响应回调单次派发以及既有取消路径。

## 当前边界

- 本轮未实现 RSA / `RSA_NO_PADDING`。
- 当前工作区没有执行真实第三方音源的整曲播放和实际声音输出验收；契约音源只用于隔离与消息边界测试。
- multipart 只接受普通字段和显式字节文件描述，不接受浏览器 File/Blob 或本地路径。
- Windows、Linux、Intel macOS 和正式签名/公证仍未验收。

## 环境限制

完整 `cargo test --manifest-path src-tauri/Cargo.toml` 的 29 个本地测试通过；2 个既有 media proxy 测试因当前沙箱禁止监听本机端口而以 `Operation not permitted` 失败。`cargo test -- --ignored --nocapture` 的 5 个真实网络/媒体 smoke 均未完成：4 个因 DNS/网络不可达失败，1 个因同样的本机端口限制失败。这些结果不能证明外部音源兼容或不兼容。
