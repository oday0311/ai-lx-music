# Bulk source approval implementation plan

Goal: 设置页一键确认当前全部待授权域名；按已批准设计执行。
Contract: Rust approve_source_hosts({hosts:string[]}) -> void，最多256，全量校验后原子合并；保留单项命令。
Frontend shared hostApprovals.ts exposes sourceHostApprovals {hosts:string[],busy:boolean}, grantSourceHosts(hosts):Promise<string[]>, resetSourceHostApprovals()。source store exposes approveHosts(hosts):Promise<void>，approveHost委托；只有本轮清单包含当前音源pending且有script时重激活一次。失败保留pending，busy抑制重复操作。

- [x] 后端代理：commands.rs新批量helper/命令与单域名复用；lib.rs注册。先单测红后绿，验证原子失败与输入上限。
- [x] 主agent：共享授权状态/去重、source store单次重激活/防脚本替换竞态，SettingsView汇总source+benchmark当前/历史报告并加按钮，BenchmarkPanel单项授权同步共享状态；先行为红测再实现。
- [x] 独立审查并修复具体发现；运行完整前端、Rust及构建/格式；生成正常应用包，记录界限，不自动替用户授权。
