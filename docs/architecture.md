# ICP React 工程架构决策

2026-12-23 · 免插件 SDK 和调试工具 · [独立工程使用说明](../ICP-React/README.md)

**免插件 SDK 后续以 `ICP-React/` 为维护入口，`eSDK_JS/` 为兼容基线。** 旧工程平时只读，2026-12-21 按授权[补齐五份代码并重建播放器](upstream-sync.md#2026-12-21-补齐多窗口兼容基线)。React 负责编排调试页面，SDK 负责业务、通信和媒体。插件模式继续使用原 SDK，上级应用按原路径加载文件，无需安装 React、npm 或更改调用方式。

### 完整 SDK 源码化的含义

**第一阶段已经实现多窗口源码组合。** 旧工程维护公共与插件代码，新工程维护免插件并生成整套运行目录。原来依赖候选脚本拼装的流程作为历史对照保留。插件 JavaScript 独立迁移、正式环境切换和默认 Demo 切换均未开始。第一阶段观察稳定且用户明确同意后再讨论第二阶段。见[实施计划](stage-one.md)。

| 维护对象 | 入口与边界 |
| --- | --- |
| 公共页端、插件、信令 | 旧树按原方式维护。版本化只读快照和顺序由 [sources.ts](../ICP-React/build/integrated/sources.ts) 管理。公共接口、回调表、Common 和 19 个共享线程源文件继续来自同一版 |
| 免插件建链 | [建链](../ICP-React/src/sdk/noplugin/page/connection.js) 按[地址](../ICP-React/src/sdk/noplugin/page/connection-target.js)、[线程事件](../ICP-React/src/sdk/noplugin/page/connection-events.js)、[开通回执](../ICP-React/src/sdk/noplugin/page/connection-open.js)分工。[connection-setup.js](../ICP-React/src/sdk/noplugin/page/connection-setup.js) 负责登记与挂载之间的所有权。共享入口按表选取一次，旧免插件正文仅参与差异核对 |
| 免插件媒体 | [rtp](../ICP-React/src/sdk/noplugin/rtp) 接收和分帧，[decoder](../ICP-React/src/sdk/noplugin/decoder) 管理解复用、解码与降级，[player](../ICP-React/src/sdk/noplugin/player) 管理采集、编码、播放和显示。[lifecycle](../ICP-React/src/sdk/noplugin/lifecycle) 与既有 TypeScript 模块管理资源和时序 |
| 构建与回退 | [compileIntegrated](../ICP-React/build/integrated/compile.ts) 编译页面、传输、解码与播放器。经典脚本按[显式顺序](../ICP-React/build/integrated/fragments.ts)共享作用域，播放器走模块依赖图。打包后保持上级原来的脚本类型和相对路径。发布与回退都以同一份清单为单位 |
| 原生编解码 | `vendor/media/sessions-v1/page64` 和 `vendor/media/sessions-v2/worker64` 两对各从 64 MiB 起步。沿用 FFmpeg 原库，[按需创建上下文](../ICP-React/src/sdk/wasm/lazy-codec.h)，[页端会话](../ICP-React/src/sdk/wasm/page-sessions.h)在同一堆内按播放器分开。[线程起播检查](../ICP-React/src/sdk/wasm/worker-start.h)在原收包统计后执行。MSP、UMP 和单窗口包保持原状 |

首版已打通多窗口的离线登录、摄像头查询、监控、事件、释放和重开。原 SDK 与独立 UMP 有各自的联调入口，已分层验证页端、共享线程与原媒体样本，仍需真实接口和设备验收。具体文件和命令见[构建与交付规范](build-contract.md)，测试边界见[验证记录](validation.md)。

### SDK 与调试台的职责

1. 第一阶段通过 [compileIntegrated](../ICP-React/build/integrated/compile.ts) 直接构建，调试台复核后使用独立 SDK 的同一批字节。只在历史候选中由 [compileMedia](../ICP-React/build/media-candidate.ts) 定位和替换旧运行脚本。两个构建都只适配已核验的多窗口 .090。
2. [独立构建](../ICP-React/build/sdk-runtime.ts)不读取 React 页面或 Demo 回执。空白宿主测试覆盖相对路径、握手、ES 模块、WASM 和渲染。业务验证可使用 Demo，媒体实现不得依赖 Demo 注册、登录回放、React 生命周期或隐藏的脚本补齐。`msp-plugin.js` 是此免插件链路的播放器文件名，外部安装的 MSP 插件仍走旧链。
3. Demo 提供可复制的调用参数、回执与事件。仅离线回放在 [dispatch-progress](../ICP-React/src/session/dispatch-progress.ts) 中按操作号保留五类最近进展，退出清空。会议成员数只取本次已接通的入会调用、同会议号且顶层 `statustype === '39'` 的列表行数。消息通知不代表送达，组呼 `ObjId` 不能替代 `cid`。真实入口保留原回调，不从离线规则推断状态。

独立构建在写出文件前比对多窗口 .090 的 314 项 `dispatch` 静态签名，包括 262 个常规方法及 52 个 `noplugin` 内部方法。独立宿主再从旧全局对象发起 12 项调用，隔离端口只负责回送合成响应。SDK 无需知道 Demo 的回放状态，也不依赖 React 卸载来释放媒体。

### 第一阶段与历史候选怎么区分

遇到回执、内存或音频问题，先对照 `sdk.json` 的 `stage` 和文件摘要。下表按实际运行入口区分，避免把历史候选的降级和确认策略套到组合版。

| 要核对的行为 | 第一阶段 `build:integrated` | 历史默认候选 `build:sdk` |
| --- | --- | --- |
| 发送视频消费确认 | [同步分发](../ICP-React/src/sdk/noplugin/page/frames.js)结束时，112 回复 130，115 先关闭帧再回复 131。即使同号重开，仍向原线程发送 | 待绘位置归还 112 时回复 130。115 关闭当前帧，不增加 131 |
| 切换解码路径 | [解码策略](../ICP-React/src/sdk/noplugin/decoder/decode-policy.js)与[页端绘制](../ICP-React/src/sdk/noplugin/page/render-channel.js)根据 132 切换渲染路径。128 请求按原连接交接解码线程 | 按候选验证过的像素格式选择 112 或 115，不依赖 132 |
| 解码线程连续故障 | [自愈](../ICP-React/src/sdk/noplugin/decoder/recovery.js)三次后再失败，页端通过 133 得知预算耗尽，每条连接可换一次解码线程。`decoder-replacement-audio` 配套的[故障交接](../ICP-React/src/sdk/noplugin/decoder/handoff.js)仅在两专用线程的原端口使用带 `phase` 的 133，正常包没有新增确认 | 没有新增的 133 收发路径 |
| 线性内存初值 | 页端内联与解码线程各自从 64 MiB 开始，按各自实例增长。页端由本页复用 | 页端仍是原内联 512 MiB。默认候选只把解码线程初值改为 64 MiB |
| 通话播放 | [CallAudio](../ICP-React/src/sdk/noplugin/lifecycle/call-audio.ts)只接管已验证的 8 kHz 单声道参数。长积压会缩短播放副本，见[延迟与漏听对照](validation.md#同轮音频回环对照) | 从原播放器候选的 `pcm-output.ts` 追踪，不混用两版的测量值 |

### 音视频数据归属

- **共享编译结果，独立处理媒体。** 同页同源同路径只共享只读的 `WebAssembly.Module`。每条视频连接自行实例化，拥有独立线性内存、函数表、输入区及视频参考状态。纯语音可以复用页端堆，[同步送包](../ICP-React/src/sdk/bridge/decoder-callbacks.ts)时临时绑定接收者。页端每个播放器各有内部编号，避免两个原 `cid` 转为同一整数后混用 AMR 预测历史。
- **时间含义分开。** [RTP 收包](../ICP-React/src/sdk/noplugin/rtp/queue.js)记录原始接收时刻，解码端按帧判断实际等待和进度。RTP 时钟与墙钟的差值保留给诊断。预览在[独立访问点](../ICP-React/src/sdk/noplugin/lifecycle/preview-access.ts)恢复，单独到达的参数集不能恢复预测帧。透传和录制沿用原内容及原交付顺序。
- **故障和挂断分开。** 仅在原路换代时保留最新 10 包、最多 200 ms 的未解码语音。主动停止、不相关的端口、普通降档和同号重开不接续。页面仅替换失败的解码器，不接管媒体内容和时钟。详见[音视频评审与验证](media-review.md)。

### 发生故障时由谁决定恢复

1. **线程之间只交换必要的状态。** 先在解码线程处理本地异常和能力降档。用尽预算或尚未收到配置就必须退出时通知页端。若模块在执行前加载失败，或已加载但在等待容器时退出，页端按当前线程对象标记，待挂载完成后使用同一次替换机会。内部已接管的异常不重复上报。主动挂断优先，并经专用端口确认。页端按线程对象与连接实例核对发送者，重开的同号通话不接收上一次退出的结果。
2. **采集与播放分别交接。** [换麦](../ICP-React/src/sdk/noplugin/player/capture/switch-microphone.js)和[换扬声器](../ICP-React/src/sdk/noplugin/player/decoder/speaker.js)先准备新设备，再按当前实例交接。浏览器授权可由用户决定等待时长。切换失败保留原设备。摄像头原生编码故障由当前采集器接管，语音和视频共用原有 WASM 编码回调，详见[回调与画幅](video-monitor.md#66-为什么切到软件编码后还要单独检查语音)。
3. **兼容回执与硬件结果分别核验。** 设备请求仍按历史时机返回，异步结果仅决定本机设备交接和首选项。监控恢复后对共享线程的状态查询最多补查一次。没有可靠答复时保留当前画面。故障处理不增加新的服务器请求或上级事件。各项例外见[缺陷处理记录](stage-one-defects.md)。
4. **同号切换按连接对象清理。** 相同来源和窗口的重复通知可复用已有连接。携带独立应答或需要换源时，完成新端口交接后再退出旧路，主动挂断始终优先。参见[两代连接的所有权](video-monitor.md#68-同一个通话号为什么会有两套线程)。
5. **绘制失败由窗口负责。** [画布管理](../ICP-React/src/sdk/noplugin/lifecycle/canvas-context.ts)在 WebGL 不可用时尝试二维绘制，按窗口管理恢复监听。临时帧用完即关闭，仍向原线程确认消费。重连探针只在有窗口完成绘制后报告首帧。参见[画布恢复与内存](video-monitor.md#67-收到消费确认为什么仍可能是黑屏)。

### 历史候选的建链与释放

下面至「一、确定的边界」保留原件和历史候选的演进记录。定位第一阶段实现时，从[源码与测试索引](stage-one.md#维护时从哪里改)进入。

**视频建链失败时谁负责释放**取决于当时哪些对象已经交出。以下分段仅用于多窗口 .090 独立候选和完整 `--flow` 组合的免插件路径。

| 阶段 | 持有者 | 失败时的本地处理 |
| --- | --- | --- |
| `buildWebsocketCon` 尚未返回 | [原建链函数的局部变量](../ICP-React/build/video-setup.ts) | 逐项终止已构造的专用 Worker，关闭已创建的通道两端，保留原同步抛错 |
| 正在等待 DOM、采集或能力探测 | [installOpeningRelease](../ICP-React/src/runtime/media/opening-release.ts) | 按连接代次取消等待，归还已有采集器与自建预览，保留原超时通知 |
| 3003 或 3006 已登记，仍在初始化或挂载 | [rollbackRegisteredVideo](../ICP-React/src/sdk/bridge/retire-link.ts) | 比较原连接、登记项与播放器身份，停止本次资源。只有表内仍为同一对象时才摘表。旧通知不再按号码清除画面 |
| 正常播放后停止或异常断线 | 原关闭、异常处理与 [retireMediaLink](../ICP-React/src/sdk/bridge/retire-link.ts) | 仍按原回调区分主动释放、异常断开与监控重建。纯采集组呼的合法空播放器不进入视频回滚 |

初始化成功后立即挂断和登记后同步失败都保留 101 的原投递顺序。RTP 收到 101 就销毁队列、停止派包并关闭 WebSocket。如果已持有数据通道但未收到解码就绪 11，[closeStartingVideoPort](../ICP-React/src/sdk/bridge/worker-stop.ts) 先保留这一个数据端口，等这一路解码器清理收尾再关闭并确认。页端的 `createVideoStopSignal` 只保存 RTP 的本次停止确认端口，不查会话表。两只线程的本地超时仍从各自投递时起计 500 毫秒，实际执行受主线程调度影响。已就绪、无通道和无私有端口的停止不等待。见[复测与回退](build-contract.md#视频建链与登记后失败)。

在播放端，[软件帧 112](../ICP-React/src/sdk/bridge/yuv-draw.ts)和 [VideoFrame 115](../ICP-React/src/sdk/bridge/video-draw.ts)共用连接的待绘位置，取消和归还按类型分开。前者按原序号回复 130，后者关闭当前句柄，不增加 131。定时任务开始后由同步绘制代码接管资源，清理不再按可复用的 `cid` 查找。音频短尾与断档补包由[每路播放队列](../ICP-React/src/sdk/audio/adaptive-output.ts)按设备时钟处理，未改变媒体通知字节或服务器时钟。见[实测与边界](validation.md#待绘撤销与断档恢复)。

### 软件帧从连接交给 WebGL

只对多窗口 .090 的独立候选和带 `--flow` 的工作台组合启用。[装配器](../ICP-React/build/yuv-upload.ts)先核对原播放器的来源分支和三处纹理上传。来源 0 仍从页端 WASM 堆复制。来源 1 来自解码线程消息 112，主线程的连接持有这块紧凑 I420 数据，播放器只在同步绘制期间读取。

[createYuvUpload](../ICP-React/src/sdk/bridge/yuv-upload.ts) 核对原渲染器、模块加载时的上传方法、尺寸和字节范围。未旋转、未开启调试保存、独占完整定长缓冲时，原 WebGL 方法直接用三个子视图提交 Y、U、V。上级替换绘制或上传方法、使用子区间、共享或可调整长度的缓冲等情况继续复制。2D 降级、硬解帧、原采集预览与上级回调都不经过这项优化。没有跨帧缓存，也不要求图形设备完成显示后再确认。

同一连接下的 [visitYuvPlayers](../ICP-React/src/sdk/bridge/yuv-draw.ts) 只调用本批开始时已登记、轮到它时仍在的播放器。前窗抛错时，先让其余有效窗口完成，再抛回首个原异常。`queueYuvDraw` 在 `finally` 中清理并按原序号回一次 130。新窗口从下一帧开始。见[软件帧绘制验证](validation.md#软件帧上传与同批绘制异常)。

### 共享缩放画布的重置和复用

多窗口 .090 的 [createVideoSurfaces](../ICP-React/src/sdk/bridge/video-surface.ts) 按输入尺寸保存同步缩放用的画布。显示目标仍独立，每个播放器只登记一个尺寸。缩放倍数大于 2 时先画中间表面，再按原变换交给窗口。直接绘制、换尺寸或停止时撤销原登记，最后一位离开才将画布宽度归零。已在同步绘制中时延至 `finally`，重入借用临时画布。

同一画布即使只重写相同宽度也会重置绘制参数。每帧按原件时机恢复平滑开关和质量，写入前后检查浏览器是否报告上下文失效。失效时不再提交给目标，保留原异常和帧归还路径。下一次画面进入时重新检查，不加轮询、监听或重连。见[浏览器重置实测](validation.md#共享缩放画布重置与恢复)，失效时序另以单测模拟。

### 上行首包内停止和保活重开

页面内的 `VideoCapture` 可以被重复使用。录音器的启动、音频保活和视频保活各自有单独的有效期。只按对象、计时器、活动标志或 WASM 地址判断，会把同一个对象的下一轮误认为上一轮还在运行。这里沿用原回调时机，在[采集器生命周期](../ICP-React/src/sdk/bridge/capture-lifecycle.ts)与[保活装配](../ICP-React/build/silent-capture.ts)内处理。

- 录音器交付时先核对本次开麦。每个完整包都由[上行 PCM 分包器](../ICP-React/src/sdk/audio/capture-pcm.ts)在原模块内申请、复制、编码和归还，随后才决定能否发送下一包或保留余量。
- 文件和零音保活共享一份按启动更新的判定。定时器登记、发送许可、文件降级和一次编码返回均可能跨过停止动作。正常首包仍立即发出，零音仍每 20 ms 触发，文件录音器沿用原解码和回退。
- 视频保活复用原 `_silentVideoSession`。模块内临时记录同步编码中的帧归属，嵌套编码在 `finally` 恢复上层记录。旧会话的分片不写序号、不发给上级、不写进新缓存。缓存回放每个分片返回后再检查。单独停视频保留基础回调给语音使用，整通挂断仍走原释放逻辑。

原始运行锁、插件、服务器、MSP、共享线程、上级签名和预览路径均不变。见[复测边界](validation.md#上行首包内停止和保活重开)。

### 摄像头上行的三种持有者

从 [VideoCapture 装配](../ICP-React/build/camera-stream.ts)看，旧采集器管设备、预览与第一组回调。原生轨道转换器另管实际的 `VideoEncoder` 或软件编码回调。无轨道处理器的浏览器改用第二个视频标签、画布和定时器。仅靠采集器表面的 `videoEncoder` 字段无法找到转换器创建的原生对象。完整候选在同一播放器模块内创建 [createCameraStreams](../ICP-React/src/sdk/bridge/camera-stream.ts)，每次输入各持有一个对象。只在同一对象仍有效时配置设备、开始画布循环或交付数据。按原 `onData` 同步交付，回调中主动挂断也会让本帧的剩余分片停止交付。

- 普通停止先使本轮输出失效，释放原生编码器、软件回调和画布。轨道的实际停止仍由原入口完成。管道正常结束或异常退出时只收当次输入。重复打开时从原构造逻辑再建可写流，避免沿用已经关闭的写端。
- 静默保活重用基础回调，按原 `_InitEncoder` 参数接管后再撤销旧视频输入。静默帧、语音和预览均不借用下一通的写端。注销时先解绑转发目标，再向负责登记的 WASM 模块交还编号。编号可复用，持有旧函数的引用不再通向整个采集器。
- 两条软件输入使用同一段 `encode` 复制和释放逻辑，临时输入按实际 I420 字节数申请。每张真实轨道帧仍沿用原 `rgbToYUV`。相同代次复用离屏画布，透明像素先清空，画布不跨采集器。旧插件、下行解码和 RTP 组包不变。

此层验证的是浏览器资源和 JS 主动申请的输入缓冲。[摄像头回归](validation.md#摄像头上行与同一采集器重开)把 C++ 编码器私有分配、线性内存长度和整机内存分开记录。

### 页端内联编解码器的独立实验

锁定播放器内联了一套 Emscripten 模块。二进制和多窗口单线程原件相同，实例和 JS 函数表相互独立。只替换下载的解码 Worker 不能解决页端全局 `ENCODER` / `DECODER` 重复初始化产生的占用。默认候选继续使用原内联模块。三种显式实验共用[装配入口](../ICP-React/build/native-camera.ts)，只在独立 SDK 内嵌配套胶水和无计量的二进制，不请求额外资源。

- `--camera` 通过 [CameraEncoder](../ICP-React/src/sdk/wasm/camera-encoder.h) 管理一份当前编码器。新实例成功后才交接，采集结束时由原回调编号核对归属，再归还函数表。回调内挂断立即禁止剩余分片，本次编码栈最后离开时才释放 FFmpeg 资源。
- `--page-codec` 在相同上行逻辑之上处理页端解码。[PageDecodeCall](../ICP-React/src/sdk/wasm/page-decoder.h) 固定本次输入正在使用的资源。上一窗口恢复时仍调用原 `InitDecoder`，当前窗口最后退出才由原消费者槽释放。按 `cid` 删除的队列单独管理，停止时尚未遇到下一个时间戳的包由队列归还。保持原页端时间戳、编解码与分片规则，不混入独占 Worker 的组帧候选。
- `--page-codec-64` 与 `--page-codec` 的语义相同，页端初值从 8192 页改为 1024 页，每页 64 KiB。构建时逐字节核对胶水和内存声明以外的二进制。增长会让旧堆视图失效，回调测试专门在 PCM 透传中触发增长并同步重入。共享页端实例只在同一文档计一次，不能用窗口数乘以 448 MiB 预测收益。
- 复编使用同一套禁用 C++ 异常捕获的编译选项。已装配的 SDK 转发器在[同步栈](../ICP-React/src/sdk/bridge/native-camera.ts)记录上级异常，等 C++ 完成本帧收尾，仍在同一次 JS 调用里抛回原对象。嵌套发送按调用栈分别处理。测试计量导出不进入实验播放器，内部注销方法也不作为上级 API。上级另行提供的预热模块沿用原能力。

前两种实验保留原 512 MiB 初始页数，三种均保留 2 GiB 上限。只核实指定输入、工具链与回调路径。未确认其它上级加载组合、真实设备、内存耗尽或真实现场崩溃原因。见[实验命令](build-contract.md#页端原生编解码实验)和[验证记录](validation.md#页端预热与内存增长)。

### 视频建链中途的本地挂断

[多窗口桥接](../ICP-React/src/sdk/bridge/media-opening.ts)按 SDK 实例隔离等待表。完整候选只在 3003 / 3006 的原处理器调用 [checkOpening](../ICP-React/src/runtime/media/opening-release.ts) 时进入可撤销阶段。页面确认原连接的身份后，等待容器、采集和解码探测期间的挂断可以先释放本路，原等待结果仍交回旧处理器。设备迟到由采集保护接管，预览按创建时的父子节点身份处理。开始构造播放器即退出可撤销阶段，正常登记后交还原有的本地关闭流程。没有改服务器请求、上级签名、重连、纯语音空播放器或 DOM 超时通知。见[第 47 节](video-monitor.md#47-等待设备时挂断谁来收走还没登记的播放器资源)。

### 页端播放器持有的资源

多窗口 .090 有两条解码路径。纯语音可在页面共享的内联 WASM 处理 G.711。音视频通道通过解码 Worker 回送 112、114 和 115，两者使用不同模块。更换 Worker 的单线程复编件不会改变页端内联模块。

- [共享回调](../ICP-React/src/sdk/bridge/decoder-callbacks.ts)按模块持有三枚函数表编号，保持原 `pA`、`wI` 的选择和恢复顺序。每次 `_InitDecoder` 成功才换消费者，原回调仍同步借读堆内数据。绝不将这些登记号退给采集池。透传中挂断后，旧调用只做必要的 RTP 内存归还。
- [页端解码器](../ICP-React/src/sdk/bridge/page-decoder.ts)先按对象身份标记退出，再等待浏览器排空。过期能力查询、输出和错误恢复不能重建该路，未配置的早停也适用。上级仍同步收到原 `onStop`，退出过程中出现的首个同步异常原样抛出。`audioDecodedInWorker` 为真时不再配置页端原生解码器，画布选择和回传给 Worker 的模式保持原值。
- [播放器视图](../ICP-React/src/sdk/bridge/player-view.ts)独立持有提示定时器和画布监听。SDK 节点按独立标记区分所属实例，允许上级在停止回调中重用容器。逐路画布也在退出时归还像素。
- [长周期匹配](../ICP-React/src/sdk/audio/long-period.ts)只在积压至少 500 ms 时为播放副本补充候选。设备状态切换、持续缺包或停止都会断开历史，录音、业务透传和采集上行均不读缩短后的副本。原理和观察方法见[视频学习笔记第 39～41 节](video-monitor.md#39-关掉-audiocontext-后为什么还能找到旧播放器)。

[连续弱音速率实验](video-monitor.md#46-已经保留所有弱音包为什么还是不能直接启用提速)只由完整组合显式编入。独立 SDK 不提供此选项，预览站点拒绝开启。整块的输入副本与实际播放时长分开校验，保留常速组合用于对照。播放时长变化可能带来音调变化，不能仅凭末包计时决定切换。

## 一、确定的边界

| 决策 | 这样做的原因 | 后续什么时候重新评估 |
| --- | --- | --- |
| 一个根工程、一个新锁文件、多个 HTML 入口 | 统一依赖、类型、测试和命令。现有 SDK、Worker、C++ 的运行环境不同，可以分别构建 | 有独立发布、独立依赖版本或多个产品复用的真实需求时，再拆 npm workspaces |
| 多窗口 SDK 与 UMP 分页面运行 | [UMP 初始化](../eSDK_JS/JS_DEV/ump/js/huaweiSDK/UMP_JS_SDK.js#L1143)会把 `window.ICPSDK` 改为实例，也会管理焦点和 DOM。同页切换可能让下一次构造失败 | 需要同屏调试时再验证隔离文档、权限和窗口通信 |
| 首期原样加载已配套的 SDK、Worker、播放器、WASM | 同版本号存在不同字节内容，源码与页面副本也有差异。先把可对照的组合固定下来 | 找到实际交付包并能复现构建后，再分模块替换 |
| 新旧 Demo 并行，旧包不多带一个文件 | 保住上级接入和测试入口，也为故障复现保留参照 | 新页面逐项覆盖旧能力、完成接入验收后，单独决定是否替代旧 Demo |
| 旧通信逻辑只有一个实现 | SDK 已处理认证、请求、MSP 顺序、媒体协商、回调与跨页路由。再实现一套容易造成双登录、重复事件或参数变化 | 任何协议变更另立需求，React 迁移不包含协议调整 |

**需要逐字节一致的场合继续用锁定原件。** 第一阶段经授权更改了 8 份运行件的内部实现，沿用原文件名与调用方式，单独构建和本地试用。正式切换仍需按使用方的实际交付包核对兼容范围。

## 二、工程布局与依赖方向

以下树以 `ICP-React/` 为根。开发和构建只读取新工程内的文件。首次提取、明确执行旧工程源码同步或复核原件时，才读取同级旧工程或还原索引。

```text
ICP-React/
├─ package.json、package-lock.json    私有工程，统一开发、测试、构建命令
├─ vite.config.ts、tsconfig*.json     页面、浏览器逻辑、Node 工具各自的类型范围
├─ demo/                             Vite 多页入口
│  ├─ index.html                     选择调试入口，默认不初始化 SDK
│  ├─ sdk/multi/index.html           多窗口 SDK
│  └─ ump/standalone/index.html      独立 UMP
├─ src/
│  ├─ app/                           每个页面的启动、依赖装配及离开时清理
│  ├─ contracts/                     旧接口类型、事件、配置、回调、数据样例定义
│  ├─ sdk/                           第一阶段免插件源码与历史候选共用模块
│  │  ├─ noplugin/                   页端、收包、解码、播放、采集、生命周期
│  │  ├─ wasm/                       原生组帧及编解码生命周期修正
│  │  ├─ protocol/                   消息编号基线，按入口和角色核对扩展
│  │  ├─ audio/                      播放器 PCM 适配，不参与上级媒体通知
│  │  └─ bridge/                     建链对象、代次和专用线程的本地停止确认
│  ├─ runtime/                       原脚本加载、浏览器环境与 DOM 适配
│  │  ├─ sdk/                        ICPSDK 和 cloudICP 的访问入口
│  │  ├─ ump/                        UMPSDK 和 ICPUISDK 的访问入口
│  │  ├─ mock/                       目录解析、离线 SharedWorker、多标签分发
│  │  └─ media/                      本地 H.264 编解码、Canvas 回退与资源回收
│  ├─ session/                       页面会话、事件分发、订阅清理、通话关联
│  ├─ services/                      auth、query、video 快捷操作及目录调用
│  ├─ hooks/                         React 订阅和跨页面复用逻辑
│  ├─ components/                    跨页共用组件
│  ├─ pages/                         home 与 workbench，表单、播放墙、日志就近放置
│  └─ diagnostics/                   脱敏、限长日志、性能摘要，限新 Demo
├─ build/                            各入口文件清单、装配与校验
│  └─ integrated/                     第一阶段快照、编译、观测汇总与本地打包
├─ tests/                            脱敏样例、契约、浏览器、交付和媒体回归
├─ mock/data/                        10 组脱敏后的业务样例
├─ vendor/{sdk,ump,nested}/          旧 SDK、Worker、播放器、WASM 配套文件，按入口区分
├─ vendor/legacy-source/             按旧提交保存的只读源码与对照材料
├─ vendor/media/                     页端和解码线程分别配对的胶水及 WASM
└─ dist/                             独立站点、SDK、试用包与报告，旧包另行暂存
```

**依赖方向**为 `页面 / 组件 → Hooks → 业务服务 → 页面会话 → SDK 或 UMP 适配器 → 原运行时`。`app` 创建并注入会话，`contracts` 可被各层引用。通用组件只接收 props 与 `onXxx`。简单页面可直接调用已注入的服务，无需给每个 SDK 方法再写一个 Hook。

- `contracts`、`session`、`services` 不导入 React、Ant Design 或页面代码。`runtime` 可以访问浏览器全局与挂载节点，不依赖 React。SDK 与播放器继续独立工作。
- `diagnostics` 是可选的观察者。只向它提供筛选后的摘要。日志异常不得中断 SDK 回调，也不能替 SDK 做重试、修改请求或截断事件。
- `build` 负责文件来源、路径、顺序和摘要。浏览器不读取本机目录。开发与打包共用同一份入口清单，避免开发能播放、部署后缺 Worker。
- 不移动旧目录，不把 `JS_DEV/package.json` 和播放器临时依赖并入根依赖树。根项目使用 `.ts` / `.mjs` 明确新工具的模块类型，保留旧脚本的执行语义。类型检查、格式化和自动修复只覆盖新代码。

**历史免插件候选的装配边界。** [构建工具](../ICP-React/build/media-candidate.ts)从已核对的多窗口入口读取同名原件，在隔离目录拼入自有代码。单项候选只接管播放器的本地排队及内联 WASM 加载，组合候选同时接入本地建链、待绘帧归还和线程停止。原页面信令、SharedWorker 和上级事件仍由旧实现负责。候选以端口确认本次 101，状态按实例及具体连接隔离。切换和撤回见[构建规范](build-contract.md)。本地有相同路径不代表正式包经过验证。

### 业务模块如何划分

免插件媒体演进可以拆解内部实现，但按兼容适配器与协议传输分层。对外的全局名、方法签名、参数类型/省略规则、回调次数和事件顺序保持由原协议约束。插件入口继续原实现。替换前在 ICP-React 的独立候选中按阶段复刻解包、组帧、音视频队列、解码、绘制和释放，再通过锁定原件的回归与双浏览器对照验收；真机媒体和实际上级部署路径另行分级。

| 业务 | 新层负责 | 保留的原实现 |
| --- | --- | --- |
| 会话与认证 | 环境、模式、初始化状态、主从页提示、登录登出与异常恢复 | `ICPSDK_Auth.js`、`ICPSDK_Worker.js`、SDK 页端接口 |
| 查询与设备 | 摄像头、用户、组织、设备选择与参数编辑 | `Query`、`Device`、`GIS` 对应的 Dispatch 模块 |
| 视频与监控 | 稳定窗口、监控、视频呼叫、释放、每路状态和错误 | `Video`、`NoPlugin`、播放器、RTP 与解码 Worker |
| 语音、群组与会议 | 呼叫控制、半双工、群组、会议和事件呈现 | `Voice`、`Group`、`Conf` |
| 消息与其他业务 | 短信、广播、AI 等按原方法及参数提供调试入口 | `SMS`、`BroadCastInfo`、`AI`、`Event` 等 |
| UMP | 组件调用参数、容器、展示与独立联调入口 | `UMP_JS_SDK.js`、配套 CSS、语言包和 SDK |
| 通信与底层能力 | 仅显示状态和错误 | 原 HTTP、WebSocket、MSP、校验、日志、密钥与媒体协商逻辑 |

[JS_SDK/ICPSDK_UMP.js](../eSDK_JS/JS_SDK/ICPSDK_UMP.js) 是多窗口共享线程使用的 SDK 核心。面向上级的 UMP 界面入口在 [JS_UMP_SDK](../eSDK_JS/JS_UMP_SDK/ump-demo/html/js/huaweiSDK/UMP_JS_SDK.js)。保持两者职责清晰，避免按文件名把界面和线程一起打包。

工作台入口为 [pages/workbench/index.tsx](../ICP-React/src/pages/workbench/index.tsx) 和同级 `index.module.less`。私有的连接表单、目录、参数编辑器、播放墙和记录面板放在同级 `components/`。表单和日志更新时保留原播放节点，列表的 key 使用稳定的窗口标识。新增代码与测试按[工程约定](../AGENTS.md)写详细中文注释，视频代码还需解释线程、输入输出、时间单位、数据所有权、释放责任和观测方法。

## 三、运行时与数据流

### 页面怎样启动和退出

1. **选入口和环境。** 导航页只展示入口。开发优先使用模拟数据。选择真实联调后再加载对应组合、请求必要权限和连接。保留原配置的缺省规则，页面不要猜测服务器、端口或账号。
2. **准备运行环境。** 先提供原脚本需要的挂载点、全局依赖和语言环境，再按入口加载。新 SDK 页由一个启动函数负责构造，不同时执行会自动构造的旧 `script.js`。UMP 页让 UMP 完成自己的内部初始化。具体依赖见[交付规范](build-contract.md#三资源解析与加载)。
3. **建立页面级会话。** 一个文档、一个运行组合、一个初始化过程。并发调用复用同一次初始化。把“脚本就绪、SDK 握手、登录状态、通话状态”分开。新标签可能继承登录态，不自动重登。失败后先辨明已创建的对象，再决定重试或整页重载，避免定时重复构造。
4. **分发事件。** 先挂本地监听，再按该版本握手时机向 SDK 注册。[注册逻辑](../eSDK_JS/JS_SDK/JSSDK_interface/ICPSDK_ALL.js#L2733)在初始化前可能直接返回，并按 `eventType + eventName` 保存回调。同一事件保留一个底层订阅，向多个组件分发。原 Demo 的直接注册路径及媒体专用回调要分别核对，避免重复注册或覆盖内置处理。
5. **结束与清理。** 组件卸载只清理自己的订阅、定时器和视图资源。活动窗口跨面板切换保持挂载。用户明确停止时调用原释放接口，等释放事件或按原失败路径处理后再回收节点。页面关闭遵循原握手和移交逻辑。主窗口登出、关闭标签、隐藏面板是三种动作。

会话由 [app/main.tsx](../ICP-React/src/app/main.tsx) 在 React 树外创建，以 props 传递稳定引用。[useWorkbench](../ICP-React/src/hooks/use-workbench.ts) 用 `useSyncExternalStore` 订阅低频状态快照。播放器、DOM 用稳定的 ID 和 ref 对接。页面离开时解绑观察者、撤销延迟任务，后退缓存恢复时重新握手。原 SDK 自己处理注销。开发模式的严格检查和返回重进已纳入测试，真实业务会话中的热更新仍应避免。

[主从页判断](../eSDK_JS/JS_SDK/ICPSDK_Worker.js#L468)沿用原 SharedWorker。首个登记的页面成为主页，统一登录和登出有主页限制，关闭时按原逻辑转移。不要用本地存储再选一个主页。同一组合的标签要在相同浏览器分区、同源、相同 Worker URL 和名称下验证共享。新旧 Demo、不同组合的 Worker URL 不同，不能承诺跨入口共享登录态。若业务必须跨入口共享，需要单独验证部署映射和版本匹配。

### 怎样选择入口、编辑和切换画面

[首页](../ICP-React/src/pages/home/index.tsx)分开提供手动 SDK 调试、自动监控演示、独立 UMP 和媒体实验。[工作台](../ICP-React/src/pages/workbench/index.tsx)按旧多窗口 Demo 默认选中统一登录，主动运行演示或已继承登录的次标签页可直接进入监控。PC 左侧查接口或设备，中间按顺序显示接口、输入、执行、输出和监控墙，右侧查日志。窄屏先显示当前表单，通过分区按钮定位目录、画面和记录。使用方式见[操作指南](demo-quick-start.md)。

页面宽度在 761 至 1100 像素时，左侧目录跨两行，日志只占右列。顶部的分区栏和目录各自吸顶，布局为分区栏保留高度，选择接口时按实测栏高判断是否需要回到参数区。760 像素及以下恢复单列。分区跳转只改焦点和滚动位置，不替换容器或重发调用。

[日志面板](../ICP-React/src/pages/workbench/components/log-panel.tsx)的「复制详情」只取当前 `LogEntry.content`。它和详情区共用[脱敏与截断后的字符串](../ICP-React/src/diagnostics/safe-log.ts)，不会回查原始参数或媒体数据。写入失败时只在按钮仍有焦点的情况下选中详情，保留手动复制。重复点击、切换条目、清空和卸载会使旧反馈失效，无法取消浏览器已经接收的写入请求。

多窗口离线免插件页的[手动步骤](../ICP-React/src/pages/workbench/components/monitor-steps.tsx)从本次接口、查询编号和页面快照推导。登录回执与共享线程广播分开到达，焦点只在本次操作号匹配、登录状态已更新且旧控件卸载后移交。次标签、自动演示、轮巡和手动 JSON 按各自入口处理。[执行栏进度](../ICP-React/src/pages/workbench/components/media-status.tsx)复用通话的 `status` 和 `firstDraw`，只定位已有窗口，不改变参数、执行顺序、挂载点或分组规则。

[目录](../ICP-React/src/pages/workbench/components/api-menu.tsx)按来源域 `sourceDomain` 还原 10 个分组，中文标题仅供检索和展示。业务始终传原始 `ApiEntry`，跨域查询、调用签名、同名样例编号不变。离线支持 Ctrl+K，非鉴权 JSON 按样例编号在当前文档内保留，切换运行时不继承。真实登录只经原连接表单，手动选项不会启动登录或开流。

[页面会话](../ICP-React/src/session/index.ts)发起时把样例编号对应到本地操作号，随后才做同步拒绝判断或交给运行时。[输出](../ICP-React/src/pages/workbench/read-output.ts)只从现有脱敏日志匹配最新一次调用的回执或错误，不再缓存回调对象。旧调用逆序到达、多次回调和持续通知都能从时间线核对。原 UMP 的监控、释放、登出没有传入单次回调，仅标注请求已记录。清空日志同时清除输出索引，保留通话、请求路由与播放器。

`query.queryCameras` 和 `query.queryCamerasV1` 各自保留参数、回执与操作号。设备列表只采用最后发起的查询，分页接口在缺少 `_listTotal` 时可读取 `totalNum`，均只用 `list` 的实际明细。[自动演示](../ICP-React/src/hooks/use-demo.ts)只接受本次查询的结果，手动新查询或登出后不再代为打开第一路。

[监控墙](../ICP-React/src/pages/workbench/components/monitor-wall.tsx)将离线画布和本轮播放分开管理。`Sample` 随通话保留画布，`PreviewRun` 只在窗口可见时持有测试源和帧率统计。切回多画面后重新采样，页面会话仍保留首次接通和首绘时间。`explore_more` 多窗口 SDK 可在 16 个稳定挂载点之间选择 1、4 或 16 个同时显示，插件与 UMP 保留原范围。补满按钮仅在离线且没有轮巡或演练占用时使用。一个页面共用一份校准图和编码器，各窗口独立解码、绘制和释放，最后一个订阅退出才销毁源。

放大和切路是两个独立操作。放大仅用 CSS 改变现有布局，退出恢复触发按钮焦点和滚动位置。单画面选路保留所有宿主和原有画布，只运行选中路的离线预览。原版联调和活动轮巡不提供新放大入口，避免隐藏真实组件或整组停止操作。窄屏导航通过分区焦点和滚动定位，不修改地址、浏览器历史或页面会话。

### 轮巡的业务边界

多窗口 SDK 的免插件页面将 `video.videoPoll` 解析为面板入口。调度器 [VideoPolling](../ICP-React/src/session/video-polling.ts) 由页面会话创建，单个计时器依次拉起独立的 `pollCell`、等回执、倒计时、等释放，再确认播放器映射和容器清空。UI 只展示低频状态，重渲染不会重复启动。停止和登出取消待执行任务，切换业务保留活动宿主。普通监控墙的全部释放只作用于常规窗口。重复目标、主席退会以及配套 Worker 版本差异见[上游对照](upstream-sync.md)。

### 离线电话和入会如何退出

[业务服务](../ICP-React/src/services/index.ts)基于样例另建窗口参数。仅离线 `explore_more` 的快捷参数使用单路演练，点呼为 `video.dialVideo`，入会为 `conf.joinConf`。本地共享线程按样例定时派发进度。页面等待通话号再调用一次对应的 `video.release` 或 `conf.exitVideoConf`。结束时共享线程取消这一路尚未发送的通知，离页时按端口清理，主标签登出才清理整个离线会话。模拟断流以本次接通时刻为起点，避免在振铃中就跳过播放。演练与监控互斥仅为本地演示限制，手工样例和原 SDK 保持各自调用入口。

### 原监控请求与媒体链

调试菜单按入口维护，登记原方法名、适用模式、参数样例、参数类型、调用条件、回调类型及关联事件。参考原 [query 数据集](../eSDK_JS/JS_DEV/Multi-Window/html/js/datasets/query-dataset.js#L88)和 [video 数据集](../eSDK_JS/JS_DEV/Multi-Window/html/js/datasets/video-dataset.js#L3)。首版优先提供可编辑参数和分类型结果，监控等有容器或持续事件的业务另配专用组件。模拟与真实适配器遵守同一组契约，页面明确显示当前数据来源。

```text
监控参数 → video 服务 → 原 dispatch.video.monitorVideo
    → 页端检查 → SharedWorker 路由 → 原 SDK 业务逻辑 → 服务器 / MSP
    ← 接口回执、接通和释放事件分别回到对应页面

免插件媒体 → RTP 包处理 → WASM 组帧 → WebCodecs 或 WASM 解码
    → 播放器绘制与释放 → 页面只观察每路状态和统计
```

- [页端方法](../eSDK_JS/JS_SDK/JSSDK_interface/ICPSDK_ALL.js#L1403)可能同步拒绝重复容器，返回 `rsp: "-2"`。进入 Worker 后，[多窗口免插件重复监控同一目标](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_Video.js#L405)可返回 `"-5"`。单窗口 `explore_one` 有自己的重复监控处理和数量限制。不能合并成通用去重规则。
- [多窗口样本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/worker.js#L25358)和[请求构造源码](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_Video.js#L449)均由 SDK 发起 `PUT /sdkserver/v1/video/{isdn}`。`opt`、`to`、`param` 及 `fmt`、`mute`、`confirm`、`camera`、`videooffer`、`reqId` 按原始类型和省略规则传递。`reqId` 由原逻辑关联标签页。表单尤其要区分字符串 `"0"`、数字 `0`、空串和未提供。原生 SDK 和 UMP 的入参分别建模。
- SDK 会改写部分参数，例如[保存并删除配置回调](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L835)。每次调用按契约构造独立参数，包含会被改写的嵌套对象。保留函数、文件、二进制引用。禁用 JSON 序列化式深拷贝。
- 普通 Promise 请求优先扁平的 `.then()`、`.catch()`、`.finally()`。只有已验证单次结束的操作才在新内部服务适配为 Promise。原接口保留同步返回和回调时序。状态通知、持续事件、媒体流各走原有通道。组件用本地操作序号忽略过期展示结果，不能吞掉释放事件或改变对外返回。
- 记录“发起、回执、接通、首包、首个解码输出、首次绘制、释放”各自的时刻。只展示实际能观察到的阶段，缺少观测点时显示未知。事件可能交错或晚到，按页面、窗口、通话标识及本地会话代次关联，不给原协议加字段。

## 四、依赖选型

以下为本机使用的依赖。2026-12-16 固定调试台环境，2026-12-22 补充第一阶段独立编译和试用打包所用的工具。新根工程使用 npm，设置 `private: true`，直接依赖固定版本并使用一个 [package-lock.json](../ICP-React/package-lock.json)。后续用 `npm ci` 复现。现有 Demo 的锁文件保留。

| 范围 | 推荐组合 | 选择依据 |
| --- | --- | --- |
| 开发环境 | Node.js 26.8.1、npm 11.19.0 | Node 直接执行工程内可擦除类型的 TS 脚本。上级部署静态文件无需 Node |
| 新 Demo 运行依赖 | `react`、`react-dom` 同为 19.3.1，`antd` 6.7.4、`@ant-design/icons` 6.3.4 | 用函数组件和 Hooks。表单、选择和图标复用成熟组件。自定义播放容器，禁止弹窗销毁、虚拟滚动等机制回收活动画面 |
| 构建及样式 | `vite` 8.4.4、`@vitejs/plugin-react` 6.3.1、`less` 4.9.1 | 多页构建、局部 Less、静态部署。新样式使用 CSS Modules，UMP 保留原 CSS 顺序和选择器，不引入全局重置 |
| 类型 | `typescript` 6.0.3，`@types/react` 19.3.4、`@types/react-dom` 19.3.0、`@types/node` 26.6.12 | 新代码启用严格模式，浏览器和 Node 分开检查。编译与 `tsc --noEmit` 分开执行 |
| 静态检查与格式 | `eslint` 10.17.0、`@eslint/js` 10.0.1、`typescript-eslint` 8.76.0、`eslint-plugin-react-hooks` 7.1.1、`prettier` 3.10.3 | 检查类型、Hooks 与依赖数组。`typescript-eslint` 的 TypeScript 范围为 `>=4.8.4 <6.1.0`，首期采用 6.0.3 |
| 测试 | `vitest` 5.1.2、`@playwright/test` 1.66.0 | 纯逻辑和契约用 Vitest。多标签、DOM、真实 Worker、资源路径和交互用 Playwright，设备能力另做真机验证 |
| 播放器构建 | `uuid` 11.0.3、`toastify-js` 1.12.0 | 沿用播放器的对象标识和提示方式，随播放器编译，无需上级加载额外脚本 |
| 文件校验与试用打包 | Node 内置 `fs`、`path`、`crypto`，本机 Python 3.12 标准库 | 构建与 SHA-256 校验用 Node。Python 仅用于另行封装和复核[试用 ZIP](build-contract.md#本地试用压缩包)，正式归档格式另行确认 |

候选依据包括 [Node 发布记录](https://nodejs.org/dist/index.json)、[React DOM](https://registry.npmjs.org/react-dom/19.3.1)、[Vite React 插件](https://registry.npmjs.org/@vitejs%2fplugin-react/6.3.1)、[typescript-eslint](https://registry.npmjs.org/typescript-eslint/8.76.0)、[Vitest](https://registry.npmjs.org/vitest/5.1.2) 的版本及依赖声明。浏览器支持范围按现有上级环境和真机矩阵确定，工具链的 Node 版本不能用来推断浏览器能力。

**先控制直接依赖。** 新 Demo 用多页入口加页内标签，避免路由改变相对路径。状态优先组件 state 和稳定会话引用。首期不引入 Umi、路由库、MobX、Redux、Axios、请求缓存库、事件总线或通用视频播放库。旧 jQuery、YUV、编解码及 UMP 配套文件按原清单加载，禁止混用 npm 新版。

## 五、视频与内存优化顺序

**首轮先查积压和释放。** React 管理界面，解码器与 WASM 的问题需要在媒体链单独验证。离线慢消费对照中，逐帧确认会明显降低绘制吞吐，有界等待队列更值得继续验证。下表为锁定版的初查结果。第一阶段已经采用成对确认、分级渲染与更小的初始线性内存，实测数值、条件和未测范围见[验证记录](validation.md#第一阶段组合验证)，原理和源码练习见[从一帧视频读懂免插件监控](video-monitor.md)。

| 顺序 | 现有证据与待验证问题 | 隔离实验与判断依据 |
| --- | --- | --- |
| 1. 核对每路在途帧 | 多窗口 [Worker](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L1366)支持消费确认 `DEMUX_DATA_ACK`，对应[页面副本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L5652)未看到配套发送。[另一份源码](../eSDK_JS/JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js#L1399)有发送逻辑 | 先确认实际走的是 `VideoFrame` 还是 YUV 分支，记录发送、消费、确认、超时与丢帧。获准后对照同版本配套确认机制，核对慢绘制、迟到确认、旧页无确认时的行为 |
| 2. 收齐资源生命周期 | 画面停止后，帧、解码器、音频、定时器、事件和 Worker 可能仍有持有方 | 逐路跟踪创建与销毁，覆盖绘制失败、丢帧、切流、断流和重进。由最后持有者释放或转移 `VideoFrame`，停止单路不得终止其他页仍依赖的共享线程 |
| 3. 减少复制与排队 | [多窗口解码线程](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L688)含临时 I420 像素复制分支。解码可用不等于硬件加速已生效 | 用同一输入比较直接转移帧与复制像素的延迟、CPU 和内存。优先限制已解码待绘制帧，拥塞时处理过期画面。压缩帧有参考依赖，丢弃前要设计关键帧恢复和音画同步 |
| 4. 降低每路线性内存 | 锁定版多窗口胶水代码中单线程初始线性内存配置为 512 MiB，多线程为 1,024 MiB。WebCodecs 路径也会加载 WASM 处理 RTP | 区分 WASM 线性内存容量、进程常驻内存、JS 堆和显存。先测使用峰值和实例数，再评估拆分轻量组帧模块、延迟加载软解或调整初始内存。需要覆盖内存不足、增长、回退与长稳 |
| 5. 评估更大改动 | [C++ 的 DECODER](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/web_player_wasm.cpp#L12)及时间戳等有共享状态 | 评估线程复用前先做逐流状态隔离、乱序和串流测试。绘制成为瓶颈再试 OffscreenCanvas。多线程 WASM 单独验证跨源隔离和嵌入影响，默认配置保持不变 |

数据流中，`VideoFrame.close()` 释放当前持有的帧资源，ACK 通知发送方本次消息已消费。二者各有职责。即使确认数正常，也要结合绘制结果和画面延迟判断流畅度。

[隔离实验](../ICP-React/tests/e2e/media-fixture.ts)仅匹配测试页指定的脚本路径、原始 SHA-256 和唯一逻辑片段。建链观察器记录每代连接，异步检查阻止失效采集器和播放器进入同号新通话。待绘帧保护在断链前清空暂存并关闭句柄。轻量组帧仅处理指定的合成 H.264 视频，纯视频压力对照另禁用 WASM 工厂，遇到降级请求即停止。注入点、实验回执和测量工具不进入站点。关闭测试文档后仍然加载整套原文件。

[解码分段计数](../ICP-React/tests/e2e/decode-probe.ts)通过 Playwright 在稳定期首尾读取每个解码线程的数字快照。分别计量解码请求队列、已提交但尚未输出的任务、115 成功转移和页面收帧及绘制。浏览器内部排队只能结合多项数据推断。解码水位、消费确认和[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)是独立对照，默认都关闭。

**怎样判断解码方式。** 锁定版多窗口 [Worker 的首次初始化](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L423)只传三个参数，[解码器初始化](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/webcodecs.js#L50)支持的第四个参数 `forceAcceleration` 在这里没有传入。第一阶段[连接初始化](../ICP-React/src/sdk/noplugin/page/connection-setup.js)按当前名额设置偏好，超过上限时[解码线程](../ICP-React/src/sdk/noplugin/decoder/decode-policy.js)显式传 `prefer-software`。其它情况由[解码器](../ICP-React/src/sdk/noplugin/decoder/webcodecs.js)按能力探测。调试时分别核对用户选择、实际传给解码器的偏好、浏览器能力探测和实测证据。`prefer-hardware` 仅表达偏好。没有底层证据时，实际硬件加速状态显示未知。

**建议首轮测试口径**为同机、同浏览器、同编解码格式、分辨率、帧率和输入源，固定 1、2、4、9、16 路逐级测量。现场电脑标称 32 GB，**16 路同时监控是常用场景**。同屏与轮巡分别验收，不能用平均帧率替代最慢一路。每个分辨率在相同设备上分别测初始线性内存、播放期进程占用与停流后回落。按[十六路组合压测](build-contract.md#十六路组合压测)先做有内存保护的短测，无法升档时记录缺口。每组预热 5 分钟，稳态 30 分钟，另做 20 轮开停和停止后 5 分钟观察，每组至少复测 3 次。长稳候选再做 8 小时验证。此处是测试设计，未承诺可同时播放的路数。

比较首帧耗时中位数与 P95、实际绘制帧率、积压时长、解码队列、丢帧和恢复时间、CPU/GPU、内存走势与停止后残留。样本不足时列原始值，测不到的指标说明原因。时间差用同一时钟或已校准的时基。模拟页可定位吞吐瓶颈，真实画面、MSP 和设备还需实测。先建立基线和波动范围，再定性能门槛。功能、事件顺序、资源释放任一回归都不能靠帧率提升抵消。

### 免插件候选与原件的组合边界

[历史组合构建](../ICP-React/build/media-candidate.ts)校验多窗口 .090 后，把页端、RTP 线程、解码线程和播放器作为一组。语音上行必须同时核对本路连接与本次采集器，不能仅凭 cid 判断。组呼换权、点呼重开和同号替换在桥接层决定归属，采集层只管理本代录音与设备。原回调的先后与可重复语义仍由 SDK 持有，React 页面不接管媒体字节。

下行音频沿用原播放器的设备、增益、分析节点和 20 ms 定时器。[PCM 输出](../ICP-React/src/sdk/audio/pcm-output.ts)只接管已核对配置的播放副本。环形队列和浮点工作区按播放器独立，工作区只在同步填充声道时借用。浏览器持有的已排程音频块按次创建，不同路或同号重开都不共用。设备变化清理追赶历史，挂断先摘掉调度器引用再释放节点，最后由原播放器回收设备和定时器。工作区寿命及 [Web Audio 排程](video-monitor.md#43-可以复用哪一段播放内存)与上级媒体透传分别验证。

解码线程继续各自持有独立的 WASM 映射。可选的六文件组合另把同一版本的胶水和 WASM 同时加入清单。初始 64 MiB 对照只改变单线程 Worker，默认页面的内联 WASM 没有缩小。WebCodecs 自身的软件档和 WASM 降级是两条不同路径。前者检查实际像素格式，I420 才能按 112 发紧凑平面，其它原生格式走 115。后者沿用原 128 重建解码线程，保留 RTP 线程和业务连接。详见[本机回退步骤](build-contract.md#六文件组合与回退)和[实测](validation.md#2026-12-19-单线程解码内存与停流)。

[RTP 组帧候选](../ICP-React/src/sdk/wasm/rtp-frame.h)在上述 64 MiB 单线程基础上，改用每路自有的连续输入缓存、分片偏移和可复用输出。停流时清理未成帧尾包，不更改 JS 入口和各路 Worker 的所有权。保留原音频路径与降级。与只改初始内存的对照分开登记，边界与恢复策略见[视频笔记](video-monitor.md#28-还没拼完一帧就停流最后几个包归谁)。

## 六、实施次序与完成条件

下表是早期整个工程的验收分类，保留用于查历史。当前 SDK 两阶段维护范围以[第一阶段计划](stage-one.md)为准。下表的「2」并不授权迁移插件代码。

| 阶段 | 工作与交付 | 通过条件 |
| --- | --- | --- |
| 0 · 固定样本 | 分入口登记文件、摘要、加载顺序、参数、事件和原 Demo 操作路径，收集可用的脱敏调用样例 | 三套已有组合可区分。单窗口和正式包缺口单独列出。缺正式包不阻塞新 Demo 开发 |
| 1 · 最小可用链路 | 建根工程和多窗口 SDK 页。先模拟，再用配套 `explore_more` 依次调试 `unifiedLogin`、`queryCameras`、`monitorVideo`、`video.release`、`unifiedLogout`，展示请求、响应、持续事件和清理结果 | 原样加载运行文件，首路监控可关闭并重新启动。覆盖拒绝、黑屏定位、双标签主从切换、重复挂载。记录第一组性能数据 |
| 2 · 补齐入口与模式 | 增加独立 UMP 页，核对 `window`、`wssflow` 及各自适用模式。取得单窗口成套基线后增加单窗口页与 `explore_one` 测试 | 各入口互不污染，旧页面照常访问，真实 SDK 与 MSP 链路按模式分别回归 |
| 3 · 扩展业务 | 补齐语音、群组、会议、消息、设备、GIS 等。用旧 Demo 菜单、真实全局方法、事件和上级用例交叉建立覆盖表 | 每项标记已验证、待联调或不适用，并附依据。不能用枚举数量代替 API 覆盖率 |
| 4 · 媒体专项 | 阶段 1 有基线且允许改内部文件后，可与业务迁移分开推进。每次实验只变一个因素 | 输出对照数据、兼容差异、回退结果。合格后再决定是否纳入新运行组合 |
| 5 · 正式交付 | 对照真实交付包，确认构建来源、归档结构、部署路径和上级回归 | 满足[分级验收](build-contract.md#五验收与回退)后才可进入原发布流程 |

已完成样本固定、独立工程、离线监控和单路视频电话与入会演练，独立 UMP 可加载原组件。语音点呼和挂断、加入和退出组呼、发送短信、音量查询、位置订阅和取消已有离线专用表单，参数规则见 [dispatch.ts](../ICP-React/src/services/dispatch.ts)。真实入口仍使用原调用和事件，未逐项验收。后续接入验收需要实际发给上级的完整包、对应部署路径、目标浏览器和典型设备规格。媒体实验与原 SDK 分开，未替换生产算法。
