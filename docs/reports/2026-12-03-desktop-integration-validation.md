# 桌面集成验收（2026-12-03）

最终构建来自提交 `d5d6738`。198 项前端测试和 64 项 Rust 本地测试通过，已生成并校验 macOS arm64 应用包和 DMG。最终修复已完成独立复审。原生观察来自此前打包的 `284ce79`。

## 功能与权限

- 系统托盘显示当前曲目和播放状态，可恢复主窗口、播放或暂停、切歌、显示或隐藏桌面歌词和退出。默认关闭主窗口即退出。只有启用了关闭到托盘且托盘可用时，关窗才隐藏主窗口。
- 全局快捷键默认关闭。启用后，`CommandOrControl+Alt+Space` 播放或暂停，`CommandOrControl+Alt+Left` 切至上一首，`CommandOrControl+Alt+Right` 切至下一首。只响应按下事件。注册失败会撤销本次成功注册的组合，关闭开关时注销本应用注册的组合。
- 歌词默认隐藏。浮窗置顶、无边框，使用不透明背景，显示曲目、当前和下一行歌词。支持拖动、播放或暂停、关闭。重新打开时按当前显示器可见范围恢复位置。macOS 以逻辑点保存和恢复；旧版物理坐标缺少显示器缩放信息，升级后首次开启会使用默认可见位置，其他偏好继续生效。
- 偏好独立保存在应用数据目录下的 `desktop-settings.json`。后台播放、全局快捷键和歌词可见性默认均为 `false`，歌词位置默认 `null`。设置原子写入。损坏或不可读时使用默认值并报告错误，单纯读取保留磁盘原文件。
- 主窗口 `main` 持有播放器、音乐库和音源。只有主窗口可以调用 `desktop_get_status`、`desktop_update_settings` 和 `desktop_publish_player`。`desktop-lyrics` 从独立入口 `lyrics.html` 加载，可调用 `desktop_get_lyrics`、`desktop_player_action` 和 `desktop_hide_lyrics`，仅歌词窗口可调用 `desktop_subscribe_lyrics` 与 `desktop_unsubscribe_lyrics`。注册专用 IPC Channel 时取得初始快照，后续更新通过同一 Channel 送达。窗口 capability 仅授权拖动。文件导入、下载、HTTP、音源授权及资料库写入均限制在歌词浮窗之外。
- 托盘、快捷键与浮窗共用播放动作检查。播放动作和桌面状态定向发给主窗口。浮窗只接受版本号高于已接收快照的更新。用 `hasTrack` 表示是否有曲目，快照不含曲目 ID 或本地文件路径。状态发布失败时，主窗口在 250 毫秒、1 秒和 3 秒延迟后最多重试三次。更新的状态优先发送，设置页提供手动重新发送入口。

## 自动化与打包

| 命令 | 结果 |
|---|---|
| `npm test` | 29 个文件、198 项通过，其中桌面模块 33 项 |
| `npm run build` | `vue-tsc --noEmit` 和 Vite 生产构建通过，转换 117 个模块，生成 `dist/index.html` 与 `dist/lyrics.html` |
| `npm run format:check` | Prettier 检查通过 |
| `PATH=$HOME/.cargo/bin:$PATH cargo test --manifest-path src-tauri/Cargo.toml` | 64 项本地通过，0 项失败，7 项依赖外网的测试按默认配置忽略 |
| `PATH=$HOME/.cargo/bin:$PATH cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` | 通过 |
| `PATH=$HOME/.cargo/bin:$PATH npm run pack:mac` | Tauri release 构建通过，生成 2 个包 |

- 应用包位于 `src-tauri/target/release/bundle/macos/AI LX Music.app`。`file` 确认主程序为 Mach-O arm64。`codesign --verify --deep --strict` 通过，签名为本地 ad-hoc。打包因缺少 Apple 公证凭据跳过公证。
- DMG 位于 `src-tauri/target/release/bundle/dmg/AI LX Music_0.1.0_aarch64.dmg`，6,710,018 字节。`hdiutil verify` 校验通过。SHA-256 为 `80c9a3ccdcd8fe16a439eda0be6dd5ea04ea44f2e2cdd4e662c5a7798c2d024c`。
- 本轮构建和产物校验在 macOS arm64 进行。Windows 与 Linux 原生验收待开展。

