# ICP React 开发交接与计划

更新于 2026-12-21。继续开发时先读 [AGENTS.md](../AGENTS.md) 和本页，再按任务打开相应源码及[验证记录](validation.md)。无需从还原脚本或全部聊天记录重新开始。

## 当前落点

**多窗口调试演示已可重复录制。** [手动登录页](http://127.0.0.1:5173/sdk/multi/index.html)与[一路演示](http://127.0.0.1:5173/sdk/multi/index.html?demo=1)均使用锁定运行文件。按[录制方法](demo-quick-start.md#录制一份操作演示)可生成约 70 秒的中文标注 WebM 和 8 张 PNG，演示到单路停止、整墙释放、挂断点呼、离开会议和登出。「4×4」只切布局，「补满 16 路演示」才向空位发起模拟请求。开发 Chrome 与打包 Chrome、Firefox 各通过 38 项，[录像验证](validation.md#多窗口离线操作录像)仅覆盖离线样例。

**共享中间画布重置后，按原播放器的时机恢复缩放设置。** 独立版 `candidate-0a180a7d97ec84d93cec`，常速组合 `media-993066e210e9d8c3991e`。两浏览器的 37 组像素和释放对照均通过。Chrome 复现重置后质量属性回到默认值，Firefox 没有原生支持。见[验证记录](validation.md#共享缩放画布重置与恢复)和[复测命令](build-contract.md#共享缩放画布重置与恢复)。此前独立显示尾部读回异常的成因仍待查。

**免插件上行在首包里挂断时，麦克风、零音、文件和视频保活都会退出旧一轮发送。** 见 `8bd7b40` 的[复测记录](validation.md#上行首包内停止和保活重开)和[构建命令](build-contract.md#上行首包内停止和保活重开)。该轮独立候选 `candidate-7d589c1af7c0eed8e5de`，常速组合 `media-5b436775ecdf07b5f3fb`，相对下面的摄像头批次只有播放器内容变化。Chrome、Firefox 均复现旧组夹入 319 个采样且停止后仍留一个静音定时器，修复组均为 0。真实内联 WASM 黑帧停止后剩余三包不再交付，随后仍能发语音和下一帧视频。另各完成 24 次模拟开停，静置 30 秒无在用 Worker。这些结果仅覆盖本机。默认开发站点、交付包、MSP 和上级保持原有接入方式。

**多窗口 Demo 可沿旧版菜单直接操作。** 进入[手动调试页](http://127.0.0.1:5173/sdk/multi/index.html)，按「离线登录 → 查询摄像头 → 园区大道 → 开始监控」操作。蓝色编号只标下一步，执行栏分开显示受理、接通和首绘。「定位画面」与「回到窗口 N」只移动焦点。开发 Chrome、打包 Chrome 和 Firefox 各通过 38 项。[操作说明](demo-quick-start.md)和[验证记录](validation.md#手动监控步骤与播放进度)含键盘、短屏和旧版本入口的边界。

**新增独立 SDK 页端 64 MiB 对照，默认版本保持原样。** 在 512 MiB 编解码复编组基础上增加 `--page-codec-64`，独立目录 `candidate-2c26e6067a18d596a7dd`。Chrome 12 轮预热对照里，复用后静置 5 秒私有提交为 786～791 / 338～344 MiB，工作集重叠。两浏览器各 18 项独立 SDK、28 项打包链用例通过，包含各 24 次交替开停及静置 30 秒。另在 PCM 回调内触发堆增长，确认旧堆视图已失效、传出数据仍完整。详见[命令](build-contract.md#页端预热增长与真实打包链的本地回放)与[观测边界](validation.md#页端预热与内存增长)。未切换默认播放器、预览和正式包，不能把页端差值乘以 16。

**免插件 SDK 的摄像头挂断与同一采集器重开已进入隔离候选。** 独立版 `candidate-8c754ba05a2de663dda5`、逐路版 `candidate-0adcc297e5b8d8d2b215`、常速组合 `media-75029c25c03ac459aaad`、弱音实验 `media-3e3bd7f271e83615552f` 与 `ae14415` 各自比较只改播放器。原设备、服务器、MSP、上级入口和正式包未切换。[两浏览器摄像头测量](validation.md#摄像头上行与同一采集器重开)含合成视频、异步等待、首包挂断、保活与重开。日常 Demo 继续用锁定运行文件，需观察改件时单独预览常速组合。

**页端编解码器新增两项非默认复编实验。** 仅上行用 `--camera`，上行加页端解码用 `--page-codec`。双浏览器各验证了 16 轮编码与 32 轮解码，旧逻辑同工具链计量样本在两个独立实验中分别到约 170.9 MiB、49.2 MiB。对应修复组全部归还测试输入后回到各自的 144 字节初值。这是分配器在用空间，不是整机内存或现场结论。默认候选与本地 4378 仍使用原内联 WASM。如需复现先看[命令和缓存](build-contract.md#页端原生编解码实验)及[结果和边界](validation.md#页端原生编解码实验)。

**16 路显示仍有一次未解释的读回失败。** [初次反例和六次对照](validation.md#十六路同步显示的读回)要与真实 16 路解码分开。复跑前查看[独立显示的资源保护](build-contract.md#十六路独立显示的资源保护)。用户排除真实环境和 32 GB 设备，持续保留完整 16 路与八小时组的原门槛。

### 前一批进展

**多窗口免插件候选已修复等待设备期间的主动挂断。** [结果与反例](validation.md#等待中挂断与同号重开)包括两浏览器 20 个等待场景、12 个失败与重入场景、每浏览器 60 次交替开停和同页静置 60 秒。另测 16 个监控窗口同时撤销和同号重开，使用线程替身，未运行完整 16 路解码。独立候选 `efe9a0abdbd352de126c`，逐路版 `f44b4253ce8eaee8da4b`，常速组合 `media-6d277b853a5cc1e6e69e`。相对 `7274a88` 只修改页端。按[命令](build-contract.md#等待中挂断与同号重开)复测。原有站点、插件、服务器、MSP 和正式入口未切换。

**连续弱音提速只保留为本机静音实验。** [双浏览器 16 次长组](validation.md#连续弱音的恢复实验)在第 1 秒阻塞 1.2 秒，24 秒时普通组合末包为 1237～1286 ms，实验组为 165～191 ms。实验组持续回到 200 ms 以下要到第 17.92～21.20 秒，六秒时仍可能落后约一秒。200 Hz 弱正弦的升调反例已加保护，不能代表通话听感。独立 SDK、旧运行文件、正式入口与日常预览均不开此选项。按[复测说明](build-contract.md#连续弱音的恢复实验)生成 `call-recovery.html`，点定位按钮后可逐包查看。

**多窗口离线页新增「操作指引」。** 选步骤只移动到相应区域，登录、查询、开流、挂断仍需本人点按钮。独立 UMP 顶部提示可另开多窗口 SDK。见[使用方法](demo-quick-start.md)与[三套界面回归](validation.md#多窗口操作指引)。开发服务另修了分段写入造成的空模块缓存。确认页面可用时要看到登录或初始监控，不能只看 HTTP 状态。

本地有完整对照报告时，在 `ICP-React` 执行 `npm run report:call-timing`，打开 `dist/reports/call-timing.html`。先看「主线程阻塞 · 有静音」的末包，再切到「主线程阻塞 · 连续弱音」检查未提交的等待。生成物不入库，复测需按[构建规范](build-contract.md#视频点呼下行计时)先采样。生成原图时的工程检查包含 230 项单测，浏览器与命令范围见[验证记录](validation.md#本地逐包对照图)。

**视频点呼下行计时已覆盖两款浏览器、两个版本、四种条件各两轮。** [32 组记录](validation.md#视频点呼下行计时)均保留全部弱音标记。1.2 秒主线程阻塞或送包中断后，带数字静音的样本末标在原件延迟 1258～1272 ms，组合为 128～146 ms。无静音的连续弱音阻塞后组合末标仍有 1234～1281 ms。未确认现场原因，不以删除弱音或改变上级透传换取低时差。复测按[完整命令](build-contract.md#视频点呼下行计时)分开看源、到页、待提交和设备排程。

**免插件候选已修复上级在 PCM 通知内同步挂断后的空连接异常，以及同一连接增减窗口导致跳过旧窗口、误投新窗口的问题。** [双浏览器结果](validation.md#透传中挂断与同一连接增减窗口)包括真实双 Worker 的合成点呼首包、挂断后同号入会、20 轮同页监控重开和 24 次交替开停。独立包 `0503fd7d17e23b9664b4`、逐路 `086ba99a473935e8f48c`、工作台组合 `media-5bd6a90f35e57fc521f0`，相对上轮独立版本仅页端 `ICPSDK_ALL.js` 字节变化。音频工作区和播放器仍为上一轮版本。原有 SDK、上级、MSP、插件和正式环境未切换。

**免插件候选减少了 PCM 临时数组和结束回调持有的引用。** 独立包在 `6ee4da5` 的基础上只改变播放器，原件、普通站点和插件保持原样。[模拟一分钟](validation.md#pcm-工作区与设备暂停恢复)内 1500 个播放块借用 1 个浮点工作区。设备无收包暂停后重建静音计数，Chrome、Firefox 各做了 3 个版本 × 3 轮。两款浏览器分别完成 24 次监控、视频电话与会议交替开停，静置 30 秒无新增。中文、英文中断送包后仍分别有 148～156、556～578 ms 尾差，未测真实点呼延迟。

**16 路显示已按批拆分。** [三轮对照](validation.md#16-路独立显示的逐批间隔)每组只测 10 秒。18 组最长间隔的起点都在首秒内，首秒后仍会有整批同步工作超过 40 ms。保留 `--no-surface`，不按浏览器名称强制改画质。这里没有运行完整 16 路解码。

### 调试台上手

**已补设备回到原窗口与满屏提示。** 在多窗口离线免插件模式，点已接通的设备直接定位画面，点新设备再优先选空位。手填目标与画面不同会提示实际停止对象，原版、插件和 UMP 的选空位规则不变。[新一轮验证](validation.md#设备目录定位与满屏释放)在开发 Chrome 和打包 Chrome、Firefox 各通过 36 项。比较真实页端和解码器要到[本机媒体模拟器](demo-quick-start.md#比较原件和免插件-sdk-候选)切到打包产物链。

**React 调试台已恢复旧版 Multi-Window 的操作顺序。** 从 `c44d7c6` 继续，远端没有新增提交。首次使用看[操作指南](demo-quick-start.md)。[手动入口](http://127.0.0.1:5173/sdk/multi/index.html)默认选中统一登录，保留模拟号，依次点离线登录、查询摄像头、园区大道、开始监控。也可以[自动运行一路](http://127.0.0.1:5173/sdk/multi/index.html?demo=1)。四画面可直接补满 16 路，电话和会议有独立的挂断与离会按钮。独立 UMP 和插件仍是四个普通窗口。

接口目录沿用 10 个旧分组、209 条脱敏记录，按实际方法发送。输出按完整样例 ID 和本地操作号匹配，独立于事件时间线。工作台批次 207 项单测，开发 Chrome、打包 Chrome 和 Firefox 各通过 35 项。两浏览器的 16 格校准各采样 45 秒，无 ≥500 ms 绘制间隔。详见[本轮验证](validation.md#旧版多窗口操作与-react-调试台)。本轮界面调整没有更换 SDK 或播放器，回退可单独恢复之前的 React 站点，不覆盖旧接入目录。

### 前轮独立 SDK 与六项进度

**六项开发均有可复测结果，整体验收仍未完成。** 本轮从 `66167c1` 继续，抓取 `origin/main` 未见新增上游变化。按当前要求排除真实环境和 32 GB 测机，未执行完整 16 路或八小时任务。改动集中在免插件 SDK 和自动化。Demo 供第三方和开发者调试、展示业务与查看事件。多窗口 .090 候选可在无 React 的上级页面加载。日常 Demo 与正式入口继续使用锁定版，插件、MSP、服务器和上级接口未迁移。复测先看[独立构建](build-contract.md#独立-sdk-与工作台组合)和[本轮记录](validation.md#页端解码器释放与长周期语音)。

| 本轮计划 | 已落地 | 仍需核验 |
| --- | --- | --- |
| 1 · 拆解播放器与核心 | 独立构建仍为六个改件。抽出页端 WASM 回调、原生解码退出和 DOM 生命周期，保持原初始化与恢复顺序 | 依赖锁定原件和内联 WASM，原生分配尚未逐项计量。缺完整源码到产物映射和配套单窗口材料 |
| 2 · 音频 | 500 ms 以上积压增加受限长周期重叠。中英文 160 点弱尾包均已排入，透传字节一致 | 暂停 1.2 秒的英文提示音仍有约 0.55 秒排程时差。待测可懂度和端到端延迟 |
| 3 · 多路视频 | 由 Worker 解码的通道免建闲置页端解码器。16 路 112、115 归还与同屏重开另测，保留 `--no-surface` | 显示吞吐有波动。尚无完整 16 路 RTP 和解码结论 |
| 4 · 会议与点呼 | 两浏览器各交替开停 24 次，含 12 次提前挂断，30 秒后线程及轮询归零。另测纯语音同页 99 次，回调编号由 294 减为 3 | 工作集不保证回到初值，保留 Firefox 历史反例。长稳与现场崩溃原因未闭合 |
| 5 · 业务与 Demo | 空白宿主 12 项业务增加同号重复请求、逆序成功和重复失败回执。Demo 继续展示参数、事件、会议成员与清理入口 | 真实拒绝、重连、退会与消息送达仍需获准环境 |
| 6 · 自动化与交付 | 校验 314 项签名，203 项单测通过。新增 `verify:upstream`、页端解码器计数和开停后的日志节点校准 | 当前无完整备份索引。缺真实交付清单及正式包对照，未发布或替换旧入口 |

**现场为 32 GB 电脑，16 路同时监控是常用场景。** 本机可见 16347 MiB。完整链短测与 Chromium 1080p 八小时组预检的可提交余量分别为 6044 / 6050 MiB，均低于 10240 MiB，未启动。16 格校准、16 路待绘释放、16 个播放器显示与 16 路完整媒体链分别记录。

### 前轮基线与评估报告映射

前轮[六文件候选](build-contract.md#rtp-组帧候选)为多窗口 .090，采集与转移加 64 MiB RTP 组帧复编，`--capture --transfer --wasm=rtp`。本轮在此基础上增加 `--surface --speech --flow`。初始内存是每路解码器的设置，页面共享模块仍为旧件。下表对应[评估报告复核](refactor-review.md)的阶段编号，与本轮六项任务分开。

| 报告阶段 | 当前状态 |
| --- | --- |
| 0 · 基线 | 本机三套组合已入库，15 份表按入口核对。外仓重新登记不适用于当前快照 |
| 1 · 协议和桥接 | 已有协议检查、建链代次、换权、停流、同号复用保护。原经典脚本和共享线程仍在使用 |
| 2 · 播放器 | 已抽出播放队列、录音时长与分包、设备生命周期和软件帧复制。仍以锁定播放器为底，完整播放器源码和构建映射尚未闭合 |
| 3 · 性能和资源 | 单线程 Worker 已可从源码复编。两浏览器通过短时编解码、增长、降级与 24 组内存对照。长稳与现场音频延迟、Firefox 偶发残留、真实崩溃需继续定位。收包暂停与主线程阻塞时已对照排程和缺音，尚需同时解决延迟和语音完整度 |
| 4 · 正式交付 | 未切换。插件、旧 Demo、UMP 和正常预览保持原件。缺完整单窗口、真实上级包和经核准的 MSP 环境 |

[停麦重开](validation.md#2026-12-19-语音换权停麦与本机回环)两浏览器均复现首包夹带上代 159 个采样，候选为零。已恢复[软件降级画面](video-monitor.md#26-解码器仍在出帧为什么画面会定住)，同一 RTP 连接可先走 WebCodecs 软件档再用原 128 进入 WASM。四路 WebCodecs 的复编 512/64 对照，Chromium 浏览器进程私有提交峰值 4135/2235 MiB，工作集 1080/1017 MiB，每路实绘 25.24/25.12 fps。仅为本机 20 秒短测，纯软解和 Firefox 四路仍有吞吐差距。

早期 `npm run check` 单测由 163 项增至 177 项，最新结果见[验证记录](validation.md#待绘撤销与断档恢复)。早期采用 `--capture --transfer --wasm=rtp` 的[组合回归](validation.md#十六画面离线校准)，两浏览器各 19 项媒体、29 项工作台通过。每款浏览器交替开停 24 次，含预热 50 个 Worker 均退出，观察 30 秒无新增。16 格离线校准 640 × 360、15 fps 各 30 秒均无 ≥500 ms 绘制停顿。完整链 16 路仍受本机提交余量限制，不能据此认定现场 16 路已通过。Firefox 历史失败和[确认退出反例](validation.md#未开始解码就挂断)仍需保留。

[持续音回环](validation.md#持续音与阻塞恢复)已发现六文件候选的取舍。暂停 1200 ms 后，下一次起音从源到排程约 368～423 ms，但少播 930～940 ms 有效音。[保音对照](validation.md#保音对照)在相同输入下有效音窗未减少，第三次起音延迟约 1 秒，第六次降至 187～246 ms。仅在测试响应启用，不能用 130 ms 排程上限承诺通话延迟。语音完整度与实际输出延迟须同时检查。对照方法见[学习笔记第 30 节](video-monitor.md#30-语音排程提前量变小讲话会不会少一段)。

### 前期对照与已知差异

多窗口 .090 [采集保护与设备切换](build-contract.md#采集保护与设备切换)已加入独立 `--capture` 组合。挂断或换流时撤销旧监听，清理尚在等待设备、编码模块、录音工作线程和文件的异步结果。两浏览器均有原版及候选的[采集重放和正常上行记录](validation.md#2026-12-19-采集挂断和设备切换)。测试只使用合成音视频，真实硬件和 MSP 仍待联调。

[四路校时对照](validation.md#2026-12-19-同页四路校时后两种停流策略)已完成立即终止和确认退出两组。每组 4 轮，每轮播放 180 秒、停后自然等待 60 秒。两组最后冷却后的最大渲染进程私有提交均约 791 MiB，仍需区分预热、播放缓存和长期残留。

早期组合验证使用多窗口 .090。建链已在[本地清理](../ICP-React/src/runtime/media/opening-release.ts)覆盖断线、同号覆盖和换页。Firefox 的未初始化异常退出在旧候选复现，更新后连续 12 轮通过。组合与独占输出转移各在 Chromium 和 Firefox 跑完 10 项媒体测试。新选项和退回方法见[组合验证](build-contract.md#只在组合内转移解码输出)。独占转移没有进入默认站点。

[校时前后](validation.md#2026-12-19-四路合成源时钟与绘制停顿)已区分模拟时钟漂移、到页和实际绘制。Chromium 同页四轮 180 秒播放和 60 秒冷却，四路绘制约 25 fps，未重现大于等于 500 ms 的停顿，全部 72758 张已收帧归还，停后私有提交仍高于启动。Firefox 原尺寸绘制耗时突出，移到解码线程导致积压和四次停止超时，不纳入候选。PCMU、PCMA 与 AMR 的开头和重建对照详见[上游差异](upstream-sync.md#2026-12-19-提前直送音频的隔离复核)。`ready` 仍只在测试响应中使用。

Demo 首页将离线监控演示放到首屏，三个入口仍独立。工作台新增离线监控墙放大、单画面直切、窄屏分区导航与本页接通位置。原版联调、活动轮巡不显示放大入口。相同页面内切换视图保持宿主、画布、请求和回执历史，详见[使用说明](../ICP-React/README.md)。

组合候选已可独立构建，见[演示与回退](build-contract.md#组合验证本地建链与停流)。`build:bridge` 和 `verify:bridge` 校验四份多窗口文件，`test:bridge` 验证真实页面响应，`test:stop` 单独测停止进度。两浏览器各 24 次业务循环都回收 50 只专用线程，38 只确认清理，12 只未初始化直接终止。初期使用原模拟器时钟的四路 WebCodecs 同页各 4 轮，两个条件下所有到页帧已归还，私有提交未回到冷启动值，有绘制间隔超 500 ms。详见[验证记录](validation.md)。常规站点继续原版。

已复核用户提供的[免插件重构规划](refactor-review.md)。推荐由 ICP-React 统一维护新实现，保留旧入口和发布链，按三套组合的实际消息能力分别验收。`npm run check` 已包含三套版本、15 个消息表和关键收发分支的静态检查。外仓的 132/133、未入库和 321 行待提交结论不适用于本次锁定组合。

非插件 SDK 重构已开始以旁路模块迭代，插件和只读还原目录继续锁定不变。PCM 环形队列覆盖固定容量、旧音频丢弃、重叠裁切和迟到数据保护，新增的 Web Audio 调度候选限制前方排程并释放 BufferSource，当时加上协议、播放器与停止保护共 104 项单元测试通过。针对当前锁定的 Worker/WASM 哈希组合，Chromium 与 Firefox 的合成 PCMU 探针确认回调第三字段是 `cid`，不能当作 `pts`。相邻源文件与打包文件的构建映射仍未完全闭合。已在独立多窗口播放器候选接入真实 Web Audio，两浏览器的 PCMU/PCMA 纯音频和音视频下行对照确认，2 秒合成突发后本地待播约从 2 秒限制到 350 ms 以内，播放器透传保持完整。单次 WASM 回调栈的约 1,618 万字符在候选中缩短到不足 1,000。不是现场通话或崩溃结论。使用 `build:media`、`verify:media`、`test:audio`、`test:candidate` 复测，常规站点继续原版。

离线预览后台释放已补齐。隐藏时关闭编码器、解码器、待绘帧并释放画布，恢复从关键帧重建。Chrome 与 Firefox 各通过四路五轮受控可见性测试，没有重复的 SDK 请求。正式 SDK 页的资源仍由原运行时管理。详见[验证记录](validation.md)。

本轮在 Chromium 对原打包链完成四路 1080p H.264 连播 180 秒和停流 60 秒观察，工作集从峰值约 1,326 MiB 回落至约 795 MiB，停流后线程归零且画面不再增加。私有字节合计仍有 1,230 MiB，高于启动前 227 MiB，后续同页四轮数据见上方。Firefox 162 六轮会议、视频电话和监控循环中，原链建链中提前挂断仍会留下两个 Worker，旁路保护组首次释放后归零。完整参数与条件见[验证记录](validation.md)。

Chromium 159 与 Firefox 162 各通过 27 项工作台回归。两浏览器各通过 5 项媒体短测，包含直连、打包 WebCodecs、打包 WASM、打包双路和锁定 WASM 音频回调探针，原链停止后媒体 Worker 均归零。

免插件全链路复核确认旧音频队列无界且多次复制，当前锁定的 Chromium/Firefox 运行组合通过合成包探针确认回调第三字段为 `cid`，不是可用音频时间戳。隔离调度候选已在原播放器加载，尚未做真机通话。原释放函数发出 `CMD_STOP` 后立即终止 Worker，Firefox 复现未执行清理末尾，候选已接入私有端口确认。按每路创建 Worker 数评估内存收益时须同时保持 `cid` 隔离和单路错误恢复。更多判断、收益与兼容边界见[视频学习笔记第 17 节](video-monitor.md#17-免插件整体链路中值得先改的内部逻辑)。

已补齐九路交错缩放、同帧 RGB、12 轮交替开停与停后 60 秒观察。Firefox 中间组两次超时失败，Chrome 直接组像素不同，均保留原默认路径。详见[验证记录](validation.md)和[独立复测参数](../ICP-React/src/runtime/media/README.md)。

已在 `e106fe6` 的基础上再接收 7 个上游提交至 `687af2e`，涉及音频积压、通知保护、渲染、WASM 说明及翻译超时。先看[上游对照](upstream-sync.md)。免插件工作台支持独立 1 至 16 路轮巡和整组释放复用。严格原树校验与初始备份有 15 个已核对的上游文件差异，原版站点锁定文件不变。不要重新导入或提交本地 MSP 文件。

**首页、工作台和离线媒体重构持续推进。插件版本保持旧运行时，免插件候选改造仅在 ICP-React 下分阶段进行。** 当前尚未替换旧脚本，也未确定现场崩溃和语音延迟根因。

- 开发在 [ICP-React/](../ICP-React/)，与只读的 `eSDK_JS/` 同级。分支 `main`，React 初始基线为 `aa38235`，同级 MSP 工程在 `5698a4b` 导入。调试台、隔离实验源码和配套文档随仓库管理。换会话先看 `git status --short --branch` 和 `git log -3 --oneline`，保留本地未提交及未跟踪文件。原始测试报告、浏览器轨迹及截图保存在本机，另行复测前请保留需要的证据。
- 产品目标是同一工程管理 React Demo、接口适配和媒体运行材料。服务器与 MSP 双向字段、缺省、时序、错误码、上级接入、回调和原交付路径保持不变。保留三套不同的 SDK 组合，避免按版本号合并。兼容边界见[构建规范](build-contract.md)。
- 使用本地脱敏样例，不重新导入原始聊天附件、凭据及抓包。**原免插件 Worker 可能将含口令的登录参数交给内置日志服务**，新页面只对自身日志脱敏。继续使用离线仿真，真实联调需先核实日志去向和测试环境。不要执行原发布、上传或还原脚本。

## 现状与入口

| 事项 | 已有结果 | 继续时看哪里 |
| --- | --- | --- |
| 调试台 | 首页可直达离线演示。工作台左侧搜设备或接口，中间选业务、编辑并执行，右侧查回执和事件。1、4、16 画面支持切换，隐藏的离线测试源主动释放。视频电话和入会可单路演练，语音点呼与挂断、加入与退出组呼、短信、查音量和位置订阅与取消有独立快捷表单和 JSON 草稿 | [使用说明](../ICP-React/README.md)、[工作台](../ICP-React/src/pages/workbench/index.tsx)、[会话](../ICP-React/src/session/index.ts) |
| 接口与兼容 | 10 组脱敏数据，209 条样例，208 个不同调用名，207 个在锁定的 SDK 中有原型声明。另有 55 个无样例方法，含内部工具。不能按数量宣称全部业务已迁移 | [接口盘点](../ICP-React/build/api-coverage.ts)、[原线程离线契约](../ICP-React/tests/unit/worker-transport.test.ts)、[架构](architecture.md) |
| 提前挂断 | Chrome 156 和 Firefox 162 均复现。播放器登记前请求本地关闭，三类业务各剩 2 个专用 Worker。隔离实验中均归零。普通出图后挂断两组均归零 | [实验函数](../ICP-React/src/runtime/media/opening-release.ts)、[模拟业务](../ICP-React/tests/e2e/call-probe.ts)、[对照测试](../ICP-React/tests/e2e/media-flow.spec.ts) |
| 帧释放 | 115 入队后绘制前断开，原版收到 1 张帧，关闭 0 张。两浏览器保护组均关闭 1 张。原组、组合组各 8 轮，含监控、点呼和会议。Firefox 仅保护建链时仍曾漏关帧 | [帧归还](../ICP-React/src/runtime/media/frame-owner.ts)、[隔离响应](../ICP-React/tests/e2e/media-fixture.ts) |
| 多路与内存 | Chrome 九路 1080p 校正时基后，保护与轻量组播放时私有提交约 7062 和 2264 MiB。纯合成视频禁用解码 Worker 的 WASM 后，Chrome 两档分辨率跑到 24 路，Firefox 720p 跑到 24 路，1080p 跑到 16 路。均有卡顿，36 路未启动 | [分档测试](../ICP-React/tests/e2e/stream-ladder.ts)、[验证记录](validation.md)、[视频学习笔记](video-monitor.md) |
| 九路分段 | Chrome 解码队列峰值 51 帧，缩短队列会拉长部分绘制间隔。Firefox 原水位峰值仅 1 到 2 帧，发送确认实验出现吞吐下降或超时。保留原调度、水位和消费方式 | [线程采样](../ICP-React/tests/e2e/decode-probe.ts)、[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)、[实验参数](../ICP-React/src/runtime/media/README.md) |
| 音频播放候选 | 原队列会拼接历史 PCM 且没有时长上限，`pts` 未进入播放调度。环形队列、显式时钟展开和 Web Audio 调度已完成合成单测和浏览器隔离对照，锁定 PCMU 的第三字段是 `cid`，呼叫延迟根因未证实 | [音频链路](video-monitor.md#16-怎样定位语音播放积压)、[候选缓冲](../ICP-React/src/runtime/media/pcm-ring-buffer.ts)、[时钟展开](../ICP-React/src/runtime/media/media-timestamp.ts)、[验证记录](validation.md) |
| 交付缺口 | 缺少实际下发的正式包、单窗口配套材料和上级接入验收。未完成 `explore_one`、真机 MSP、真实会议与视频电话验收 | [构建与交付规范](build-contract.md) |

## 下一步按顺序推进

**当前只推进本地任务。** 逐批对照、设备暂停、透传中同步挂断及单路点呼分段计时已完成。复测用 `sdk-wall-*.json` 的 `timeline` 和 `steady` 区分首秒唤醒与持续同步工作，用 `pcm-call-*.json` 区分挂断后应跳过的播放与下一代正常入队。用 `call-timing-*.json` 检查标记是否齐全及阻塞后末标时差，不能单看排程峰值。下面涉及 32 GB、完整 16 路、八小时及实机的步骤暂存，待用户恢复该范围后再运行。原内存保护不变。

在系统有足够余量时，用 `npm run test:wall16 -- --sdk` 对应上文全部改件。Firefox 可按[构建规范](build-contract.md#独立-sdk-与工作台组合)对照逐路画布。完成短测后按浏览器与分辨率分别开启八小时测试。以下早期对照继续保留，普通 `test:wall16` 不含新三项。音频可用 `npm run test:sdk -- --grep '语音提示'` 重放中英文包内样本。后续用获准的脱敏对话与声卡听测核对可懂度。

1. **P0 在有足够余量的 32 GB 环境按[组合分档](build-contract.md#十六路组合压测)补齐完整 16 路。** 本机 16 GiB 触发提交余量保护。候选构建后执行 `npm run test:wall16`，对照加 `-- --wasm=64`，退出码 2 表示未采全。使用相同浏览器、硬件、流规格和时钟交错对照 `--wasm=64` 与 `--wasm=rtp`，保留各档原始停顿、关闭和等待回落的数据。继续查长时间回落与崩溃。已完成四路 1080p 合成 H.264 连播 180 秒和停流 60 秒观察，停流后线程归零、帧数停止，工作集有明显回落，但私有字节合计仍高于初值。两种停止条件各四轮已完成。下一轮用同一合成时钟与确认策略交错复测复编 512 和 64，先做四路多轮开停和同页自然回落，再按架构的长稳与内存预算推进。该测量不能替代现场浏览器崩溃时间与诊断记录，避免强行制造内存耗尽。
2. **P0 继续定位多路瓶颈和停止顺序。** 已按本路 115 序号追到关闭和 131 返回。Firefox 九路 30 秒启动限流降低交付等待，最慢绘制无提升。帧尾至组帧的差额可由入口保护解释。已分离原图绘制与缩放，后续优先检查维持画质的页面绘制路径、合成和硬件差异，不将颜色转换移到解码线程。确认清理后再终止的隔离候选见[停止对照](validation.md#2026-12-19-停止确认与四路反复播放)。保留原调度、水位、页面回调和旧兼容回退。软件档和二次降级已做本机受控回归。继续追踪 Firefox 早挂断后已确认但调试接口仍列出线程的窗口，补真实丢包、截图、录像、媒体透传和多消费者场景。
3. **P0 音频队列与采集。** 已在真实浏览器的隔离候选中接入原 MspPlayer，保持原 40 ms 块、20 ms 定时器、设备和音量入口。已核对启动与解码重建时首句保留、AMR，采集器迟到、停麦和组呼换权已有回归。本机已覆盖主线程忙、到包突发、连续音调与合成底噪。后续用脱敏真人讲话检查弱音和辅音、极端积压及设备暂停恢复，再核对真实声卡及网络。第三字段不得当成音频时钟，独立 UMP 和内嵌组合仍需单独验收。
4. **P1 继续业务迁移。** 已补语音挂断、退出组呼、查询音量、位置订阅与取消等离线表单和参数边界，后续用脱敏验收材料核对真实点呼和会议的拒绝条件、重连、退会及多标签语义，核对语音通话状态、组呼退出、消息送达及设备和 GIS 的实际事件。真实授权前不碰账号或内置日志通道。继续保留三个独立入口和稳定播放容器。
5. **交付前核验。** 需要真实上级交付清单、单窗口成套材料、目标浏览器设备与获准的联调环境。实验不会自动进入原 SDK。保留旧交付整套文件作为回退基线，新增站点可以独立撤下。

## 最短复现

在本机 PowerShell 执行。已有依赖可直接启动，浏览器测试应串行运行。更完整的参数和结果见[验证记录](validation.md)。

```powershell
# 查看未提交内容和工程位置
Set-Location -LiteralPath 'F:\工作\ICP'
git status --short
Set-Location -LiteralPath '.\ICP-React'

# 本地检查与构建。下面的上游样本检查只读同级旧树，有独立还原索引时另用 npm run verify:original
npm run verify:upstream
npm run check
npm run build
npm run verify:demo

# 独立 SDK 不依赖上方 Demo 产物。候选要求本机已按构建规范准备 RTP 复编缓存
npm run build:sdk -- --original
npm run verify:sdk -- --original
npm run test:sdk -- --original
npm run build:sdk
npm run verify:sdk
npm run test:sdk
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
npm run build:bridge -- @options
npm run verify:bridge -- @options
npm run test:bridge -- @options
npm run test:bridge-ui -- @options
npm run test:bridge-cycles -- @options
npm run test:bridge-stability -- @options

# 工作台验证与交替开停
npm run test:e2e
npm run test:firefox
$env:ICP_CALL_ROUNDS = '8'
$env:ICP_BROWSER = 'chrome'
npm run test:calls
$env:ICP_BROWSER = 'firefox'
npm run test:calls
Remove-Item Env:ICP_CALL_ROUNDS, Env:ICP_BROWSER

# 复编缓存与 32 GB 测机的完整链分档另见构建规范。先独立校验，再运行浏览器套件
npm run verify:wasm -- --rtp
npm run build:bridge -- --capture --transfer --wasm=rtp
npm run verify:bridge -- --capture --transfer --wasm=rtp
npm run test:bridge-ui -- --capture --transfer --wasm=rtp
npm run test:bridge -- --capture --transfer --wasm=rtp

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

> 继续 ICP React 重构。先读工作区 AGENTS.md 和 docs/handoff.md，检查 git status，保留当前未提交及未跟踪文件。优先优化免插件 SDK，Demo 只展示功能、调用和调试。分开复核独立 SDK、16 路合成显示和资源释放数据，暂不进入真实环境、32 GB 测机、完整 16 路和八小时验证。只在 ICP-React 开发，保持原 SDK、服务器、MSP 及上级交付契约不变。自行完成本地测试，更新交接和验证记录。
