# App 内音源测试交付核验 · 2026-11-29

## 实现范围

设置页新增「音源测试与排名」，共享已有 19 个仓库音源目录；支持 1–3 轮、固定 4 个样本、128k、逐个执行、取消、进度、排序、逐曲明细、显式域名授权、上次报告和 JSON / Markdown 原生导出。程序不调用 AI，也不依赖 Python。

每个音源使用独立的生产 SourceRuntime，不引用播放音源单例或 activateSource / replaceSource / save_script / save_library。下载、探测请求有独立编号，复用 Requests 并发限制与取消。Rust 探测通过已有 open_response 的 DNS、重定向和私网限制，保留最多 64 KiB，12 秒总超时覆盖头和正文。音源初始化及解析复用现有 5 秒 / 20 秒限制。

完整完成的音源才评分；初始化失败、域名待授权或取消导致未完成时显示未评分。未知完整文件长度的结果明确标注无法排除试听，不声称整曲播放、歌曲内容匹配或音质验证。报告按白名单字段投影，错误中的 URL 与常见凭据标签脱敏，版本与 SHA-256 保留。应用数据目录 JSON 使用临时文件写入、sync、原子重命名，不改 SQLite。

## 自动化核验

- `npm test`：13 个测试文件、55 项通过。新增覆盖评分、成功耗时中位数、未评分状态、下载失败隔离、取消及晚到结果、多轮授权中断、取消后立即重测、报告恢复及脱敏、组件开始/取消/错误明细。已有播放器、音乐库、搜索和沙箱协议测试通过。
- `cargo test --manifest-path src-tauri/Cargo.toml`：12 项通过，3 项外网测试按默认配置 ignored。新增覆盖 MP3/FLAC 文件头、伪装 HTML/JSON、空响应、错误 HTTP 状态、短文件、未知长度、非有限时长、Range 总长度、取消释放请求槽、报告读写及拒绝无效保存后保留旧报告。
- `npm run format:check`、`cargo fmt --manifest-path src-tauri/Cargo.toml --check`：通过。
- `npm run build`：类型检查与 Vite 生产构建通过。
- `npm run pack:mac`：Tauri Release app / DMG 构建通过，使用 Rust 1.92.0 与本地 ad-hoc 签名。
- `git diff --check`：通过；测试模块未引用播放音源激活、替换或数据库写入入口。

## 原生界面核验

从 Release app 打开设置，确认「音源测试与排名」、19 项选择、1 轮默认值、开始按钮、空状态、评分方法显示。原生窗口展开音源选择，清空后按钮变为 disabled「开始测试 0 个音源」，全选后恢复 19 项并可启动；随后恢复默认选择并收起。截图检查真实 WebView 布局，无控件重叠。

本次没有从原生窗口执行第三方仓库脚本、重新测出实时排名或完成导出保存对话框；这些不作为已验证的端到端结果。组件与受控边界测试不代替真实第三方服务验证。先前音源对比报告仍保留，但不作为本功能本次实测数据。

## 安装包

`src-tauri/target/release/bundle/dmg/AI LX Music_0.1.0_aarch64.dmg`。

最终 DMG 使用 hdiutil 校验与只读挂载；核对包含应用和 Applications 快捷方式、app 可执行文件及图标与本次构建一致，并通过严格代码签名校验。此包为 Apple Silicon arm64，未做 Developer ID 签名及 Apple 公证。

最终安装包：6,203,754 字节；SHA-256 `125f5a8909734996d896ffd693df617936446bd02c1ce8feaef52a8cf4e67aa2`。只读挂载核对应用可执行文件与图标逐字节一致，Applications 链接指向 `/Applications`；`codesign --verify --deep --strict` 通过，`file` 确认 arm64；检查后已卸载磁盘。