## macOS 原生交互

下表记录初版安装包 `284ce79` 的观察。最终版本的歌词通道、坐标兼容和状态重试已有自动化覆盖。浮窗实际渲染与操作、混合缩放显示器的拖动及恢复仍待原生验收。

| 验收项目 | 实际观察与待验收项 |
|---|---|
| 托盘恢复主窗口并聚焦、播放或暂停、上一首、下一首、退出 | 设置显示「系统托盘可用」。托盘菜单的恢复、控制和退出操作仍待验收 |
| 默认关窗退出，启用关闭到托盘后关窗继续播放，macOS 再次打开应用恢复主窗口 | 原生设置的三个开关默认均未选中。点击主窗口关闭按钮后，工具的应用列表确认进程退出。用户确认通过 Dock 恢复主窗口，工具随后读到完整主界面。启用关闭到托盘后的后台播放待验收 |
| 快捷键注册、按下触发、关闭后注销 | 在原生设置开启后，勾选状态生效并显示「全局快捷键已启用」，未显示错误。切到其他应用后的按下触发与注销待验收 |
| 快捷键占用时显示错误并撤销本次注册 | 本机系统快捷键与 `Command+Option+Space` 重叠，本次注册成功。用户选择「保持原组合，冲突时提示」。实际发生注册冲突时的提示和回滚待验收 |
| 歌词随进度及切歌更新，打开时保持主窗口焦点，之后可主动聚焦浮窗 | 开启桌面歌词后，工具仍观察到主窗口设置页持有焦点。浮窗内容、歌词随进度和切歌更新、主动聚焦待验收 |
| 浮窗拖动、播放或暂停、关闭后音乐继续、重新打开恢复位置 | 待验收 |
| 应用重启后恢复已保存的设置、歌词可见性和位置 | 只读检查确认 `desktop-settings.json` 已保存 `closeToTray=false`、`globalShortcuts=true`、`lyricsVisible=true` 和当时的物理坐标 `(812, 1652)`。重启后的设置生效、浮窗可见性和位置恢复待验收 |

使用专门为本地验收生成的 45 秒 WAV 和配套 LRC。在恢复后的主窗口中点击歌单的「播放全部」按钮，原生播放器显示可暂停及 0:45 时长，进度从 0:00 推进至约 0:33。通过主播放器暂停后，使用原生文件选择器导入 LRC，再将进度移动到约 0:22。此处的可见证据来自主播放器。

主窗口最小化后，原生自动化工具返回 `cgWindowNotFound`，重置会话后仍无法读取。退出并重新启动后，用户点击 Dock 并确认「主窗口已出现，可以继续验收」，工具随后恢复对主窗口的读取。工具始终选中主窗口，浮窗内容未能采集。首次打开计算器时，工具调用在 613 秒后返回 `unknown or expired node_repl continuation`。重置后用完整路径打开计算器，合成 `Command+Option+Space` 时音乐仍暂停在 0:22.5。工具注入可能无法触发系统全局快捷键，跨应用按键仍待实测。

验收结束后，通过原生设置关闭全局快捷键和桌面歌词。读回确认两个开关均未选中，界面显示快捷键未启用。关闭到托盘一直处于关闭状态，三个设置均已恢复为 `false`。

## P0 实播与下载

后续状态：下述 P0 待办已在 [2026-12-04 收尾复验](2026-12-04-p0-followup.md)补齐；本报告中的桌面功能待验收项继续保留。

酷狗和咪咕仍需取得有效地址并实播。QQ 与网易云已取得音频且原生播放进度正常，出声待用户确认。真实公网传输取消的核心测试已有证据，原生运行中点击取消与文件清理仍待验收。详见 [P0 实播与下载记录](2026-12-03-p0-validation.md)。
