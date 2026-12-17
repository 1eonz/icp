# ICP React 开发交接与计划

更新于 2026-12-18。继续开发时先读 [AGENTS.md](../AGENTS.md) 和本页，再按任务打开相应源码及[验证记录](validation.md)。无需从还原脚本或全部聊天记录重新开始。

## 当前落点

已补齐九路交错缩放、同帧 RGB、12 轮交替开停与停后 60 秒观察。Firefox 中间组两次超时失败，Chrome 直接组像素不同，均保留原默认路径。详见[验证记录](validation.md)和[独立复测参数](../ICP-React/src/runtime/media/README.md)。

已快进接收至 `e106fe6` 的 18 个上游提交。先看[上游对照](upstream-sync.md)。免插件工作台支持独立 1 至 16 路轮巡和整组释放复用。严格原树校验与初始备份有 9 个已核对的上游文件差异，原版站点锁定文件不变。不要重新导入或提交本地 MSP 文件。

**首页、工作台和离线电话会议演练已完成本轮重构，媒体层已在本机复现并隔离验证两类停流问题。** 原版 SDK、Worker、WASM 和交付路径保持不变。实验需由 Playwright 明确加载，直接运行新 Demo 仍使用原文件。现场崩溃的根因未确定。

- 开发在 [ICP-React/](../ICP-React/)，与只读的 `eSDK_JS/` 同级。分支 `main`，React 初始基线为 `aa38235`，同级 MSP 工程在 `5698a4b` 导入。调试台、隔离实验源码和配套文档随仓库管理。换会话先看 `git status --short --branch` 和 `git log -3 --oneline`，保留本地未提交及未跟踪文件。原始测试报告、浏览器轨迹及截图保存在本机，另行复测前请保留需要的证据。
- 产品目标是同一工程管理 React Demo、接口适配和媒体运行材料。服务器与 MSP 双向字段、缺省、时序、错误码、上级接入、回调和原交付路径保持不变。保留三套不同的 SDK 组合，避免按版本号合并。兼容边界见[构建规范](build-contract.md)。
- 使用本地脱敏样例，不重新导入原始聊天附件、凭据及抓包。**原免插件 Worker 可能将含口令的登录参数交给内置日志服务**，新页面只对自身日志脱敏。继续使用离线仿真，真实联调需先核实日志去向和测试环境。不要执行原发布、上传或还原脚本。

## 现状与入口

| 事项 | 已有结果 | 继续时看哪里 |
| --- | --- | --- |
| 调试台 | 首页可直达离线演示。工作台左侧搜设备或接口，中间选业务、编辑并执行，右侧查回执和事件。四画面支持切换，隐藏的离线测试源主动释放。视频电话和入会可单路演练，语音点呼、加入组呼、发送短信有独立快捷表单和 JSON 草稿 | [使用说明](../ICP-React/README.md)、[工作台](../ICP-React/src/pages/workbench/index.tsx)、[会话](../ICP-React/src/session/index.ts) |
| 接口与兼容 | 10 组脱敏数据，209 条样例，208 个不同调用名，207 个在锁定的 SDK 中有原型声明。另有 55 个无样例方法，含内部工具。不能按数量宣称全部业务已迁移 | [接口盘点](../ICP-React/build/api-coverage.ts)、[原线程离线契约](../ICP-React/tests/unit/worker-transport.test.ts)、[架构](architecture.md) |
| 提前挂断 | Chrome 156 和 Firefox 162 均复现。播放器登记前请求本地关闭，三类业务各剩 2 个专用 Worker。隔离实验中均归零。普通出图后挂断两组均归零 | [实验函数](../ICP-React/src/runtime/media/opening-release.ts)、[模拟业务](../ICP-React/tests/e2e/call-probe.ts)、[对照测试](../ICP-React/tests/e2e/media-flow.spec.ts) |
| 帧释放 | 115 入队后绘制前断开，原版收到 1 张帧，关闭 0 张。两浏览器保护组均关闭 1 张。原组、组合组各 8 轮，含监控、点呼和会议。Firefox 仅保护建链时仍曾漏关帧 | [帧归还](../ICP-React/src/runtime/media/frame-owner.ts)、[隔离响应](../ICP-React/tests/e2e/media-fixture.ts) |
| 多路与内存 | Chrome 九路 1080p 校正时基后，保护与轻量组播放时私有提交约 7062 和 2264 MiB。纯合成视频禁用解码 Worker 的 WASM 后，Chrome 两档分辨率跑到 24 路，Firefox 720p 跑到 24 路，1080p 跑到 16 路。均有卡顿，36 路未启动 | [分档测试](../ICP-React/tests/e2e/stream-ladder.ts)、[验证记录](validation.md)、[视频学习笔记](video-monitor.md) |
| 九路分段 | Chrome 解码队列峰值 51 帧，缩短队列会拉长部分绘制间隔。Firefox 原水位峰值仅 1 到 2 帧，发送确认实验出现吞吐下降或超时。保留原调度、水位和消费方式 | [线程采样](../ICP-React/tests/e2e/decode-probe.ts)、[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)、[实验参数](../ICP-React/src/runtime/media/README.md) |
| 交付缺口 | 缺少实际下发的正式包、单窗口配套材料和上级接入验收。未完成 `explore_one`、真机 MSP、真实会议与视频电话验收 | [构建与交付规范](build-contract.md) |

## 下一步按顺序推进

