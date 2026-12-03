# 下载管理 MVP 验证

日期：2026-11-30（Asia/Shanghai）

## 已实现

- 在线歌曲下载入口已接入搜索结果和在线歌单歌曲列表。
- Rust 端流式写入随机临时文件，完成后同步并原子重命名。
- 任务状态包含等待、下载中、完成、失败、取消和中断。
- 进度通过 `download-updated` 事件发送，任务保存到独立 `downloads.json`。
- 重启后未完成任务自动标记为中断；用户点击“继续”后按临时文件偏移续传。
- 取消/失败会清理临时文件；目标文件已存在时拒绝覆盖。
- 中断任务保留 `.part` 文件；点击“继续”时按临时文件大小发送 Range 请求，服务器返回完整响应时安全回退为重下。
- 并发下载上限为 2 个。

## 自动化验证

- `npm test`：前端测试通过（包含下载 store 测试）。
- `npm run build`：通过。
- `cargo test --manifest-path src-tauri/Cargo.toml downloads::tests`：5 项通过。
- `cargo check --manifest-path src-tauri/Cargo.toml`：通过。
- `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`：通过。
- `git diff --check`：通过。

本轮新增断点续传偏移、Range 请求格式、空临时文件和并发上限测试；真实公网 Range 行为仍需联网验收。

## 尚未完成

当前环境无法完成真实公网下载和原生保存对话框验收；批量下载和下载后自动加入歌单不在本 MVP 范围内。真实服务端 Range 行为仍需联网验收。
