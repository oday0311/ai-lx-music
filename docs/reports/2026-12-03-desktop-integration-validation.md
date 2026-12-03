# 桌面集成验收（2026-12-03）

本轮验证在提交 `284ce79` 运行。195 项前端测试和 61 项 Rust 本地测试通过，已生成并校验 macOS arm64 应用包和 DMG。分项代码审查已完成。原生交互等待实际观察。

## 功能与权限

- 系统托盘显示当前曲目和播放状态，可恢复主窗口、播放或暂停、切歌、显示或隐藏桌面歌词和退出。默认关闭主窗口即退出。只有启用了关闭到托盘且托盘可用时，关窗才隐藏主窗口。
- 全局快捷键默认关闭。启用后，`CommandOrControl+Alt+Space` 播放或暂停，`CommandOrControl+Alt+Left` 切至上一首，`CommandOrControl+Alt+Right` 切至下一首。只响应按下事件。注册失败会撤销本次成功注册的组合，关闭开关时注销本应用注册的组合。
- 歌词默认隐藏。浮窗置顶、无边框，使用不透明背景，显示曲目、当前和下一行歌词。支持拖动、播放或暂停、关闭。重新打开时按当前显示器可见范围恢复位置。
- 偏好独立保存在应用数据目录下的 `desktop-settings.json`。后台播放、全局快捷键和歌词可见性默认均为 `false`，歌词位置默认 `null`。设置原子写入。损坏或不可读时使用默认值并报告错误，单纯读取保留磁盘原文件。
- 主窗口 `main` 持有播放器、音乐库和音源。只有主窗口可以调用 `desktop_get_status`、`desktop_update_settings` 和 `desktop_publish_player`。`desktop-lyrics` 从独立入口 `lyrics.html` 加载，可调用 `desktop_get_lyrics`、`desktop_player_action` 和 `desktop_hide_lyrics`，窗口权限仅含事件监听、取消监听与拖动。文件导入、下载、HTTP、音源授权及资料库写入均限制在歌词浮窗之外。
- 托盘、快捷键与浮窗共用播放动作检查。播放动作和桌面状态定向发给主窗口，带递增版本的歌词快照定向发给歌词浮窗。浮窗只接受版本号高于已接收快照的更新。

## 自动化与打包

| 命令 | 结果 |
|---|---|
| `npm test` | 29 个文件、195 项通过，其中桌面模块 30 项 |
| `npm run build` | `vue-tsc --noEmit` 和 Vite 生产构建通过，转换 117 个模块，生成 `dist/index.html` 与 `dist/lyrics.html` |
| `npm run format:check` | Prettier 检查通过 |
| `PATH=$HOME/.cargo/bin:$PATH cargo test --manifest-path src-tauri/Cargo.toml` | 61 项本地通过，0 项失败，7 项依赖外网的测试按默认配置忽略 |
| `PATH=$HOME/.cargo/bin:$PATH cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | 通过 |
| `PATH=$HOME/.cargo/bin:$PATH npm run pack:mac` | Tauri release 构建通过，生成 2 个包 |

- 应用包位于 `src-tauri/target/release/bundle/macos/AI LX Music.app`。`file` 确认主程序为 Mach-O arm64。`codesign --verify --deep --strict` 通过，签名为本地 ad-hoc。打包因缺少 Apple 公证凭据跳过公证。
- DMG 位于 `src-tauri/target/release/bundle/dmg/AI LX Music_0.1.0_aarch64.dmg`，6,706,391 字节。`hdiutil verify` 校验通过。SHA-256 为 `c9cee5a0374d241dc35753753a08702137394933fd5d23b3c13dba74f459040e`。
- 本轮构建和产物校验在 macOS arm64 进行。Windows 与 Linux 原生验收待开展。

## macOS 原生交互

| 验收项目 | 当前状态 |
|---|---|
| 托盘恢复主窗口并聚焦、播放或暂停、上一首、下一首、退出 | 待验收 |
| 默认关窗退出，启用关闭到托盘后关窗继续播放，macOS 再次打开应用恢复主窗口 | 待验收 |
| 快捷键注册、按下触发、关闭后注销 | 待验收 |
| 快捷键占用时显示错误并撤销本次注册 | 待验收。本机已启用与播放或暂停组合相同的系统快捷键 Command+Option+Space |
| 歌词随进度及切歌更新，打开时保持主窗口焦点，之后可主动聚焦浮窗 | 待验收 |
| 浮窗拖动、播放或暂停、关闭后音乐继续、重新打开恢复位置 | 待验收 |
| 应用重启后恢复已保存的设置、歌词可见性和位置 | 待验收 |

## P0 实播与下载

酷狗和咪咕仍需取得有效地址并实播。QQ 与网易云已取得音频且原生播放进度正常，出声待用户确认。真实公网传输取消的核心测试已有证据，原生运行中点击取消与文件清理仍待验收。详见 [P0 实播与下载记录](2026-12-03-p0-validation.md)。
