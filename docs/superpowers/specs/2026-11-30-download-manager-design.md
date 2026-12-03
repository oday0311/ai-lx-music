# 下载管理 MVP 设计

## 目标

为在线歌曲提供单曲下载、进度、取消、失败清理和重启后状态恢复。下载使用 Rust 流式网络请求，复用现有 URL/DNS/重定向/host approval 策略。

## 边界

- 下载任务独立保存在 `downloads.json`，不修改现有歌单数据库。
- 每个任务保存歌曲快照、目标路径、临时路径、状态、已写入字节和总长度。
- 任务状态：`queued`、`downloading`、`completed`、`failed`、`cancelled`、`interrupted`。
- 通过原生保存对话框选择目标文件；下载写入同目录临时文件，完成后原子重命名。
- 应用重启时将 `queued/downloading` 转为 `interrupted`；用户点击继续时按 `.part` 文件大小发送 `Range`，服务端忽略 Range 时从头覆盖临时文件。
- 取消和失败删除临时文件；完成后保留最终文件。并发下载最多两个任务。

## 接口

Rust commands：`start_download`、`cancel_download`、`resume_download`、`load_downloads`、`clear_download`。下载事件向主窗口发送任务进度和最终状态。

前端 store 暴露 `downloads`、`downloadTrack(track, url)`、`cancelDownload(id)`、`clearDownload(id)`，下载页显示状态和进度。

## 安全

下载 URL 只接受 HTTP/HTTPS，不接受用户信息；目标路径由用户文件对话框产生；不覆盖已有文件，保存对话框负责目标选择；临时文件使用随机后缀并限制在目标目录。

## 验收

覆盖 Rust 文件原子重命名、取消清理、重启状态恢复、路径校验和进度事件；前端覆盖下载入口、状态显示、取消和清理。真实公网下载在网络可用时单独记录，沙箱无法联网时不宣称成功。
