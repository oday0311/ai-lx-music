# 在线歌词与封面验证 · 2026-11-29

## 实现

两平台固定歌词/封面接口、源声明动作、已有数据优先、平台回退、独立加载/错误/重试；播放器不等待元数据才开始播放。手动本地LRC优先持续到换曲，同曲重试/循环保留。歌词面板以实际player.progress对齐原文与可选翻译/罗马音，使用Vue文本插值。封面临时data URL，错误时回退图标。

原生读取共享主窗口鉴权、32并发、20秒总超时、取消、DNS固定与重定向/私网限制。歌词传输/解压输出上限256KiB、最终歌词最多51200 Unicode标量；前端响应另按51200 UTF-16长度校验，翻译/罗马音各5120。图片读取上限2MiB、按文件头识别PNG/JPEG/GIF/WebP、拒绝HTML/SVG，不等于完整图片解码器验证；图片元素解码失败仍可重试。只扩展固定内置接口/图床的Fake-IP支持，显式源图片仍沿用批准域名策略。不改变数据库schema，不把元数据错误写入播放器音频error。

## 红绿与独立审查

新增UI测试首次5项失败，复现缺失加载/翻译/重试/封面显示；实现后通过。jsdom缺少scrollIntoView以测试环境桩补齐，不宣称这证明真实滚动体验。
Native decode/参数与图片测试先红后绿。额外复现并修复：KG normalized Track的sourceId实际是数字，hash来自sourceData.hash；显式公开图片URL支持其他平台；普通歌词中的未闭合尖括号应原样保留。
独立审查发现并修复：同曲重试覆盖手动LRC；已取消元数据动作累计占用音源请求名额。回归先失败后通过，复查确认两个具体发现解决。原生解码普通尖括号修复另有失败/通过回归。

## 最终验证

| 检查 | 结果 |
|---|---|
| npm test | 20文件、101项通过、0失败；较上一轮新增15项 |
| npm run build | vue-tsc、Vite生产构建通过 |
| npm run format:check | 通过 |
| Rust1.92 cargo test --manifest-path src-tauri/Cargo.toml --offline | 25项通过、5项外网默认ignored、0失败；文档测试通过 |
| cargo test --manifest-path src-tauri/Cargo.toml platform_metadata_smoke --offline -- --ignored --nocapture | 单独运行1项通过，覆盖两平台四种资源 |
| cargo fmt --manifest-path src-tauri/Cargo.toml --check | 通过 |
| git diff --check | 通过 |
| Tauri release --bundles app --config 临时独立验收配置 --ci | macOS arm64 .app构建成功，15.37MiB，本地ad-hoc签名 |

Rust使用已安装1.92.0的cargo/rustc/rustdoc，不更改全局默认工具链；新增flate2直接依赖复用已有锁定版本。

## 真实原生服务结果

生产Rust网络/解码路径：酷我歌词2633 UTF-8字节、70条带时间或信息标签的行；封面data URL144111字节。酷狗歌词2615字节、68条带标签行；封面data URL119699字节。测试使用与应用一致的归一化Track，KG数字sourceId另带sourceData.hash及albumId。未打印歌词正文或临时accesskey。

这证明真实接口、解码和有界图片读取，不证明整曲播放、音质、歌词逐字正确或界面实际出声。前端组件以受控progress变化验证高亮、翻译与罗马音，runtime消息和播放器测试验证取消、迟到丢弃、同曲本地优先及独立错误。图片测试验证data URL显示、失败回退及拒绝直接远程/SVG输入。

## 原生界面与产物边界

上轮桌面自动化已发生窗口读取失败与长连接失效，本轮没有重复调用该通道。未新增原生窗口视觉检查、真实滚动/音频同步或声音输出验收。

验收产物：src-tauri/target/release/bundle/macos/AI LX Music Metadata Validation.app；标识app.ailx.music.metadata-validation，独立资料库。仅构建，未启动或修改正在使用的原应用资料库。无Developer ID、公证；未重建正式DMG。

## 剩余

下载管理、桌面歌词/系统集成、同步、其余平台、RSA/multipart等仍待后续。本轮未验证外部真实脚本的lyric/pic；平台回退仅原文，逐字动画未实现。如果两个源动作一直不返回，名额要待重启源释放，kw/kg仍走原生回退；单项取消不精准取消脚本HTTP，避免影响音频。

验证基于保留用户原有benchmark、图标、设置和样式等未提交工作的当前工作区，提交只包含本轮内容。
