# Online compatibility implementation plan

**Goal:** HTTP 二进制响应保真、在线播放竞态和失败恢复。
**Architecture:** Rust 返回文本及 base64 字节；Worker 构造 LX 回调；播放器用 generation 隔离旧请求。
**Constraints:** 保留已有未提交改动，不扩大沙箱权限，8 MiB 响应上限保持；本会话顺序执行。

## Task 1: HTTP 字节保真
- [x] 添加 Worker 实际回调测试：非 UTF-8、NUL、JSON、中文、空响应、错误与取消；运行确认二进制测试失败。
- [x] network.rs 增加 rawBase64；使用 base64 0.22，与文本字段一起从同一受限字节缓冲构造；增加 Rust 已知字节序列测试。
- [x] Worker 从 rawBase64 解码 raw，并从原字节长度设置 bytes；保持文本与 JSON body 行为。
- [x] 运行前端及 Rust 相关测试。

## Task 2: 播放恢复
- [x] 添加加载期间重复播放、旧解析迟到、旧 play 拒绝、错误重试、正常结束状态测试并观察失败。
- [x] 加载时忽略重复播放，序列结束清除 playing，失败时清除 loading；仅当前 generation 写入状态，释放旧令牌。
- [x] 运行播放器及完整前端测试。

## Task 3: 验证与记录
- [x] npm test、npm run build、npm run format:check、cargo test、cargo fmt --check。
- [x] 更新兼容表、迁移矩阵、验证记录，仅报告实际观察结果；原生真实播放留作独立验收。
