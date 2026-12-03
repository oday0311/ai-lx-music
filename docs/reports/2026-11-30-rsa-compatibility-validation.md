# RSA 音源兼容验证

日期：2026-11-30（Asia/Shanghai）

## 实现

自定义音源 Worker 新增同步 `crypto.rsaEncrypt`：解析 PEM 包装的 PKCS#1/SubjectPublicKeyInfo 公钥，使用 BigInt 模幂实现 `RSA_NO_PADDING`，输入左侧补零到 128 字节并返回 Buffer。仅接受有效 1024 位 RSA 公钥和不超过 128 字节的输入。

## 验证

- 固定网易云兼容公钥和 `0123456789abcdef` 输入的 128 字节输出与 Node `crypto.publicEncrypt(...RSA_NO_PADDING)` 一致。
- 超过 128 字节输入会返回错误。
- `npm test -- tests/sources/rsa.test.ts`：2 项通过。

## 限制

尚未在真实网易云请求或其他第三方音源中完成联调；实际在线整曲播放、声音输出和跨平台验收仍未完成。该实现不提供 OAEP、PKCS#1 v1.5 或其他 RSA padding。
