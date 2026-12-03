# 在线音源 HTTP 兼容层设计

## 目标

补齐自定义音源宿主请求中最影响真实播放的三项能力：二进制请求体、`multipart/form-data` 和逐请求超时。保持现有 URL 校验、DNS 固定、重定向复核、私网地址拦截、请求取消和大小限制，不扩大音源的系统权限。

本批次不实现 RSA，不改变音源脚本的签名接口；RSA 作为下一批独立工作。

## 当前问题

Worker 目前把请求体限制为字符串或 JSON/form 编码后的字符串，Rust `HttpRequest.body` 也只能接收字符串。这样无法保真传输二进制签名参数或自定义请求体，`formData` 直接报错。宿主请求统一使用 20 秒超时，脚本传入的单请求超时没有作用。

## 设计

### 请求模型

在 Worker 到 Rust 的边界增加显式请求体表示：

- 文本请求体继续使用 `body` 字段，保持现有脚本兼容；
- 二进制请求体使用 `bodyBase64`，由 Worker 从 `ArrayBuffer`、`Uint8Array` 或 `Buffer` 转换；
- `body` 与 `bodyBase64` 不能同时出现；
- Rust 解码后按原始字节发送，大小上限仍为 2 MiB；
- 重定向将请求方法改为 GET 时同时清除两种请求体。

Rust 内部使用 `Vec<u8>` 发送请求，不把二进制重新解释为 UTF-8。响应方向继续使用现有 `rawBase64`。

### multipart 编码

Worker 接收兼容的 `formData` 描述并在主线程边界编码：

- 普通字段编码为 UTF-8 文本 part；
- 文件字段只接受有限大小的字节数组，并要求显式 `filename` 与 `contentType`；
- boundary 使用密码学随机字节生成，不能由脚本直接注入；
- 字段名、文件名、Content-Type 和总字段数均有长度/数量上限；
- 编码后统一通过 `bodyBase64` 发送，并自动设置 `Content-Type`；用户显式提供冲突的 multipart Content-Type 时返回明确错误。

不支持浏览器原生 `File`、Blob 或不可序列化对象跨 iframe 传递；只接受可验证的普通字段和字节数据。

### 逐请求超时

请求选项增加 `timeout`（毫秒）：

- 缺省值保持 20 秒；
- 最小值 1000ms，最大值 20 秒；超出范围返回参数错误；
- Rust 使用该值设置 connect/read/overall 的宿主控制边界，命令层仍保留取消优先级；
- 重定向链沿用同一 deadline，不因每跳重置超时；
- 超时错误返回稳定的 `TIMEOUT` 代码，脚本回调只触发一次。

### 安全与兼容边界

不改变以下行为：仅允许 HTTP/HTTPS、禁止用户信息、固定 DNS 结果、重定向目标重新校验、跨域重定向清除认证头、拒绝 loopback/RFC1918/link-local/metadata 地址、请求和响应大小上限、最多并发请求数以及显式取消。

二进制请求体不允许绕过头部过滤；`Host`、`Connection`、`Content-Length` 等仍由宿主管理。multipart 文件内容不落盘，避免为音源扩大文件访问权限。

## 测试设计

先增加失败测试，再实现：

1. Worker 能将 `Uint8Array([0, 255, 128])` 保真发送为 `bodyBase64`。
2. Worker 能编码普通字段和文件字段，并设置 boundary Content-Type。
3. 冲突 body/bodyBase64、非法 formData、超限字段和超限文件被拒绝。
4. Rust 能解码二进制请求体并拒绝无效 base64、超限 body 和不支持的请求方法。
5. 请求 timeout 的默认值、边界值和超限值行为稳定。
6. 取消、超时、重定向不会重复回调，且重定向到跨域时仍清理认证头。
7. 既有文本、JSON、URL-encoded form 和响应 rawBase64 测试继续通过。

## 验收

- `npm test`、`npm run build`、`cargo test --manifest-path src-tauri/Cargo.toml` 和 `cargo check --manifest-path src-tauri/Cargo.toml` 通过。
- 使用现有契约音源验证 Worker 消息和取消路径。
- 在允许网络的环境中执行一个真实外部音源 smoke 测试，记录脚本版本、请求能力和是否实际返回可播放 HTTPS 音频；不能把契约音源结果写成真实播放成功。
- 更新 `docs/SOURCE-COMPATIBILITY.md`、`docs/MIGRATION.md` 和验证报告，明确仍未完成 RSA、真实整曲声音输出及跨平台验收。

## 不在本批次

- RSA / `RSA_NO_PADDING`；
- 下载管理；
- QQ、网易、咪咕平台适配；
- 系统集成和跨平台打包。
