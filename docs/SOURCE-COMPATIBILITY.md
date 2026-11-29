# LX 自定义源兼容范围

协议参考原项目 `src/main/modules/userApi/renderer/preload.js`。这是有明确兼容范围的适配器，不保证任意 LX 脚本可直接使用。

| API | 实现 | 验证 / 限制 |
|---|---|---|
| lx.EVENT_NAMES | request / inited / updateAlert 常量 | updateAlert 调用明确拒绝 |
| lx.on('request', handler) | 传递 source/action/info，异步结果 | 宿主协议单测 |
| lx.send('inited', data) | 平台、action、quality 声明交集 | 协议测试与原生初始化 |
| globalThis.lx | Worker 全局只读绑定，与函数参数保持同一对象 | 兼容用户指定仓库脚本的宿主接口用法 |
| lx.env / version | desktop / 2.0.0 | 声明 LX 协议版本，非完全兼容保证 |
| lx.currentScriptInfo | name/description/version/author/homepage/rawScript | 从脚本注释解析 |
| lx.request | 方法、headers、文本/JSON body、form、回调、取消 | Rust HTTP；20 秒总超时，8 MB 响应上限 |
| request response | statusCode / headers / bytes / raw / body | body 尝试 JSON 解析；raw 从 Rust 保留的字节经 base64 传输后构造 Buffer，bytes 为原字节长度；覆盖非 UTF-8、NUL、JSON、中文与空回包测试。请求体仍限文本/JSON/form |
| request timeout 选项 | 未逐请求支持 | 统一使用宿主超时；不假装兼容原 60 秒行为 |
| multipart formData | 不支持 | 明确返回错误 |
| buffer.from / bufToString | npm buffer | 原生 zlib 往返测试 |
| crypto.md5 | CryptoJS | 原生 abc 已知结果自检 |
| crypto.randomBytes | Web Crypto，返回 Buffer | 最多 65536 字节 |
| crypto.aesEncrypt | AES-128/192/256 CBC/ECB，PKCS7 | 尚未覆盖外部脚本联调 |
| crypto.rsaEncrypt | 不支持 | 明确拒绝 RSA_NO_PADDING |
| zlib.inflate / deflate | pako，Promise<Buffer> | 原生 hello 往返自检 |
| musicUrl | 返回 HTTP/HTTPS 字符串，校验 URL | 宿主协议单测；无外部真实源的实际音频验证 |
| lyric / pic | 未接入完整请求流程 | 不应宣称为兼容能力；歌词先用本地 LRC |
| openDevTools / 更新提示 | 不支持 | 不赋予脚本系统能力 |

## 隔离模型

主窗口保留严格脚本 CSP。受信任的静态 bootstrap 页面通过单独自定义协议提供，iframe 使用 `sandbox="allow-scripts"`，不授予 same-origin。脚本只在其中的 Worker 运行；Worker 继承独立 CSP，直接 fetch 被禁止。脚本通过消息向主窗口申请受控 HTTP。消息核对 frame.contentWindow 与随机 token，脚本不能指定任意原生命令。

原生窗口命令还验证 main 窗口标签；不能仅依赖 capabilities 来保护自定义 commands。首次加载有 5 秒初始化超时，音频解析有 20 秒超时；停用或重载会移除 iframe、终止其 Worker 并取消待处理的原生请求。

此隔离保护系统能力，不能承诺对恶意脚本的所有资源耗尽行为提供进程级防护。只应导入可信脚本。

## 验证脚本

`tests/sources/fixtures/contract-source.js` 仅验证隔离、MD5、压缩、初始化；返回 example.com 契约链接，不是可用音乐源。不得把该脚本的激活成功写成真实在线音乐播放成功。

## 用户指定仓库

设置支持从 https://github.com/pdone/lx-music-source 获取当前 main 分支各目录的 latest.js，显示来源 URL 和 SHA-256，确认导入后仍需手动激活。已实际下载并保存轻量音源 2.1.0；取回成功不等于所有解析服务可用。第三方脚本不内置于发行包。

宿主会拒绝超过 2 MB、深度超过 10、字段过多、循环引用或包含非 JSON 对象类型的 Worker 消息；共享但不循环的数组可正常传输。此限制不消除 structured clone 本身的内存开销。

## 2026-11-29：HTTP 字节保真

原生响应增加 rawBase64 字段，与文本 body 从同一受限字节缓冲构造。Worker 不再从有损 UTF-8 文本反推 raw；对脚本隐藏传输字段，保留既有 statusCode、headers、statusMessage、body 回调结构。原生读取仍限制 8 MiB；base64 约增加三分之一编码体积，且同时保留文本副本。Worker → 主窗口的 2 MiB 脚本消息限制不用于这个反方向的宿主 HTTP 响应；该路径由原生读取限额控制。

本轮验证为 Rust 序列化和真实 Worker 消息处理测试，不表示已验证任意第三方脚本的完整播放。RSA、multipart、二进制请求体、逐请求 timeout 仍未补齐。
