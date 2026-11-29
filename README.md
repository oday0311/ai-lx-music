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
- 酷我/酷狗搜索、分页和收藏。
- 自定义源的基础协议、独立沙箱和手动激活；兼容范围有限。
- 设置中可直接从 pdone/lx-music-source 获取最新脚本，核对 URL 与 SHA-256 后导入。
- 远程音频通过 Rust 流式代理，支持 Range 并校验上游目标。
- 深浅主题、进度/音量/队列控制；本地 LRC、酷我/酷狗在线歌词与封面，支持独立加载和重试。

酷我、酷狗在线歌单和排行榜已接入；下载、同步和桌面集成尚未完成，详见 [迁移清单](docs/MIGRATION.md)。外部真实音源兼容与在线播放尚未联调验证，详见 [兼容范围](docs/SOURCE-COMPATIBILITY.md)。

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
