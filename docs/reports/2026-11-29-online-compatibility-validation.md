# 在线播放与音源兼容：第一批验证

日期：2026-11-29（Asia/Shanghai）。目标：ai-lx-music；原 LX 仓库只读参考。

## 变更

- Rust 原始响应增加 rawBase64，保留文本 body 与原有 8 MiB 读取限额；Worker 由原字节恢复 raw/bytes。
- 播放加载期间忽略重复播放操作；顺序队列结束清除播放/加载状态；过期恢复播放拒绝不修改新曲错误。
- 新增 12 项前端测试与 2 项 Rust 测试；播放器已有两个测试保留。

## 失败与通过证据

首次定向测试 12 项中 3 项失败：非 UTF-8 原字节 [255,0,128] 被改成 [239,191,189,0,239,191,189]；加载时误播放空地址；队列结束 playing 未清除。修复后通过。补充恢复播放竞态测试先失败（旧恢复错误写到新曲），修复后通过。

Rust 新增测试首次使用系统 1.87 编译器因依赖版本要求而未运行；显式使用已安装的 cargo/rustc/rustdoc 1.92.0 后，测试首先因缺少 from_bytes 构造方法编译失败；实现后完整测试通过。不改变用户全局工具链。

最终检查：

- npm test：14 文件、67 项通过，0 失败。
- npm run build：vue-tsc 与 Vite 生产构建通过。
- npm run format:check：通过。
- Rust 1.92.0 cargo test --manifest-path src-tauri/Cargo.toml --offline：14 项通过、3 项外网测试 ignored、0 失败；文档测试通过。
- cargo fmt --manifest-path src-tauri/Cargo.toml --check：通过。
- git diff --check：通过。
- 独立只读代码审查：未发现阻塞问题；审查者未独立重跑测试。

## 限制

未执行真实外部音源整曲播放、声音输出或原生窗口验收；未重新生成 app/DMG。旧安装包不包含本轮修改。RSA、multipart、逐请求 timeout、二进制请求体及在线歌词仍未完成。

保留目标仓库原有音源测试、图标和分发相关未提交改动；完整测试是在包含这些原有工作的当前工作区上执行。
