# 验证记录

最新结果见 [2026-12-03 验收记录](reports/2026-12-03-acceptance.md)。以下是 2026-11-26 的历史记录，其中未迁移清单不代表当前状态。

日期：2026-11-26（Asia/Shanghai）。验证主机为 macOS arm64，Rust 1.92.0，Node 24.2.0。

## 命令证据

| 命令 | 结果 |
|---|---|
| npm test | 9 个测试文件，31 项通过，0 失败 |
| npm run build | vue-tsc 与 Vite 构建通过 |
| npm run format:check | 通过 |
| cargo test --manifest-path src-tauri/Cargo.toml | 7 项本地测试通过；3 项真实网络测试默认忽略 |
| cargo check --manifest-path src-tauri/Cargo.toml | 通过 |
| cargo test --manifest-path src-tauri/Cargo.toml platform_search_smoke -- --ignored --nocapture | 单独运行通过：kw / kg 各返回 30 条结果 |
| npm run tauri build -- --bundles app | macOS arm64 Release 应用生成，15.80 MiB |
| git -C ../lx-music-desktop status --short | 无输出；原仓库未改动 |

最终应用位置：`src-tauri/target/release/bundle/macos/AI LX Music.app`。签名为 linker ad-hoc，无 Developer ID，无公证；仅用于本机验证。

## 原生窗口实际观察

- 打包 .app 启动并正常显示 Vue 界面，没有浏览器预览替代原生验证。
- 使用应用原生文件选择器导入自行生成的 20 秒 WAV 文件。
- SQLite 歌单中出现该文件，点击播放后识别出 0:20 时长，进度推进；点击暂停后显示 0:08 与播放按钮。没有录制或测量音频输出，因此只确认媒体元素进入播放状态与时间推进，不声称已验证扬声器出声。
- 关闭调试版再打开 Release 版，原歌单及导入文件仍存在；重新播放成功，媒体文件授权随重启恢复。
- 原生创建 Native verification 歌单成功。
- 浅色和深色主题在原生窗口显示正常。当前只人工检查默认 1100×760 窗口；800×560 CSS 布局尚未全面人工验收。
- Release 搜索 piano，酷我显示真实歌曲列表及总数 1292，第一页 30 条。酷狗真实网络已通过 Rust 联调，但未单独完成界面逐项验收。
- 在线歌曲在没有激活音源时提示“请先在设置中激活兼容的自定义音源”，提供设置入口。
- 从原生文件选择器导入仓库契约自检脚本，手动激活成功。该脚本检查无 Window / Tauri IPC、MD5 已知结果、zlib 往返、直接 fetch 被 CSP 拦截。重启后脚本仍保存，但状态为未激活。

## 已复现并解决的问题

1. 本机 Homebrew cargo/rustc 为 1.87，rustup 中已有 1.92。使用同一工具链的 cargo/rustc/rustdoc，并添加 rust-toolchain.toml，不修改用户全局默认版本。
2. 生命周期测试以固定微任务次数等待沙箱，iframe 尚未创建就断言；改为等待具体 DOM 条件，相关 3 项测试通过。
3. 本机 DNS 使用 198.18/15 Fake-IP，原先所有请求被策略拦截。固定搜索域名允许代理映射；任意自定义源域名需要用户逐个授权。授权入口已实现，尚未完整原生联调逐域名确认流程。
4. 格式化移除了 Vue 模板中多语句事件的分号，触发编译错误；改用具名函数。重新运行 26 项测试、前端构建和 Release 打包通过。

## 只读审查后的修复与追加验证

- 只读审查发现远程媒体绕过网络校验、音源变更打断本地加载、旧媒体 URL 可被继续播放；均已用代码与测试复核并修复。
- 远程媒体通过 Rust loopback 流式代理，每个随机令牌映射一个已核验的 URL。预检与每次媒体请求均执行 DNS 固定、重定向与目标检查；主窗口 CSP 不再允许直接加载任意远程音频。
- 二次只读审查确认三个主要问题已修复。后续补齐 Content-Encoding 传递、identity 请求和非 JSON 消息类型拒绝。
- 播放状态的 2 项新增回归测试、消息边界的 3 项新增测试通过。
- `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --nocapture` 的 3 项真实网络测试通过：两个平台搜索、用户指定 GitHub 仓库获取、公开 CC0 音频 Range 32 字节及撤销令牌后 404。
- 应用内“从音源仓库获取最新脚本”已实际获取并保存 qingliang 2.1.0；SHA-256：f5d589c4ebe583800b25fe12e35dfd4f807f1758bfbea83054df4b9a4f95aa29。来源为 https://raw.githubusercontent.com/pdone/lx-music-source/main/qingliang/latest.js 。当前等待用户确认外部脚本激活。

## 尚未验证或未迁移

- 用户真实外部音源及其实际在线音频、AES 互操作、RSA_NO_PADDING、二进制 HTTP 回包和 multipart。
- 本地 MP3 / FLAC 等其他格式的真实播放；当前实际播放验证为 WAV。
- 原生备份导入导出的完整交互、歌词滚动、取消请求和逐域名代理授权的完整原生流程。格式校验与歌词时间轴已由测试覆盖。
- Windows、Linux、Intel macOS 打包及运行。
- 下载、榜单、在线歌单、桌面歌词、托盘、全局快捷键、同步、Scheme 和开放 API。

这是一版核心迁移成果，不是完整 LX 功能对等版本。完整边界见 MIGRATION.md 与 SOURCE-COMPATIBILITY.md。
