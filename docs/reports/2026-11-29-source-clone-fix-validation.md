# 音源请求 DataCloneError 修复 · 2026-11-29

## 根因与复现

播放器队列使用 Vue reactive，浅拷贝 Track 仍保留嵌套 sourceData Proxy。SourceRuntime 将 musicInfo 直接放入 postMessage；真实结构化克隆拒绝 Proxy，抛 DataCloneError（WebKit提示“The object can not be cloned”）。同一发送路径用于musicUrl、lyric、pic和音源测试。

原测试spy没有执行结构化克隆，因而未覆盖该边界。只读Node复现确认浅拷贝后sourceData仍是Proxy，structuredClone立即失败。

## 修复

共享发送边界递归提取普通对象、数组的toRaw内容，形成独立DTO快照，保留undefined、数组形状、共享引用和循环。不用JSON序列化静默丢弃函数；不支持的值仍由原生结构化克隆拒绝。

同步发送失败时，删除音频pending并清除超时计时器；元数据额外释放未实际派发的动作名额，并移除abort监听器。已成功派发但取消的动作仍按上一轮设计占位至真实响应，不改变音源隔离或网络权限。

## 红绿证据

在postMessage测试边界调用真实structuredClone，新增5项回归在旧实现全部失败：

- 响应式musicInfo的musicUrl、lyric、pic均DataCloneError。
- 音频发送失败后20秒定时器仍停用音源。
- 元数据发送失败两次后，后续有效请求因名额未释放而报繁忙。

修复后5项通过，runtime测试共11项通过；数据发送后修改原响应式数组不影响收到的快照。独立只读审查未发现阻塞问题。

## 最终验证

- npm test：20文件、106项通过，0失败。
- npm run build：vue-tsc及Vite生产构建通过。
- npm run format:check、git diff --check：通过。
- Rust1.92工具链执行Tauri --bundles app --ci：正常AI LX Music.app构建成功，macOS arm64，15.37MiB，本地ad-hoc签名，无Developer ID/公证。
- 未修改Rust实现，因此未重复执行无关Rust单测；原生发布编译通过。

修复包：src-tauri/target/release/bundle/macos/AI LX Music.app，使用原app.ailx.music标识。未安装到Applications，未自动重启正在使用的应用，也未改音乐库或保存的音源脚本。用户需退出旧进程后运行此包，按现有流程激活音源。

本轮未进行新的原生窗口或扬声器播放验收，不将结构化克隆回归通过说成外部音源整曲播放已验证。保留用户原有音源测试、图标、样式及打包等未提交改动，提交仅含本轮修复与记录。
