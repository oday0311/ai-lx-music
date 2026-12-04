# AI LX Music

LX Music 的 Tauri 迁移版本，Vue 3 + TypeScript + Rust。保留导航与播放器结构并优化视觉。

## 开发

Node 22+、Rust stable、平台 Tauri 2 系统依赖（macOS: Xcode Command Line Tools）。

```sh
npm ci
npm run tauri dev
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

数据使用独立标识 `app.ailx.music` 的应用数据目录，不修改原 LX Music 数据。迁移范围见 docs/MIGRATION.md。

## 当前可用范围

- 本地音乐导入与播放、歌单管理、SQLite 存储和 JSON 备份。
- 酷我、酷狗、QQ、网易云、咪咕搜索、分页和收藏。
- 自定义源的基础协议、独立沙箱和手动激活；兼容范围有限。
- 设置中可直接从 pdone/lx-music-source 获取最新脚本，核对 URL 与 SHA-256 后导入。
- 远程音频通过 Rust 流式代理，支持 Range 并校验上游目标。
- 深浅主题、进度/音量/队列控制；本地 LRC、酷我/酷狗在线歌词与封面，支持独立加载和重试。
- 设置内置音源测试：选择 19 个仓库音源、1–3 轮测试，查看验证成功率、耗时、评分和逐曲失败原因；支持取消、本机保存以及 JSON / Markdown 导出。

酷我、酷狗、QQ、网易云和咪咕在线歌单与排行榜已接入；单曲下载 MVP 已实现。既定 P0 样本实播与下载验收已收尾：酷我整首播放、下载及异常退出续传通过，QQ/网易云出声、原生下载取消与文件清理通过，酷狗/咪咕通过获准星海音源实播并获用户声音与曲目确认。结论仅覆盖记录中的样本、音质和所用音源；桌面功能及其他系统验收、多端同步等仍按[迁移清单](docs/MIGRATION.md)保留。详见 [最新 P0 记录](docs/reports/2026-12-04-p0-followup.md)与[兼容范围](docs/SOURCE-COMPATIBILITY.md)。

本项目固定 Rust 1.92.0。若终端优先使用 Homebrew 的旧 cargo，请将 rustup 放到 PATH 前面：

```sh
export PATH="$HOME/.cargo/bin:$PATH"
npm run tauri dev
```

所有测试：`npm test` 和 `cargo test --manifest-path src-tauri/Cargo.toml`。真实网络搜索自检单独运行：

```sh
cargo test --manifest-path src-tauri/Cargo.toml platform_search_smoke -- --ignored --nocapture
```

授权代码来自 LX Music 的适配字段与图标；保留 LICENSE 与 docs/UPSTREAM-TERMS.md。

## 桌面功能

在「设置 → 桌面功能」中开启后台播放、全局快捷键或桌面歌词，三项默认关闭。启用「关闭主窗口时保留在系统托盘」且托盘可用时，关闭主窗口会隐藏窗口并继续播放。默认关闭主窗口会退出应用。

系统托盘可显示主窗口、播放或暂停、切换曲目、显示或隐藏桌面歌词及退出。歌词浮窗置顶，显示当前曲目、当前歌词及下一行歌词，支持拖动、播放或暂停及关闭。应用记住歌词可见性和位置。macOS 从旧版物理坐标升级后，首次开启歌词会使用默认可见位置。

启用全局快捷键后，macOS 使用 Command+Option，其他平台对应 Ctrl+Alt。

| 组合键 | 操作 |
|---|---|
| CommandOrControl+Alt+Space | 播放或暂停 |
| CommandOrControl+Alt+Left | 上一首 |
| CommandOrControl+Alt+Right | 下一首 |

组合键注册失败时，应用撤销本次注册并在设置显示错误。当前自动化、安装包与原生验收记录见 [桌面集成验收](docs/reports/2026-12-03-desktop-integration-validation.md)。

## macOS DMG 安装包

```sh
npm run pack:mac
```

DMG 输出位于 `src-tauri/target/release/bundle/dmg/`，应用包位于 `src-tauri/target/release/bundle/macos/`。打开 DMG 后将 AI LX Music 拖入 Applications。默认使用本地 ad-hoc 签名；面向外部分发的 Developer ID 签名与 Apple 公证需另外配置。当前主机生成 Apple Silicon（arm64）版本。

## App 内音源测试

进入「设置 → 音源测试与排名」，选择音源和轮数后开始。测试程序使用固定的 4 个歌曲/平台样本（晴天、海阔天空 × 酷我、酷狗），下载最新脚本，在独立的生产沙箱中逐个测试 128k 解析与音频响应，不替换保存的脚本，也不切换播放音源。切换页面后测试继续，可返回设置取消。

测试和评分完全由 TypeScript / Rust 代码执行，不调用 AI，不需要模型密钥或 Python。脚本初始化最多 5 秒，解析最多 20 秒，音频探测总超时 12 秒，最多保留 64 KiB 音频样本。继续使用现有 DNS、重定向及私有地址限制；需要 Fake-IP 域名授权时单独列出，用户可明确允许后重新测试。

评分为 `100 × 验证成功率 × (1 − 0.03 × min(成功耗时中位数秒, 10))`，四舍五入。完整测试才评分，不支持的样本计为失败；初始化失败、待授权或取消导致未完成时不评分。耗时包含解析与音频探测，不包含脚本下载和初始化。通过表示 HTTP 状态、音频文件头及已知长度符合检查，不代表整首可播放、歌曲匹配或实际音质；缺少总长度时无法排除试听。

最新完成/取消的报告独立保存在应用数据目录的 `source-benchmark-latest.json`，通过临时文件原子替换，不修改音乐库数据库。运行中保留上次报告；重启后显示保存的历史结果。报告包括脚本版本和 SHA-256、样本、时间和结果，不包含脚本正文或签名音频链接。JSON / Markdown 导出位置由原生保存对话框选择。