1. **P0 查长时间回落与崩溃。** Chrome 九路已观察到停流后 60 秒。四组播放后均有回落，尚不能排除多轮累积。保留本轮报告，按相同输入和同样喂流时钟交错多轮，延长播放和停流观察。分别记录页面收到的帧与显式关闭数、专用线程、音频、采集、定时器、提交量和工作集。结合目标设备的脱敏崩溃时间和浏览器诊断记录定位，避免强行制造内存耗尽。
2. **P0 继续定位多路瓶颈。** 已按本路 115 序号追到关闭和 131 返回。Firefox 九路 30 秒启动限流降低交付等待，最慢绘制无提升。帧尾至组帧的本轮差额可由入口保护解释。已初步分离送包和主线程渲染耗时。下一步在同源同节拍下分离浏览器颜色转换、解码开销和目标尺寸影响，保留超时失败报告与 1000 ms 门限。未运行的档位不能线性外推，原 SDK 的 130 个能力单位与模拟器性能分开解释。需补音频、H.265、乱序、真实丢包、软解回退、截图、录像、媒体透传和多消费者场景。
3. **P1 继续业务迁移。** 离线取号和挂断已覆盖，后续用脱敏验收材料核对真实点呼和会议的拒绝条件、重连、退会及多标签语义，核对语音通话状态、组呼退出、消息送达及设备和 GIS 的实际事件。真实授权前不碰账号或内置日志通道。继续保留三个独立入口和稳定播放容器。
4. **交付前核验。** 需要真实上级交付清单、单窗口成套材料、目标浏览器设备与获准的联调环境。实验不会自动进入原 SDK。保留旧交付整套文件作为回退基线，新增站点可以独立撤下。

## 最短复现

在本机 PowerShell 执行。已有依赖可直接启动，浏览器测试应串行运行。更完整的参数和结果见[验证记录](validation.md)。

```powershell
# 查看未提交内容和工程位置
Set-Location -LiteralPath 'F:\工作\ICP'
git status --short
Set-Location -LiteralPath '.\ICP-React'

# 本地检查与构建。验证旧树另用 npm run verify:original
npm run check
npm run build
npm run verify:demo

# 工作台验证与交替开停
npm run test:e2e
npm run test:firefox
$env:ICP_CALL_ROUNDS = '8'
$env:ICP_BROWSER = 'chrome'
npm run test:calls
$env:ICP_BROWSER = 'firefox'
npm run test:calls
Remove-Item Env:ICP_CALL_ROUNDS, Env:ICP_BROWSER

# 保留原计时和 WASM 回退预算的对照，默认上限 9 路
$env:ICP_LADDER_DEMUX = 'guard'
npm run test:ladder
$env:ICP_LADDER_DEMUX = 'light'
npm run test:ladder

# 本地固定头纯视频，禁用 WASM 工厂，自动按资源和出图情况停止
$env:ICP_LADDER_DEMUX = 'video-only'
$env:ICP_LADDER_CLOCK = 'aligned'
$env:ICP_LADDER_MAX = '36'
npm run test:ladder
Remove-Item Env:ICP_LADDER_DEMUX, Env:ICP_LADDER_CLOCK, Env:ICP_LADDER_MAX

# 仅复核九路 1080p 的分段计数和停流回落，仍从单路逐档运行。改组前先另存报告
$env:ICP_LADDER_DEMUX = 'video-only'
$env:ICP_LADDER_CLOCK = 'aligned'
$env:ICP_LADDER_TRACE = '1'
$env:ICP_LADDER_COOL_SECONDS = '30'
npm run test:ladder -- --grep '分档播放与安全停止 1080'
Remove-Item Env:ICP_LADDER_DEMUX, Env:ICP_LADDER_CLOCK, Env:ICP_LADDER_TRACE, Env:ICP_LADDER_COOL_SECONDS

# 逐帧交付对照，前面每档 10 秒，九路采 30 秒。保留旧报告后再运行。
$env:ICP_BROWSER = 'firefox'
$env:ICP_LADDER_DEMUX = 'video-only'
$env:ICP_LADDER_CLOCK = 'aligned'
$env:ICP_LADDER_TRACE = '1'
$env:ICP_LADDER_TIMELINE = '1'
$env:ICP_LADDER_LAST_SECONDS = '30'
foreach ($variant in @('original', 'startup')) {
  $env:ICP_LADDER_QUEUE = $variant
  npm run test:ladder -- --grep '分档播放与安全停止 1080'
}
Remove-Item Env:ICP_BROWSER, Env:ICP_LADDER_DEMUX, Env:ICP_LADDER_CLOCK, Env:ICP_LADDER_TRACE
Remove-Item Env:ICP_LADDER_TIMELINE, Env:ICP_LADDER_LAST_SECONDS, Env:ICP_LADDER_QUEUE
```

报告在本地 `ICP-React/dist/reports/`，Git 忽略此目录。复测会覆盖同名报告。改界面时运行 `npm run dev`，打开[离线监控演示](http://127.0.0.1:5173/sdk/multi/index.html?demo=1)。完成一个阶段就更新本页的当前落点与[验证记录](validation.md)。

## 新会话可直接发送

> 继续 ICP React 重构。先读工作区 AGENTS.md 和 docs/handoff.md，检查 git status，保留当前未提交及未跟踪文件。复核最新的受保护组和失败报告，继续多路瓶颈与长稳排查，按交接计划补业务验收。只在 ICP-React 开发，保持原 SDK、服务器、MSP 及上级交付契约不变。自行完成本地测试，更新交接和验证记录。
