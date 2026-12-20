# 从一帧视频读懂免插件监控

**为什么监控接口返回成功，窗口还是黑的？** 接口回执说明这次请求得到了答复。画面出现还要经过媒体接通、收到数据、拼出能解码的帧、解码和绘制。排查时，先找到最后一个确认成功的环节。

这篇笔记沿当前备份中的 H.264 监控链路读源码。链接指向各阶段的实现，行号按本次备份标注，后续可按函数名查找。备份里的 Demo 和 SDK 源码有版本差异，实际运行时先从浏览器的网络面板确认加载的文件。

## 一帧画面经过哪些地方

| 阶段 | 读哪里 | 读完应该能回答 |
| --- | --- | --- |
| 请求监控 | [monitorVideo](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_Video.js#L449) | 哪些参数交给服务器？为什么回执里还没有画面？ |
| 接收与排队 | [RTP Worker 的 onmessage](../eSDK_JS/JS_SDK/NoPlugin/install/worker/rtp.handle.worker.js#L456) | 浏览器收到的是视频包还是完整画面？ |
| 组装压缩数据 | [PushVideoRTPPacket](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/web_player_wasm.cpp#L636) | 什么条件触发上一组包的处理？ |
| 解码 | [handleDemuxData](../eSDK_JS/JS_SDK/NoPlugin/install/worker/video.play.worker.js#L779) 和 [VideoDecoder](../eSDK_JS/JS_SDK/NoPlugin/install/worker/webcodecs.js#L132) | 提交压缩数据后，何时拿到可绘制的帧？ |
| 绘制与释放 | [页面消费帧](../eSDK_JS/JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js#L1106) 和 [播放器 handleFrame](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm-player/lib/player/video-player.js#L1479) | 谁绘制，谁释放，谁通知解码线程？ |

### 1. 一帧可以分成多个包

RTP 是实时传输协议。假设一帧 H.264 画面被拆成三个包，下一帧被拆成两个包。用项目模拟源的 25 帧/秒、90 kHz 视频时钟举例，序号与时间戳可以是下面这样。

| 包序号 | RTP 时间戳 | 对应画面 |
| --- | --- | --- |
| 101、102、103 | 90,000 | 第 1 帧 |
| 104、105 | 93,600 | 第 2 帧 |

序号按包递增，时间戳描述采样时刻。两帧相差 3,600 个时钟刻度，除以每毫秒 90 个刻度，得到 **40 毫秒**。收到五个包只对应两帧。这里的换算只适用于这个视频时钟，音频需要查自己的采样时钟。

在 [模拟源参数](../eSDK_JS/JS_DEV/Multi-Window/html/js/mock-monitor.js#L15) 里找 `RTP_TS_PER_FRAME`，再看 [按时间戳分组](../eSDK_JS/JS_SDK/NoPlugin/install/worker/rtp.handle.worker.js#L175) 和 [C++ 的时间戳判断](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/web_player_wasm.cpp#L681)。在这段实现中，收到 104 号包时才触发上一组的处理。时间戳变了也无法证明前面三个包全到了，还要关注丢包和乱序。

### 2. 为什么有 WebCodecs 还会加载 WASM

WebCodecs 是浏览器提供的编解码接口。这里的 `VideoDecoder` 接收压缩视频数据块。网络送来的 RTP 分片要先去掉包头、重新组装，才能送入解码器。项目把这部分处理放在 WebAssembly（WASM）模块中，所以 [初始化解码 Worker](../eSDK_JS/JS_SDK/NoPlugin/install/worker/video.play.worker.js#L1155) 时，即使选择了 WebCodecs，也会加载 WASM。

- **WebCodecs 路径**将压缩数据包装成 `EncodedVideoChunk`，调用 [decoder.decode](../eSDK_JS/JS_SDK/NoPlugin/install/worker/webcodecs.js#L350) 提交。解码器随后通过 `output` 回调交出 `VideoFrame`。浏览器可能采用硬件或软件解码。
- **WASM 软解路径**在模块里解码，通过 [handleYUVData](../eSDK_JS/JS_SDK/NoPlugin/install/worker/video.play.worker.js#L601) 交出像素数据。Y 表示亮度，U、V 表示色度。页面需要结合宽、高和像素布局才能正确绘制。

**为什么丢帧后可能要等关键帧？** 许多压缩帧仅记录相对参考画面的变化。如果参考帧丢失，后面的差异数据可能无法还原完整画面。解码器重新配置时还需要相应的编码参数。可对照 [等待关键帧的逻辑](../eSDK_JS/JS_SDK/NoPlugin/install/worker/webcodecs.js#L337)，观察此时数据包仍在到达，解码输出却可能暂时为零。

### 3. 主线程画不动，为什么内存会涨

假设每秒解码 25 帧，主线程每秒只来得及处理 15 帧。若每帧都排队、不限流也不丢弃，10 秒后就会积压 100 帧。紧凑存储的 8 位 I420 画面每四个像素有四个亮度样本和两个色度样本。单帧 1080p 数据量约为 `1920 × 1080 × 1.5 = 3,110,400` 字节，100 帧约 297 MiB。这是帮助理解数量级的假设，实际占用还取决于对齐、共享、解码器和显存。

[Worker 发送 VideoFrame](../eSDK_JS/JS_SDK/NoPlugin/install/worker/video.play.worker.js#L688) 时把帧放进转移列表，接收方接手资源。页面使用完帧需要释放它。另一个独立动作是向 Worker 发送消费确认（ACK），让它知道可以继续发送。释放解决资源占用，确认控制发送节奏。此处 ACK 只说明页面处理完这条消息，无法证明屏幕已经显示了这一帧。

读 [确认处理](../eSDK_JS/JS_SDK/NoPlugin/install/worker/video.play.worker.js#L1331) 时，可以给这段判断配上这样的注释。

> 主线程首次返回确认后，才启用在途帧限制，以兼容不会发送确认的旧页面。若第 7 帧超时后已放行第 8 帧，迟到的第 7 帧确认不能解除第 8 帧的限制。没有序号的确认保留现有兼容分支。这里的序号标识一次跨线程发送，与 RTP 包序号分开计数。

可对照 [源码中的确认发送点](../eSDK_JS/JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js#L1161) 与 [多窗口 Demo 副本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L5652)。多窗口打包链实测会关闭 WebCodecs 帧，没有发出对应的 131。WASM 路径能观察到 YUV 消费确认 130。这里的 112、115、130、131 都是本项目的消息编号。

### 4. 逐帧确认为什么可能让视频更卡

看 [frame-probe.ts](../ICP-React/tests/e2e/frame-probe.ts) 的 `delayMs` 和 `ackAfterClose`。测试让页面每帧晚 90 毫秒进入原处理器，模拟异步消费变慢。多张帧允许同时等待时，每 40 毫秒送一帧，平均会有约 `90 ÷ 40 = 2.25` 张帧在途。若只准一张在途，上一张归还后才能继续，忽略其他开销也只有约 `1000 ÷ 90 = 11.1` 帧/秒。

这解释了为什么本机对照中，逐帧补发 131 将稳定期的持有峰值降至 1，却只画出约 9 帧/秒。限制为 3 张等待帧的实验可以保留约 22 帧/秒。它在队列满时保留最接近到期的帧、关闭被替换的已解码帧。计数在新帧抵达、淘汰旧帧之前进行，所以瞬时持有峰值仍可达 4。启动突发、稳定期和停流时的迟到帧应分开检查。

上述实验只覆盖一路一个消费者。若多个播放器共用同一帧，要在所有消费者都完成后再释放，或让每个消费者持有并关闭自己的克隆。不能把这个等待队列放到 RTP 层随意丢包，也不能由此认定当前缺少 131 就一定泄漏。

### 5. 一份 I420 像素能少复制几次

从本次运行的 [handleYUVData](../ICP-React/vendor/sdk/js/worker/video.play.worker.js#L601) 看一张 1080p 画面的所有权。

| 顺序 | 数据持有者 | 这一步发生了什么 |
| --- | --- | --- |
| 1 | WASM 解码器 | 通过指针和长度给出像素。`HEAP8.subarray` 建立视图，与线性内存共用底层缓冲区。下一次解码可能覆盖这段数据 |
| 2 | 专用解码 Worker | `new Uint8Array(u8s)` 复制一份紧凑像素。这份副本拥有独立的 3,110,400 字节，接收方不用等 WASM 保持指针有效 |
| 3 | Worker → 页面 | 原 `postMessage` 没有为该副本指定转移列表，结构化克隆会再复制字节。实验改为只转移副本的 `ArrayBuffer`，发送返回后原缓冲区长度应为 0 |
| 4 | 页面播放器 | 按原 112 消息读取像素，处理后按原逻辑发 130。引用不再使用后由浏览器回收。这里没有 `VideoFrame.close()` 可调用 |

25 帧/秒下，一次整帧复制的像素量约为每路每秒 74.2 MiB。省掉这次复制会减少数据搬运，进程工作集未必同比下降。实验仍保留步骤 2，绝不能直接转移 `HEAP8.buffer`。在 [observeTransfer](../ICP-React/tests/e2e/transfer-probe.ts) 中检查字节数、偏移、宽高、原转移列表和缓冲区类型，再从主线程核对尺寸与确认计数。实验没有把单帧内容写入报告。

另一个容易混淆的入口是 [WebCodecs 的 handleFrame](../ICP-React/vendor/sdk/js/worker/video.play.worker.js#L688)。这里仅当 `getDecodeType()` 返回 `prefer-software` 才进入临时 I420 复制分支。本机双路 WebCodecs 对照实际收到了 115 的 `VideoFrame`，112 的计数为零。不能用上面的 WASM 实验解释这次双路帧率下降，也不能据此认定浏览器正在硬解。

### 6. 如何读停流后的内存

先看每一路是否还在新增帧、未关闭帧是否归零、专用 Worker 是否退出。再看 JS 堆、浏览器进程工作集和私有提交量随时间的变化。WASM 初始线性内存 512 MiB 或 1,024 MiB 是配置的可寻址容量，不能直接当成物理内存占用，更不能用主页面的 JS 堆读数代替解码线程或 GPU。

播放器停流后，测试页本身、生成的源、日志与浏览器内存池仍可能保留。可以重复开停，再单独清日志，观察 DOM 节点、监听数量和停流后的低点是否持续升高。还应把自然回落与手动触发垃圾回收的实验分开。一次停流后工作集偏高，无法单独证明泄漏。

### 7. 为什么线程已经退出，还能少关一张帧

看多窗口打包文件的 [115 分支](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L5652)。解码 Worker 将浏览器的帧句柄转移给页面后，当前连接的 `bitmap.frameDecData` 先持有它，稍后由定时任务调用播放器。此时挂断，原 [onclose](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L5406) 会终止线程并将外层连接变量置空。原定时任务发现连接不存在就返回。这条路径上没有人再显式关闭页面持有的帧。它可能稍后由浏览器回收，仅凭一张未显式关闭的帧无法证明永久泄漏。

[closePendingFrame](../ICP-React/src/runtime/media/frame-owner.ts) 在实验连接失效前先取走帧、清空待绘引用，再关闭句柄。绘制已开始时由 `renderFrame` 接手，单播放器直接使用原帧，多播放器各取一个独立克隆。克隆可以共享底层媒体数据，关闭其中一个不影响其余句柄。即使某次同步绘制抛错，后续播放器仍能取帧，原帧和各克隆都要归还。异步消费者需要另行约定释放时机。

运行 `npm run test:calls`，对照 `pending-*-guard.json` 和原组报告。测试只让第一个 115 先进入原处理器，趁页面还没开始绘制便同步按停止。两组均无绘制、无专用线程，收到数均为 1。原组显式关闭 0，实验组关闭 1。这里未补发 131，也未改变 112 的像素消费顺序。

### 8. 提前挂断要分清两段等待

1. **页面还没收到通话号。** [PageSession.stop](../ICP-React/src/session/index.ts) 按本地操作号保存意图。收到对应进度和 `cid` 后再发一次释放，拒绝后恢复可重试状态。不能用最近一个号码代替本路。离线共享线程在业务结束时撤销尚未发出的定时通知。
2. **媒体面知道通话号，播放器尚未登记。** [.090 异步入口](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L3176) 在等待容器、采集与解码能力时已有两个专用线程，按号码查表还找不到它们。[隔离观察器](../ICP-React/src/runtime/media/opening-release.ts) 记住这代连接，登记和原外层挂载完成后在下一轮任务调用本地关闭。只有明确要求关闭才开始 60 秒观察，反复点击不续期。超时、换页或被同号新路取代时，回收本代未登记的采集器、端口和线程。旧错误与关闭事件不能再按号码清掉新路。

原处理器内部的局部变量在外部不可见。因此 [withOpeningChecks](../ICP-React/tests/e2e/media-fixture.ts) 还在隔离响应内检查采集初始化前后和解码探测返回时的连接身份。若采集在取消后才完成，要停止晚到的资源，不能开始发送。比较报告的 `remaining` 和 `closed`，只看后者会漏掉模拟器补救前的残留。

### 9. 如何分开测试组帧内存和送包节拍

在解码线程中，[createH264Assembler](../ICP-React/src/runtime/media/h264-assembler.ts) 只接收模拟器产生的固定 12 字节 RTP 头、载荷类型 102、同一来源的 H.264 视频。每路独占 2 MiB 暂存区。完整的编码单元称为 NAL，较大的 NAL 用 FU-A 分片。第一片重建 NAL 头和 Annex B 起始码，中间片只追加负载，帧末标记到达才交给原 WebCodecs 分支。输入仍是 90 kHz 时间戳，组帧按同一时间戳归类和 16 位序号回绕判断。输出为暂存区视图，必须同步消费，下一帧会复用这段内存。

丢包、分片不完整或未结束就换时间戳，先丢掉残帧，等含序列参数集 SPS、图像参数集 PPS 和独立刷新图像 IDR 的完整关键帧再恢复。Firefox 本地编码源可以先给类型 9 的访问单元分隔符，所以要检查整张关键帧内的参数集，不能要求第一个 NAL 恰好是 SPS。超长、未知打包或换源时停止轻量组帧，`light` 通知原链尝试回退，分档测试不会把重建或 YUV 输出算作轻量成功。`video-only` 为限制提交量而移除了此 Worker 的 WASM 工厂，要求回退时本档直接失败。两者都不适用于真实音频、H.265 和录像。

另看 [feedTick](../ICP-React/vendor/sdk/js/mock-monitor.js#L1032)。模拟器在逐路建链前记录 `tStart`，落后超过 400 毫秒时仅修改当前调度，下一次仍从旧起点算。一次喂流所需的工作时间可能继续叠加到 40 毫秒间隔上。[时钟对照](../ICP-React/tests/e2e/media-fixture.ts) 以第一轮喂流时的 `performance.now()` 为独立起点，超阈值时同时重设起点。它保留压缩帧、RTP 序号和时间戳。检查同一份报告的 `inputFps`、每路 `receiveFps` 与 `drawFps`，即可区分送包不足、页面接收不足和收到后未绘制。计数仍不能代替显示器实际刷新或音画同步测量。

### 10. 绘制放到下一个任务会发生什么

原版 115 用 `setTimeout(..., 0)` 安排绘制。排队期间本路的 `renderingFlag` 为真，新来的已解码帧会立即关闭，先到的画面稍后绘制。零毫秒是最短等待，页面忙时仍可能等很久。[withImmediateDraw](../ICP-React/tests/e2e/media-fixture.ts) 只将这个任务改为在当前接收回调内执行，保持同样的所有权、播放器和解码入口。这样可以免去等绘制时跳过新帧的窗口，也会增加每次处理消息的同步工作。观察各路的接收与绘制差距时，还要同时检查实际输入、最长绘制间隔和停止后的帧差。

### 11. 从帧尾到输出，时间花在哪里

在隔离的分档测试设置 `ICP_LADDER_TRACE=1`，查看 [decode-probe.ts](../ICP-React/tests/e2e/decode-probe.ts) 的 `traceWorker` 与 `traceCodec`。每个解码线程只记录本路计数与时间，Playwright 在预热后和采样结束时读取。无需把帧、RTP 包或诊断消息发给 React。

| 观察点 | 测量含义 |
| --- | --- |
| `markers` → `assembled` | 前者是本机 H.264 模拟包中带帧尾标志的包数，后者是进入解复用回调的压缩帧数。看到尾包不能保证中间分片齐全 |
| `assembled` → `submitted` | 只有浏览器的 `VideoDecoder.decode` 正常返回才记一次提交。对照 `queueDrops` 与 `waitKeyDrops` 检查队列保护和等待关键帧的影响 |
| `submitted` → `output` | 用本路传给浏览器的时间戳匹配输出。原输入的 90 kHz 数值只作为键，耗时来自同一个 Worker 两次 `performance.now()` 的差，包含排队、解码和调度回调的时间 |
| `output` → `transferred` → 页面接收和绘制 | 原生输出回调、115 成功交出句柄、页面实际处理消息和成功提交画布各计一次。线程与页面分别计时，短采样边界可能错开 |

每路最多保存 128 对数字。匹配后删除，重复或超限时记录淘汰，未匹配输出不计入平均等待时间，退出线程即释放。报告里 `queuePeak` 是每次提交后浏览器尚未处理的请求数峰值，`pendingPeak` 是探针中还没有匹配到输出的提交数峰值。浏览器可以先接走请求，稍后才返回帧，两项可能不同。

原保护在队列超过 50 帧时跳过依赖帧，继续放行关键帧，队列回落到 25 帧以内且遇到关键帧才恢复。隔离组 `short` 只把两个水位改为 12 和 6。更早停止送帧可以限制排队，也可能延长等关键帧的空白期。应同时看 `queueResumes`、实际绘制间隔和延迟。这里的时间不含网络、页面绘制和显示器刷新。

### 12. 为什么发送方也需要限制在途帧

消息 115 的 `postMessage` 成功后，解码线程失去原句柄，页面的事件回调却可能还没运行。仅限制页面收到后的等待队列，不能控制这段间隙。原解码线程在收到首条 131 以后才打开限流。隔离组 `ack` 在页面实际关闭每张帧后，用原序号向本路解码线程发送 131。第一条确认之前仍可能出现突发，已退出的线程不会再收到确认。

[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)只在 `window2` 与 `window3` 测试中替换协商成功后的发送限制。每路最多保存两个或三个新发送的序号与发送时间。传输成功才登记，乱序确认按序号删除，重复确认不影响其他帧。满时跳过当前已解码画面，原解码回调的 `finally` 关闭未转移的句柄，后续压缩帧仍能引用这张图。最早的序号达到原有 1000 ms 门限可让出位置，但旧帧可能仍在浏览器里，所以出现超时放行的实验不能判为满足上限。原页面、录像和多消费者未启用这个机制。

### 13. 怎样看出帧在浏览器消息队列里等待

只在本机分档测试里启用 `ICP_LADDER_TRACE=1` 和 `ICP_LADDER_TIMELINE=1`。解码 Worker 成功转移一张 `VideoFrame` 后，保留原消息 115 的序号和调用前的时间。页面在收到和实际关闭时分别记时。启用确认的测试组在关闭后回 131，原线程按相同序号记录首次返回。每路各存最多 2048 条数字，逐帧记录不进入 React，不复制像素，不在报告中保存绝对时钟。开启计时的稳态最长 60 秒。

[summarizeDelivery](../ICP-React/tests/e2e/delivery-timing.ts) 以本路 Worker 读取快照的时刻为截止点，按序号配对，包含预热。跨线程用 `performance.timeOrigin + performance.now()` 近似对齐，精度限制可能产生小的负差，保留在 `negative`。同线程往返直接相减。不要用媒体的 90 kHz 时间戳算这些毫秒差。

| 报告字段 | 怎么判断 |
| --- | --- |
| `toPageMs` 和 `unseen` | 从发送到页面收到，含转移、消息排队和调度。截止时尚未观察到的帧另计，不能说它们已丢失 |
| `consumeMs` 和 `open` | 页面收到到关闭，含等待绘制和跳过的路径。尚未关的帧另计，停流再看累计接收与关闭 |
| `toWorkerMs` 和 `roundTripMs` | 分别为关闭到确认、发送到确认。原水位未回 131 时没有这个时长 |
| `beforeFirstAck` 和 `expired` | 首条确认前实际发出的张数，以及超时让位的序号和各段耗时。未回确认的组该计数就是累计发送数 |

仅 `startup` 在确定页面会回复 131 时，从第一张就限制发送，首条确认前窗口为一张，之后恢复三张。满时跳过的是已解码画面，原回调负责关闭未转移的句柄，不破坏压缩帧依赖。超过 1000 ms 允许让位并判实验失败。旧页面可能从不确认，不能直接套用。另看 `inputSkippedMarkers` 与 `drainSkippedMarkers` 区分进入 RTP 队列前和排出时的实时性保护，它们只数合成 H.264 的帧尾包。

### 14. 为什么能数到绘制，仍要检查目标画布

主线程收到 Worker 转移的 115 视频帧后，原播放器在任一维度缩小超过两倍时，先将 VideoFrame 画到原尺寸画布，再把这块画布缩放到目标矩形。第一跳成功只能确认帧已被读取。目标画布是否有内容、颜色是否相同，要分别验证。中间画布由播放器复用，输入帧沿原有路径关闭。停止后不应再有绘制。

[withScaleProbe](../ICP-React/tests/e2e/scale-probe.ts) 分别计数两个分支最终的 drawImage，使用 WeakSet 标记实际目标，避免测试持有已释放的画布。先采时钟与内存，再读中部彩条。另用 [installPixelProbe](../ICP-React/tests/e2e/scale-pixels.ts) 在同一帧关闭前同步借用它，将直接缩放结果与原目标逐像素比较。getImageData 会把像素读回主线程，因此独立运行，临时画布用毕宽度归零。此探针不复制压缩包，不保存图像。

看报告时把 scaling.costs.render.ms 除以 render.n 得到一次播放器同步渲染平均毫秒数。模拟器在同一主线程运行 feedTick，每隔 40 ms 计划向所有路各送一帧。即使打包送入很快，前面的绘制也可能推迟下一轮。late 表示比理想时刻晚了一帧以上，包含积压。超过 400 ms 会重置喂流时基，rebased 记录次数，maxWaitMs 是含预热的峰值。真机网络输入需另测。详见[九路与像素对照](validation.md)。

### 15. 标签页进入后台时谁释放编解码器

四路离线校准源通过 [Sample 和 PreviewRun](../ICP-React/src/pages/workbench/components/monitor-wall.tsx) 关联 React 元素与 [startPreview](../ICP-React/src/runtime/media/preview.ts)。文档隐藏时不应只停 15 fps 输入定时器，否则 WebCodecs 编码器、解码器和 640 × 360 的源/输出画布仍会占有资源。当前测试对 `document.hidden` 发受控变化，隐藏路径关闭每路编码器和解码器、归还待绘帧、清空并释放画布。恢复后按新的生命周期重建两种编解码器，输入新的关键帧，不补发后台积压的帧。

计数通过包装本地页面创建的 WebCodecs 构造器读取，不搜索其它标签或真实业务线程。关闭再恢复五次后，实例总创建数会增加。这是分代重建的预期，关键是不活跃实例归零、画面重新出像素、业务请求数不变。原 SDK 的 Worker 和 WASM 由独立会话管理，不套用该页面预览生命周期。

可以同时启动两路离线监控，放大画面，再从「单画面」切换 01 和 02。在 [Sample](../ICP-React/src/pages/workbench/components/monitor-wall.tsx) 中，画布属于当前通话，绘制任务只属于当前可见周期。查看 DOM 时两张画布都还在，隐藏那路的 `width` 已归零，统计角标只剩一组。切回四画面会从关键帧重启隐藏源，恢复每路独立的绘制统计。仅放大时没有源切换，Esc 恢复布局不会重新呼叫。

### 16. 怎样定位语音播放积压

在多窗口免插件原链路中，解码 Worker 的 `handleAudioData(start, size, pts)` 把 PCM 和第三个整数传到页面，页面再将它命名为 `pts` 并传给播放器。已新增受控探针，直接加载锁定的 `video.play.worker.js`、`sdk.js` 和 `sdk.wasm`，送入本地合成 PCMU RTP 包。Chromium 与 Firefox 都观察到 PCM 回调第三字段等于输入 `cid`（1784007422），与包中的 RTP 时间戳 `0x01020304` 不同，每次输出 320 字节 PCM。因此对当前锁定哈希组合，这个值已实测为流标识，不是音频时间戳。可读的 [WASM 解码源码](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/web_player_wasm.cpp#L205) 也将 `cid` 放在该回调位置；虽然相邻打包源码存在对应关系差异，动态探针已直接验证了锁定二进制行为。换 SDK/WASM 版本后应重新跑探针，不要把该字段交给 `MediaTimestampUnwrapper`。

这条 Worker 在源码里导入 `./wasm/sdk.js`。相邻 C++ 源码的 `PushAudioRTPPacket` 还显示待核验的时钟转换点：RTP 32 位时间戳写成 `htons`，后续按 90 kHz 与 8 kHz 换算并先截到毫秒。动态探针确认回调没有把包时间戳传出来，但没有验证内部时间戳如何影响解码；C++ 源文件是否对应锁定二进制仍未闭合，PCMU、PCMA 与 AMR 的实际负载和时钟也须按部署样本核实。这里仅记录源码风险，不能据此推断线上表现或解释延迟。

旧播放器 `feed` 每次把旧 `samples` 和新块拼成一块新数组，`flush` 再切片剩余样本。默认 20 ms 定时器每次具备至少 40 ms 样本才播放，并沿 `startTime` 顺序安排 buffer source。若 JS 线程被占用，样本会晚到；现有静态代码也没有 PCM 总时长上限，过期语音可能排在队列中逐段播放。这是值得优先测量的候选解释，尚无现场语音采样和各段耗时，不能把它当成 1 至 2 秒延迟的已证实根因。

[PcmRingBuffer](../ICP-React/src/runtime/media/pcm-ring-buffer.ts) 是新的隔离候选，固定样本容量、溢出时丢弃最旧的完整采样帧，并报告排队毫秒、丢弃量和重锚次数。单测在合成 8 kHz、单声道、20 ms 样本输入中，模拟两秒未消费，只保留配置的 120 ms。配套 [MediaTimestampUnwrapper](../ICP-React/src/runtime/media/media-timestamp.ts) 要求调用方显式指定 tick 频率，支持 32 位有符号表示、回绕和迟到时间戳。其 8 kHz 与 90 kHz 仅用于验证算术。新增的 [PcmAudioScheduler](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts) 用假 Web Audio 节点测试定长 PCM、排程提前量上限、BufferSource 结束后的断连及销毁时逐个停止节点。该调度器的样本容量和排程范围必须显式配置，仅在隔离候选中接入原播放器，未接服务器或实时呼叫。120 ms 等数字均是测试输入，不是业务默认值。

真实 A/B 要同时记录到包、WASM 解码完成、跨 Worker 送达、PCM 入队、PCM 取出、AudioBufferSource 计划时刻、AudioContext 当前时钟和可用的 `baseLatency`/`outputLatency`。将 RTP 音频时钟与 90 kHz 视频时钟分别展开并映射到单调时钟，再比较合成测试与授权设备的端到端听感。只看 `AudioContext.currentTime` 不能等价于扬声器实际发声时间。

### 17. 免插件整体链路中值得先改的内部逻辑

当前多窗口媒体路径可以按所有权顺序拆开阅读。`rtp.handle.worker` 接收媒体 WebSocket 数据，解码 Worker 中的 `handleAudioData(start, size, pts)` 从 WASM 线性内存复制 PCM，再以 `AUDIO_DATA` 发到页面。当前锁定的 Worker/WASM 组合经 Chromium 和 Firefox 合成 PCMU 探针验证，第三个回调值是 `cid`，虽然变量名为 `pts`，不能作为媒体时钟。页面逐播放器调用 `handleAudioData`，播放器再构造 `Int16Array`，PCM 播放器将其转换成 `Float32Array` 后追加到播放队列。以上处理保留播放器的 PCM 透传回调，SDK 的 `onMediaNotify` 与 MSP 消息没有因候选模块而变化。

静态源码显示该路径有多次整块复制，`PCMPlayer.feed` 还会把旧队列和新块拼成更大的数组。队列目前没有最大时长，计时器每 20 ms 检查一次，至少攒够 40 ms 才创建 `AudioBufferSourceNode`，播放时基还额外提前 50 ms。若主线程短暂停顿后缓慢消费，旧语音会顺着 `startTime` 继续排在后面。这个结构能解释为何队列积压值得优先测量，但不能证明现场 1 至 2 秒延迟的原因。

下一版内部音频层适合分阶段演进。当前锁定组合已验证回调第三字段是 `cid`，下一步需查清如何从解码帧或 RTP 输入安全保留真实音频时钟，再按 `AudioContext.currentTime` 建立排程观测。候选 [PcmRingBuffer](../ICP-React/src/runtime/media/pcm-ring-buffer.ts) 已固定容量、报告队列时长，并在确认时间戳可用时裁重叠或丢弃整块迟到数据。[PcmAudioScheduler](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts) 将它接到独立 Web Audio 候选，限制 PCM 队列和 AudioContext 前方排程范围，追踪并释放 BufferSource，已在真实浏览器内接入下文的独立候选。后续评估 `AudioWorklet` 消费和每页共享 `AudioContext`。共享时钟、按 `cid` 隔离增益与销毁必须一起设计，不能先将独立会话混在一起。

视频和释放路径有三项独立取舍。第一，每路媒体当前由 RTP 与解码两个 Worker 承载。四路本地合成视频实测有 8 个专用 Worker。把它们改成共享线程可能降低固定开销，也会让 WASM 状态、错误隔离和单路重启互相影响，因此需先量化 Worker 与线性内存占用，再做按会话隔离的池化实验。第二，WebCodecs `VideoFrame` 已经通过转移句柄跨线程，页面需负责最终绘制或关闭。现有缩放和两帧发送窗口实验未证明可以安全成为默认设置，不能用未经验证的确认消息替换旧页面行为。第三，页面端释放函数给 Worker 发送 `CMD_STOP` 后在同一调用里立即 `terminate()`。Worker 中的停止分支包含关闭解码器、停止每路 WASM RTP 解析与清空队列的操作；第 20 节用受控观察对照停止分支是否执行。Worker 被终止后其 Realm 会结束，但不能因此宣称显式清理代码已运行。

以上都是内部实现候选。适配层继续保留原全局对象、方法签名、`cid` 类型、服务器与 MSP 数据、回调顺序、脚本相对路径以及多标签页语义。插件路径保持原实现。每阶段都要以锁定原件和离线业务回放为对照，再分别核对媒体透传、截图、录像、多消费者及异常重连。当前测试不含真实音频、摄像头、现场 MSP 或授权服务器。

### 18. 为什么丢弃本地旧语音仍能保留完整回调

输入为本地 G.711 PCMU 或 PCMA，每个实时传输协议（RTP）包带 160 个采样，8 kHz 下是 20 ms。解码后是 320 字节有符号 16 位单声道 PCM。纯音频由页面 WASM 解码，音视频经专用 Worker 解码，消息 114 携带从 WASM 堆复制出来的字节。原播放器先执行媒体回调再交给 `feed`，因此可以只在本地播放这一侧丢过时样本。不能在解码前无条件丢包，否则上级可见的字节与次数也会变化。

[initPcmOutput](../ICP-React/src/sdk/audio/pcm-output.ts) 在原 20 ms 定时器绑定前接入。仍是 40 ms 一块，断档后提前 50 ms 起播。先用音频时钟扣除已经安排给浏览器的部分，剩余预算才给环形队列。例如 350 ms 预算、130 ms 已排程，只能再留下 220 ms，即 1,760 个采样。溢出时移动环形队列的读指针，下一次播放副本的开头用 2 ms 淡入。源数组和上传通知不变。代价是超出预算的旧语音不会全部听到，不能用于要求完整回放的录音链。设备暂停时不新增排程。自然结束断开节点，切换扬声器和挂断先销毁本路节点，再由原播放器清理定时器并关闭上下文。

用 `npm run test:audio` 查看 `dist/reports/audio-playback-*.json` 的 `steadyDrops`、`burstMs`、`after200Ms`、`scheduledPeakMs`、`notifications` 与 `invalid`。前四项表示稳态舍弃的采样数、突发后总待播毫秒、约 200 ms 后剩余毫秒和浏览器前方排程峰值。后两项是播放器通知数和数据核对异常数。麦克风与真实信令未接入，输出增益为零。这里不含设备发声时间。

### 19. 内联 WASM 如何进入调用栈

原播放器将二进制模块作为 `data:application/wasm;base64,` 字符串嵌入 ESM。旧加载器只把另一种 MIME 前缀当作内联数据。浏览器收到带有整段 URL 的响应后，用流式 API 创建 WASM 实例。如果此后在 WASM 同步回调内读取 JavaScript 的 `Error.stack`，脚本地址可能连同整段内联数据出现在每份栈文本中。

[preparePlayerCandidate](../ICP-React/build/player-candidate.ts) 只把内联数据交给已有的缓冲区实例化路径。外部文件仍可流式加载，解码二进制不变。用 `npm run test:audio` 查看 `wasm-url-*.json`，两个浏览器在同一 PCMU 回调位置读一次调用栈，原组超过 1,600 万字符，候选不足 1,000 字符。测试只记长度，不保存正文。字符串的字符数、浏览器实际分配字节、日志是否长期持有以及进程崩溃是不同问题。不要生成大量栈或无限循环日志来验证。

### 20. Worker 消失前，怎样确认它执行了清理

原页面 `releaseMediaSdkServerWs` 连续执行 `postMessage({ type: 101 })` 和 `terminate()`。前者只负责排队，后者可在任务开始前结束线程。单看线程计数为零，无法知道 `_StopRTPParse`、关闭视频解码器和清空队列是否执行。原模拟器还会额外终止一次，测试时先把这次兜底隔离开。

[stopMediaWorker](../ICP-React/src/sdk/bridge/worker-stop.ts) 给本次最终停止附带单独的 MessagePort。事件对象的 `data` 仍是原来的 101。页面同步解除本路绑定，等待期间收到迟到的 115 帧只归还，不派发给同号新通话。线程清理结束通过私有端口回报，页面只终止闭包内保存的旧线程。通道损坏、失败或本地 500 ms 计时器到期都有强制回收。后台页面计时器可能被浏览器节流，500 ms 不构成实时保证。该端口不连接服务器、MSP 或共享线程。

[guardDecoderShutdown](../ICP-React/src/sdk/bridge/decoder-lifecycle.ts) 只等本路已经开始的解码与摄像头编码初始化，随后执行原 101 分支。最终停止关闭收包端口、等候异步 WebCodecs 关闭，再确认。解码器自愈时会直接调用 `self.onmessage({data: ...})`，没有确认端口，必须保留即时清理并重新初始化的行为。确认只表示本地清理分支到达指定位置，不能证明内部捕获的每个错误均已恢复或浏览器已回收显存。

另一种情况是上级已经请求本地挂断，旧处理器尚未把初始化命令发到解码 Worker。[installOpeningRelease](../ICP-React/src/runtime/media/opening-release.ts) 仅在本次连接标记 `skipDecoderStart`。保留原挂载、登记和关闭时序，跳过尚未开始的编解码。未启动的解码线程依旧发送 101 后立即终止，不等初始化也不把它算作成功确认。RTP 线程仍要清队列与断开连接。这一分支在 Firefox 上另有失败对照，见[验证记录](validation.md)。

运行 `npm run test:stop`，在本机 `dist/reports/stop-*.json` 查看 `samples`。前四项依次为 RTP 探针就绪、页面下发、线程进入和到达末尾次数，后四项为解码线程的同样计数。该实验使用隔离文档的共享内存原子计数保证退出后仍可读。业务循环和普通候选不要求跨源隔离。另看 `calls-*-confirmed.json` 的 `remaining`、`stopResults`、`frameReceived` 和 `frameClosed`。页面调用 terminate、线程返回确认和浏览器实际撤走 Worker 三者分开验证。

### 21. 四路一起卡，先看是不是真的送够了 25 帧

原 [feedTick](../ICP-React/vendor/sdk/js/mock-monitor.js#L1032) 在页面主线程里给每路发同一段合成 H.264，每张帧的 RTP 时间戳增加 3,600 个 90 kHz 刻度，也就是 40 ms。普通模式截取首个关键帧到下一关键帧之前的内容，本次实测每段 50 帧。建链开始时已经记下起点，如果四路建完时落后超过 400 ms，原逻辑只把这一次定时器设到工作结束后 40 ms，下一次仍按旧起点算。实际若每 50 ms 才送一帧，150 帧之后媒体时间只前进 6 秒，页面时钟却走了 7.5 秒。

这会碰到解码 Worker 内 [realtimeRtpDropDecision](../ICP-React/vendor/sdk/js/worker/video.play.worker.js#L153) 的 1,500 ms 保护。它跳过旧包直到关键帧，关键帧收齐后重新校准。此时输入仍在继续，解码队列未必满，单路依然可能等近一个关键帧间隔。直接关掉保护会损害真实积压时的恢复。实验只改变[合成源计时](../ICP-React/build/monitor-clock.ts)，首次喂流开始独立计时，超过旧阈值时同时移动基准，原压缩数据、顺序及时间戳不变。

在 [createContinuity](../ICP-React/tests/e2e/continuity-probe.ts) 看同一页面的三处毫秒计时。每路整帧送出、115 到页、首次成功绘制分别记账。相邻绘制间隔达到 500 ms 后，记录这期间的输入数量和最长静默时长。只有所有路共同空窗达到 500 ms 才记为同时停顿。首绘等待、未结束的尾段另看，单路超过 128 次时保留总数并将交集标成未知。探针只持有数字，帧仍按原消费者路径归还。校时后还要对照 `receive` 与 `draw`，短停顿减少不能代替每秒实际绘制数量。

### 22. 一次跨线程交付到底省掉哪次复制

[postDecoderOutput](../ICP-React/src/sdk/bridge/decoder-output.ts)只用在显式开启转移的组合。多窗口解码 Worker 的 WASM 先在共享的线性内存中写出 I420 或 PCM。原 `new Uint8Array(u8s)` 会把当帧内容完整取走，避免下一帧覆写。以 1920 × 1080 的 I420 为例，亮度平面和两个半宽半高色度平面合为 3,110,400 字节。直接把堆的视图转走会影响其它解码工作，这次保留第一份副本。

原版 `postMessage` 不给转移列表，浏览器还要为页面克隆这份数据。候选把独占副本的整个 ArrayBuffer 交给页面，成功时 Worker 中长度立即归零，页面仍持有完整的字节。无效长度、子视图、堆或共享缓冲仍走克隆。转移被浏览器以 DataCloneError 明确拒绝且字节未脱离时才克隆一次。发送端不能在成功转移后重试，页面的 130 仍表示本次消费完成。115 视频帧、采集上行和软解转换路径未改。

可从 [observeTransfer](../ICP-React/tests/e2e/transfer-probe.ts) 看到真实 Worker 的发送耗时与脱离数。运行 `npm run test:bridge -- --transfer`，查看 `wasm-*-bridge-transfer.json`。接收与 130 另计，不能把发送耗时当作整路延迟。[两种 114](../ICP-React/tests/e2e/decoder-consumers.spec.ts) 分别检查缺省与开启透传时的字段、两个监听者同包读取、后续包到达及解码器退出后保存的字节。没有把音频交给另一条业务通道。

### 23. 先到的语音为什么可能等不到播放

音视频共用下行通道时，RTP 线程先接收 0、8、114 负载的语音。11 代表解码线程已完成初始化。若直接在 11 前把包转给解码端，锁定组合在 `pushAudioRtpToWasm` 读不到实例就返回。若保留原缓存，11 只改变就绪标记，下一次收到网络包才会分派此前内容。如果说完首句正好停顿，等待可能明显超过音频自己的时长。纯音频走 125，不能用这个解释套用所有通话。

本机对照在每个批次之后向同一消息端口发一个测试标记，等前面的同步输出全部返回，再清点 114。这样能区分未转发、已转发却未解码、已解码但排程积压三类情况。详见[首句复核](upstream-sync.md#2026-12-19-提前直送音频的隔离复核)。提前发送和就绪即排空只在实验中执行。

### 24. 颜色转换挪到线程里为什么会更慢

[createSurface](../ICP-React/tests/e2e/worker-surface.ts) 让现有解码线程用一张可复用的 OffscreenCanvas 先画原尺寸图，再产生临时 VideoFrame。原帧由 WebCodecs 输出回调在 finally 关闭，临时帧成功转移后由页面关闭，发送失败时在解码线程关闭。101 清理画布。无法创建或尺寸不匹配时回到原图，计时组会把任何回退标成不适用。画质组单独取五对副本，按相同顺序缩小后读回 RGB 并关闭，计时组不复制样本。

25 fps 留给每路每帧约 40 ms。Firefox 四路实验中线程同步转换平均已超过 40 ms，导致解码输出回调排队，且同一路的音频与停止命令也可能受阻。只看主页面耗时会错过这一点。查看 `continuity[].workers` 中的 `prepareMs / prepared`、`queuePeak` 和 `meanMs`，再与实际绘制率、清理确认对照。实测因此未采用，见[分段结果](validation.md#绘制分段与移到解码线程的反例)。

### 25. 还没有播放器，为什么摄像头可能已经在工作

[采集生命周期](../ICP-React/src/sdk/bridge/capture-lifecycle.ts)的 `prepare` 运行在页面线程。原 `VideoCapture.init` 并行请求媒体设备和 WebAssembly 编码模块。浏览器把已开始的音频、视频轨道放在 MediaStream（媒体流）中交给页面。如果流先返回而模块还没就绪，流只在异步任务里，挂断时查 `this.mediaStream` 可能得到空值。

候选在加载开始时登记本次请求。设备先到就暂存，模块也就绪才交给原采集器。挂断、加载失败或同一采集器重新选择设备都撤销旧请求。迟到流的每条独占轨道都调用 `stop()`，新流仍在用的轨道保留。释放时还要移除 `ended` 和 `removetrack` 监听，已排队的回调仍需检查是哪一代，否则挂断会被当作设备掉线，重启静默音频甚至视频。通话中真实掉线仍进入旧的保活流程。

麦克风优先由 AudioWorklet（浏览器音频线程上的处理器）采样，模块加载失败时降级到页面线程的 ScriptProcessor。主线程按 8 kHz、单声道、每样本 16 位的 PCM（脉冲编码调制）送入原编码器。160 个样本正好是 20 ms，占 320 字节。回调块可以跨包，末尾不足一包的样本仍可由录音接口读出。查看[上行测试](../ICP-React/tests/e2e/capture-input.ts)的 `mismatch`、`recorded` 和 `delivered`，验证前 `delivered × 160` 个样本逐一相同。测试中使用浏览器单调时钟测量回调，到达间隔包括调度抖动，不能直接当成对端听到声音的延迟。

### 26. 解码器仍在出帧，为什么画面会定住

降级时有两个不同的“软解”。浏览器 WebCodecs 把偏好改为 `prefer-software` 后仍然给 Worker 一个 VideoFrame（带像素格式与尺寸的视频帧句柄）。再降一级才换 Worker，由 WASM 输出内存中的 I420，即一个全尺寸亮度平面 Y 和两个宽高各半的色度平面 U、V。1920×1080 的紧凑 I420 一共 3110400 字节。不能从偏好标记断定实际硬件加速情况。

原 `handleFrame` 在输出开头就更新了最近出帧时间，后续转换抛异常或直接返回时，监视器仍能看到“解码正常”。软件档可能返回两种完全不同的图像。在本机 Chromium 中是 I420，显式请求 `allocationSize({format:'I420'})` 会被当作格式转换而拒绝。原逻辑在此之前已 clone，异常时走不到后面的 finally。Firefox 在本机返回 BGRX，每个像素四字节，旧的 I420 条件直接返回，页面收不到画面。

[装配入口](../ICP-React/build/software-frame.ts)按实际格式处理。原生 I420 使用[复制器](../ICP-React/src/sdk/bridge/software-frame.ts)的 `copy`，先核对可见区和原生容量，再克隆，异步 `copyTo` 省略 format。输出前核对三个平面的偏移与行距，按原 112 发出独立数组和原时间戳，页面用 130 回原序号。Worker 持有的副本在完成、失败、停止或换代时关闭，已撤销的异步回调不能再出图。布局不符或复制失败时沿用原 `decode-error` 降级。BGRX 等其它原生帧经原 115 转移，页面绘制或丢弃后关闭，无须改颜色或添加消息字段。

复现见[降级测试](../ICP-React/tests/e2e/media-flow.spec.ts)。本地触发降级后，在原 Worker 上至少观察到 5 张新画面才继续。收到 128 时保留 RTP 线程，换解码器、重绑端口，等待能独立解码的关键帧及其参数集。新线程出现后另计 10 张实际绘制，不能把前一档发送的 112 当成重建成功。对照 `wasm-fallback-*.json` 的 `softwareFormat`、`switched`、`active` 和 `end`。只看解码器计数或最终内存都会漏掉降级期间的定格。

### 27. 为什么每路少声明 448 MiB 不能直接当成释放了 448 MiB 物理内存

单线程解码器每路有独立的 WebAssembly 线性内存，按 64 KiB 一页计。复编对照从 8192 页或 1024 页起步，最大都允许 32768 页。前者的初始可寻址范围是 512 MiB，后者是 64 MiB。系统私有提交、驻留内存工作集、页面 JS 堆、GPU 资源是不同的量。初始范围变小不代表工作集会少同样的数值。

`_malloc` 可能触发内存增长。原指针仍是数值偏移，之前取得的 JS 视图却可能已经脱离。必须在申请后重新读取 HEAP8，不能缓存旧视图或转移整个堆。观察[编解码回环](../ICP-React/tests/e2e/wasm-codec.ts)的 `growth` 与逐包摘要，增长前后需要继续正确编解码。不要在不同 cid 间简单共享含有全局解码状态的 C++ 实例。页面预热模块和每路 Worker 的模块也应分开计量。

### 28. 还没拼完一帧就停流，最后几个包归谁

单线程解码 Worker 把 RTP（实时传输协议）包暂时写入 WASM 堆，调用 `_PushVideoRTPPacket` 后会归还那块输入。旧 C++ 另为每包分配一份数据，把裸指针放进队列，等下一视频时间戳才消费上一组。若这时调用 `StopRTPParse`，删除队列只会回收存放指针的容器，指针指向的包仍占用堆空间。直接销毁整个 Worker 会连同模块一起释放，因而仅看退出线程数可能漏掉这个现象。

[独立复编的 RtpFrame](../ICP-React/src/sdk/wasm/rtp-frame.h)用每个 cid 自己的连续内存存负载，包结束偏移保留原边界。第一次至少取 32 KiB，必要时扩容，换帧后复用。输入从旧固定头之后开始，仍由原 H.264 和 H.265 拼接逻辑处理。沿用旧件的时序，下一组到来才交付前一组，用触发包的 90 kHz 时标。JS 同步回调如要异步使用输出，必须在回调返回前拿到独立副本。停止时从映射移除本路，析构对象一并回收尾包、偏移和输出空间，连续两次停止也不再持有上一代缓存。

异常输入长期不换时标时，负载与索引合计超过 4 MiB 会放弃本时间戳余下部分，下一时标恢复收集。拼接后不足起始码和 NAL 头或超过旧 2 MiB 输出预算时不交付。NAL 是编码视频的网络抽象层单元，非关键帧可能依赖前序画面。跳过异常组后仍按原解码器的关键帧恢复和降级策略处理。这些上限只属于可撤回的实验组，超大现场关键帧需要另验。全局编解码器和回调依旧由各路 Worker 独占。

在 [measureRtpReuse](../ICP-React/tests/e2e/rtp-reuse.ts) 里观察同一个模块连续停流 384 次的 `sizes`。每轮发送 128 个同时间戳视频片段，在下一组到来之前停止。线性内存保持不变只能说明本测试没有触发扩容。结合输出逐字节对照、资源所有权和停后进程读数，才能判断回收范围。

### 29. 十六路都有回调，为什么还要检查每个格子

在 [组合分档](../ICP-React/tests/e2e/stream-ladder.ts) 中，每路各有 RTP 和解码线程。页面收到 115 只代表拿到了 `VideoFrame`。播放器可能先画进中间画布再缩放，或者在忙碌时直接关闭待绘帧。[绘制观察器](../ICP-React/tests/e2e/frame-probe.ts)只在目标 DOM 画布的 `drawImage` 成功返回时计一张。计时结束后才检查每块区域是否在视口中、位置是否独立、是否确有彩条。这个时刻离显示器扫描输出仍有距离。

例如 16 路、每路 25 fps、4 Mbps 同时运行，合计约每秒 400 张输入，视频净码率目标 64 Mbps。1920 × 1080 的可见像素总量每秒约 8.29 亿，缩小显示窗口不会自动把原码流的解码尺寸变小。现场内存 32 GB 可以提供更多空间，仍需看浏览器实际解码路径、CPU、GPU、每路最长停顿和停流后的回落。离线校准图采用一份合成源配多只独立解码器，不能代替十六路完整媒体链。

### 30. 语音排程提前量变小，讲话会不会少一段

本机回环的采集线程产生 8 kHz 单声道采样，经 PCMA 编解码和页面私有端口送入播放器。每包 160 点等于 20 ms。主线程将待播副本放入环形队列，40 ms 一块交给 Web Audio。当前时刻到最后一个已排程节点尾部的距离，既不包括环中还在排队的样本，也不包括设备和网络延迟。

[连续音回环](../ICP-React/tests/e2e/audio-loop.ts)用解码和排程两侧各自的样本索引，按 10 ms 窗口累计是否出现幅值高于满幅 1% 的采样。对比 `voiced.missingMs` 和第三次起音的 `scheduledMs`。超过总待播预算时，环形队列向前移动读指针，播放副本可能跳过一段话，即使端口收包和起音数完全相同。原解码和透传数据不改写。

[保音对照](../ICP-React/src/runtime/media/pcm-speech-recovery.ts)最初只在测试响应生效，本轮独立 SDK 也复用该静音判断。原编解码、排程时钟和播放器的销毁职责不变。先留出至少 120 ms 间隔，若待播仍有 160 ms 或更多，后续完整数字静音包才允许不再排入。随时钟前进，待播减少后恢复入队。任何非静音包都重新开始计数。背景噪声可能让静音条件始终不成立，1.5 秒硬上限仍可能淘汰有声数据。具体取舍见[两种策略实测](validation.md#持续音与阻塞恢复)。

### 31. 只留一张待绘帧，该留哪一张

多窗口 .090 在解码线程输出 115 后，主线程把解码完成的 `VideoFrame` 交给连接的 `bitmap`，稍后由已有定时任务绘制。若同一路又到一张，旧逻辑关闭新帧。[refreshPendingFrame](../ICP-React/src/sdk/bridge/frame-flow.ts) 检查连接尚未释放、同 `cid`、两张帧的序号均有效且严格递增，再把新帧交给原任务，立即关闭旧句柄。序号无法比较、重复、乱序及已取走的帧走原分支。既不延后定时器，也不增加任务。绘制结束或提前挂断由原持有者释放最后一帧。

这里处理的是已解码画面。H.264 参考帧可能仍被后续压缩帧依赖，不能照搬这个办法删除 RTP 包或跳过关键帧。软件解码的 112 另有一层限制。1920 × 1080 的紧凑 I420 是亮度平面和两张半宽半高的色度平面，共 3110400 字节。异步 `copyTo` 返回前原 130 确认机制尚未管到这块内存。`limitSoftwareCopies` 在申请前限制每路一次复制，忙时只跳过新的显示副本。复制成功转移独占数组，原件和异步克隆各自关闭。单调钟计时达 1000 ms 且还有新输入才撤销旧结果并请求原降级，重置后允许下一代继续。

用 [media-flow 双帧用例](../ICP-React/tests/e2e/media-flow.spec.ts)观察绘制前两张句柄的 `displayWidth`，旧的为 0，新的为 1920。停止后看 `frameClosed === frameReceived`。[软件档用例](../ICP-React/tests/e2e/software-flow.spec.ts)在一只 Worker 内连续发起 16 次复制，只发一份 112，收到 130 后可再次输出。两侧都不需要 React 参与。

### 32. 十六个画面为什么可以共用一张中间画布

原播放器在缩小超过两倍时先画到原分辨率的临时画布，再高质量缩放到各自窗口。[createVideoSurfaces](../ICP-React/src/sdk/bridge/video-surface.ts) 用输入宽高区分临时画布。主线程一次同步绘制在返回前就读完它，下一路可以覆盖。实际显示画布、旋转、目标矩形和帧关闭职责仍逐路独立。透明或格式未知的输入先清空，避免上一格的内容透出。遇到同步重入则另借一次性画布，上下文丢失时拒绝提交旧内容。

切到直绘、换尺寸或停止时退出当前尺寸组，最后一位退出把临时画布宽度置零。每个文档或模块实例独立计数。看 [16 路显示对照](../ICP-React/tests/e2e/sdk-wall.spec.ts)的 `surfaces`、`pixels` 和 `explicitRelease`，再看每批 16 路的耗时与最长间隔。浏览器可能延迟提交或另存副本，逻辑像素下降不能直接换算进程内存和帧率提升。

### 33. 挂断回调抛错以后谁回收资源

同一个通话号可能很快再次入会。[retireMediaLink](../ICP-React/src/sdk/bridge/retire-link.ts) 按连接身份处理 error 与 close，两者独立防重，避免吞掉后续原有的异常断开判断。旧连接迟到时只回收自身。`finishPlayerStop` 在保留上级 `onStop` 同步位置的同时，逐项尝试音频、解码器和内部清理，外层继续释放采集器与媒体连接，最后保留首个错误。摘表前复查连接，避免覆盖回调内启动的新会话。可用同一容器依次视频电话、抛错挂断、入会、退会，检查模拟器额外清理前的线程和音频计数。

### 34. 没有数字静音时怎样追赶

主线程 [自适应播放](../ICP-React/src/sdk/audio/adaptive-output.ts) 用 Web Audio 的音频时钟观察总待播。运行中的 8 kHz 单声道、无独立时标的 160 点 Int16 包，积压达到 350 ms 才进入追赶，降至 180 ms 或以下退出。每包增加 20 点额度，上限 96 点。[周期匹配](../ICP-React/src/sdk/audio/period-overlap.ts)比较相距 20～96 点的两段 64 点波形，去掉直流分量后计算归一化互相关。只有电平接近、相关度高且额度足够才交叉淡化并缩短一个周期，累计最多缩短符合条件的输入时长的八分之一。设备暂停、格式变化或销毁会重置追赶，低置信度、弱音和无周期噪声不做周期裁剪。

只改送进环形队列的播放副本。用 `skippedQuietFrames`、`shortenedFrames`、`droppedFrames` 分别观察静音省略、周期缩短与硬上限丢弃。没有可靠周期时仍可能积压，超过 1500 ms 仍可能丢音。合成纯音的过零频率与起音数无法代替真人可懂度和声卡输出延迟，见[回环数据](validation.md#独立-sdk-与免插件媒体回归)。

### 35. 挂断时还有一张软件帧没画，谁去确认

解码 Worker 发送的 `112` 携带紧凑 I420 字节。I420 把亮度和两个色度平面依次放在一起，色度宽高各减半，1920 × 1080 一张占 3,110,400 字节。候选把独占输出缓冲转移到页面，页面主线程把消息挂在连接的 `bitmap` 上，置忙，再用零延迟定时器安排绘制。此时若挂断，旧逻辑只能关掉 `115` 携带的 `VideoFrame` 句柄，软件帧仍要等到定时器运行，后台标签页可能推迟这一步。

[queueYuvDraw](../ICP-React/src/sdk/bridge/yuv-draw.ts) 把定时器和待绘帧归到这条连接。尚未启动时，挂断会撤销定时器，清掉这张图及忙标记，在投递停止命令 `101` 之前向原线程回一次带原序号的 `130`。已开始绘制时，即使绘制函数中同步挂断或抛错，也要等本次读取结束，由 `finally` 收尾。晚到的包由旧线程的停止处理器确认。确认用于放行软件输出，不能用它推断浏览器已把内存退还给系统。

按[组合命令](build-contract.md#独立-sdk-与工作台组合)构建后执行 `npm run test:bridge -- @options --grep '首张软件帧待绘'`。观察 [frame-probe](../ICP-React/tests/e2e/frame-probe.ts) 中的 `yuvAtStop.acknowledged`。单路 WASM 首张 112 到页的同一任务内关闭，旧组合返回时为 0，新组合为 1。还要核对没有画出这张旧图、原位重开能出图、总接收和总确认一致。

### 36. 语音最后半块为什么会留到下一句

8 kHz 单声道每 20 ms 收到 160 个采样，播放器正常凑够 320 点才提交给 Web Audio。若最后只剩 160 点，或追赶时重叠了一部分周期，尾部可能再也凑不齐 40 ms。上级已收到完整 PCM（脉冲编码调制采样），本地扬声器仍可能缺最后一个音节。

候选的 [scheduleNext](../ICP-React/src/sdk/audio/adaptive-output.ts) 沿用主线程原有的 20 ms 定时器，按 `AudioContext.currentTime` 检查最后一次非空输入。设备正在运行、至少 60 ms 没有新包且队列不足一块时，按剩余点数排程一次，不补静音。仍受原排程预算约束，失败也会恢复正常块长。设备暂停期间音频时钟不走，挂断时直接销毁，不能靠滞留节点补播。

[中英文回放](../ICP-React/tests/e2e/sdk-speech.spec.ts)在每段末尾附加 160 点弱信号，逐包核对原始回调，另从实际提交的音频缓冲中辨识尾标。`tailSamples` 为 160 才能确定完整排程，未识别时 `tailDelayMs` 记为 `null`。`peakAheadMs` 的 130 ms 上限只管已经排入音频设备时间轴的部分。未排队列、网络和声卡输出仍会影响听到声音的时间。

### 37. 关掉 VideoFrame 后为什么还要撤销绘制任务

解码 Worker 用 115 把已解码的 `VideoFrame` 句柄交给主线程。页端的零毫秒定时器只表示尽快执行，后台标签可能很久都轮不到。此时只关帧，定时器仍会保留对旧连接和回调的引用。另一个边界是播放器在同步绘制时触发挂断，原 `onclose` 会把外层连接变量置空，返回后继续通过它写入绘制耗时就可能抛错。

1. [queueVideoDraw](../ICP-React/src/sdk/bridge/video-draw.ts)把撤销函数记在当前连接。等定时器真正启动才读 `bitmap`，因为 [refreshPendingFrame](../ICP-React/src/sdk/bridge/frame-flow.ts) 可能已用同路更大序号的新帧替换它并关闭旧帧。只换已解码的输出，不改变压缩帧、参考帧或解码顺序。
2. 绘制前断开，先撤销任务，再通过 [closePendingFrame](../ICP-React/src/runtime/media/frame-owner.ts) 清空位置、解除忙标记并关闭当前帧。排程失败或登记尺寸时抛错也要归还尚未交出的句柄。115 不新增 131，软件帧 112 仍按原序号回 130。
3. 一旦任务启动，就解除撤销函数并以本次连接作为局部参数。取帧后先清空待绘位置，[renderFrame](../ICP-React/src/runtime/media/frame-owner.ts) 给多个同步消费者各自可关闭的克隆句柄，最后归还原帧。克隆共享图像数据。首个播放器挂断不会让下一位拿到已关闭的句柄，原统计仍能在本连接上结束。异步保存画面的场景不能直接套用这条规则。

在 `ICP-React/` 构建独立候选后运行 `npm run test:sdk -- --grep '十六路 115'`。观察[独立宿主](../ICP-React/tests/e2e/sdk-pending.ts)的 16 条旧连接待绘是否清空、新连接两个消费者是否各读取一次、两代连接是否只发原停止消息。另用 `--grep '16 个播放器'` 观察 `sdk-wall-*.json`。`worst.workMs` 是最慢间隔内前一批同步工作，`waitMs` 是返回到下一批开始的时间，包含主动等待和调度延迟。两者之和等于 `gap`。它们不能证明解码器、GPU 或显示器哪一段最慢。

### 38. 断档后如何区分数字静音和弱音

播放端只能可靠读到本路的 `AudioContext.currentTime`。若一段已排入设备的声音早已结束，而迟到包仍从静音开始，按原长度重新播放所有静音会继续推迟后面的声音。[shouldSkipQuiet](../ICP-React/src/sdk/audio/adaptive-output.ts) 只对 8 kHz 单声道、每包 160 点的本地播放副本生效。先确认连续六包都在 ±8 以内且已保留，队列耗尽、上次排程结束至少 120 ms。恢复时保留两个完整包用于起播，只有在首个 20 ms 窗口内又连续补进相同数字静音，才额外省去最多六包。此后仍按原来 160 ms 水位判断。设备暂停、显式时标、非标准块或一个点超过 ±8 都会中断连续静音计数。原始 PCM 透传和录音不经过这一步。

另一个门限仅用于节省计算。[belowEnergyFloor](../ICP-React/src/sdk/audio/period-overlap.ts) 利用方差不超过极差平方的四分之一。整包极差小于 512 时，任一 64 点窗口的交流有效值都小于原门限 256，可略过周期搜索，完整保留这段声音。极差刚好 512 时仍需原判定。用 `npm test -- tests/unit/adaptive-output.test.ts` 可核对偏置方波、极弱信号、单包迟到与设备暂停。`gapQuietFrames` 是 `skippedQuietFrames` 的子集，统计缩短量时不要重复相加。

### 39. 关掉 AudioContext 后为什么还能找到旧播放器

纯语音点呼可走页面主线程的共享 WASM。每包 20 ms 的 G.711 A 律负载是 160 字节。原播放器把整包 RTP 复制到模块堆，解析器同步输出 160 个 16 位 PCM 采样。页端复制 320 字节交给透传，再把独立的采样副本交给播放队列。原始分配在 `play` 的 `finally` 归还。媒体通知可同步挂断，此时返回后不能再给已经销毁的播放器喂数据。

浏览器音频上下文关闭与 WASM 函数表解绑是两件事。锁定的 .090 把绑定了播放器的三个方法直接登记到函数表。模块长驻页面，函数可能一路保留到下次刷新。仅归还编号也不可靠，这份胶水的空闲列表允许其它用途复用编号，表中的旧函数仍可能存在。

[createDecoderCallbacks](../ICP-React/src/sdk/bridge/decoder-callbacks.ts) 每个页端模块只注册三个同步转发函数。原 `_InitDecoder` 仍在新建和恢复上一路时调用，成功后才换消费者。旧路最后清理时核对对象身份，避免清掉回调里刚开的新路。没有消费者时直接返回，无需等待下一包才释放旧引用。这里不改变专用解码线程、编码器、原生解码上下文分配或 cid 路由。

运行 `npm run test:sdk -- --grep '纯语音重开'`，再加 `--original` 对照。看 `dist/reports/decoder-*.json` 的函数表编号数 `slots`、初始化数 `initializations` 和透传错误数 `invalid`。Chromium 的 `reachable` 表示调试协议强制回收后仍能从弱引用取回的播放器数，Firefox 留空。线性内存长度没变化，只说明没看到扩容。

### 40. 第一帧还没到，挂断时要关闭什么

页端 WebCodecs 先异步询问浏览器能否配置指定编码。在结果回来前，包装对象已经创建，原生 `VideoDecoder` 还不存在。若关闭时只检查原生对象，能力查询恢复后就可能又申请一个解码器，再也收不到这次挂断。

[createPageDecoders](../ICP-React/src/sdk/bridge/page-decoder.ts) 在第一次等待前就标记该实例退出。[装配点](../ICP-React/build/page-decoder.ts)分别拦截迟到的能力查询、错误恢复和输出。正常解码仍按原关键帧要求与降级条件执行。已产生的迟到帧仍进原 `finally` 关闭，已配置的对象沿用先排空再关闭的顺序，排空失败也尝试关闭。另由[视图释放](../ICP-React/src/sdk/bridge/player-view.ts)撤销提示定时器、解绑画布恢复监听并保护同容器内其它播放器的节点。

用 `npm run test:sdk -- --grep '同屏重开|原生页端解码器'` 分两步观察。闸门测试在关闭后放行能力查询，检查构造数和仍挂载的按钮。原生测试检查实际状态 `closed`、同步递归挂断和迟到句柄归还。两项都不测服务器接通、GPU 硬解能力或网络吞吐。

在 .090 的 `audioAndVideo` 通道，`audioDecodedInWorker` 为真，主线程不加载该路的页端 WASM。压缩数据在 Worker 解码，主线程直接接收 112 或 115。此时 `useWebcodecs` 决定画布路径，仍要传回原值。无需额外构造一个接收不到压缩数据的页端解码器。运行 `npm run test:sdk -- --grep '16 个播放器'` 可以比较 `pageDecoders` 和实际 16 路绘制数，另用组合测试确认 Worker 仍有输出。这里统计原生对象个数，无法直接推断硬件解码会话或显存大小。

### 41. 为什么长周期只向前看 3 毫秒

8 kHz 单声道每 20 ms 是 160 点。比较两段 64 点波形时，单包内可容纳的最大偏移是 96 点。若偏移是 120 点，只需再借上一包最后 24 点去判断相关性。这样不用等下一包，不改已经排程的声音。比较的是播放采样，不能把 RTP 序号或透传字段当设备时间。

[LongPeriod.match](../ICP-React/src/sdk/audio/long-period.ts) 仅在积压至少 500 ms、同包未命中且输入连续时尝试。去直流后核对有效值、功率比例和相关系数，再排除实际混合段平方差过大或中段峰值突出的候选。最终只在本包做 40～63 点线性重叠，首尾采样保持原值。与短周期共用每包新增 20 点的额度。弱音、间隔达到 60 ms、设备状态变化、切换输入和停止都会断开短历史。普通水平按原 350 ms 启动、180 ms 结束追赶。

用 `npm test -- tests/unit/long-period.test.ts tests/unit/adaptive-output.test.ts` 看确定性波形与反例，用 `npm run test:audio -- --grep '排程分项'` 看包内提示音。`longPeriodFrames` 已算在 `shortenedFrames` 里。透传字节和排程完整性可自动核对，实际说话是否清晰仍需听测。

### 42. 16 路一起画为什么不能只看最慢一批

[独立显示测试](../ICP-React/tests/e2e/sdk-wall.spec.ts)在页面主线程每次给 16 个播放器各送一个已经解码的 I420 帧句柄。每路从 1920 × 1080 缩到 320 × 180。播放器用完关闭句柄，测试最后再释放 16 份原始输入。目标每 40 ms 一批，错过节拍不补发，避免把积压的送帧请求变成下一次突发。

用同一个 `performance.now()` 时钟记下每批的起点、同步工作时间和交给定时器的计划等待。[wallTiming](../ICP-React/tests/e2e/sdk-wall-timing.ts) 在 Node 端用相邻两批的起点之差算出 `intervalMs`。扣掉克隆、绘制调用和检查关闭所用的 `workMs` 才是实际等待 `waitMs`。其中有主动等待，只有超出 `requestedMs` 的部分才记入 `lateMs`，提前返回的部分单列为 `earlyMs`。例如工作 24 ms、计划等 16 ms、下批在 45 ms 后启动，实际等了 21 ms，迟到 5 ms。最后一批没有下一个起点，只能计入工作耗时。

执行 `npm run test:sdk -- --grep '16 个播放器'`，在 `dist/reports/sdk-wall-*.json` 中用 `worst.batch` 对照 `timeline` 的同号记录。再看 `afterFirst` 去首批与 `steady` 起点满一秒后的两组统计。首次画布提交可能延后几批才影响唤醒，去掉第一批不一定能把它隔开。若首秒后仍有长间隔，分别查同步工作和迟到是否超出 40 ms。两者可在同一批超期，次数不能相加。[三轮对照](validation.md#16-路独立显示的逐批间隔)仅反映页面交付节奏，无法推断物理屏幕刷新、GPU 瓶颈或完整解码链的流畅度。

### 43. 可以复用哪一段播放内存

多窗口 .090 免插件的下行 PCM 在页面主线程进入 `MspPlayer.handleAudioData`。原上级通知先拿到独立的字节，播放器再按原规则把 8 kHz 单声道的 16 位整数采样交给 [initPcmOutput](../ICP-React/src/sdk/audio/pcm-output.ts)。每 20 ms 一包有 160 个点。播放副本在本路的环形队列内变成浮点数，正常凑齐 320 点排一个 40 ms 块。原录音和上级回调都不借用这里的内存。

[takeInto](../ICP-React/src/runtime/media/pcm-ring-buffer.ts) 把队首复制到本路工作区。读到环尾最多分两段复制，按实际取出的完整声道帧推进读指针和已知时标。容量不足先报错，不消耗输入。`take()` 仍返回独占数组。短尾只有一部分有效，消费时必须遵循返回的帧数，否则上一块残余会被重复播放。

[scheduleNext](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts) 在调用浏览器前临时移走工作区引用，同步填好各声道后才归还。排程失败累计失败帧，`finally` 归还工作区。挂断后不再挂回。浏览器按 `AudioContext.currentTime` 在将来播放，每块仍须有独立的 `AudioBuffer`，提前改写可能破坏已经排入的声音。自然播完清掉 `onended` 并断开节点。挂断还要停止未完节点，断开旧定时回调持有的调度器，最后让原播放器关设备。

暂停设备与暂停收包应分开验证。设备暂停时音频时钟可能停走，期间完全没来包就无法靠 `push` 发现。自适应候选在 [resetOverlap](../ICP-React/src/sdk/audio/adaptive-output.ts) 收到设备状态变化时清掉旧静音和周期匹配历史，不清掉已排队的语音。恢复后重新保留六包数字静音，即 120 ms。用 `npm test -- tests/unit/pcm-audio-scheduler.test.ts tests/unit/adaptive-output.test.ts` 观察模拟一分钟内的临时数组次数及恢复后的 960 点。用 `npm run test:sdk -- --grep '设备无收包'` 观察独立包的真实音频节点及上下文状态。这些数只反映本地排程与资源归属，不能换算成扬声器或网络延迟。

### 44. 上级在音频通知里挂断，下一行还能继续播放吗

多窗口 .090 的解码 Worker 通过消息 114 把 PCM 交给页面主线程。开启透传时，原处理器先把独立的字节副本交给上级，再把原包交给本地播放器。这两个动作在同一次调用内完成。若上级在收到第一包时就挂断，返回时原连接可能已经置空。直接读它的播放器列表会抛错，按相同的媒体编号找新连接又可能把上一通的声音交给下一通。

[capturePcmListeners 和 playDecodedPcm](../ICP-React/src/sdk/bridge/pcm-delivery.ts) 在通知前先记住连接和本次接收者。通知按原路径同步返回后，[withPcmDelivery](../ICP-React/build/frame-flow.ts) 先核对同一连接，播放前还要核对播放器仍在。单窗口只借用对象，多窗口只复制对象引用，不复制播放用的音频。挂断时结束本次本地交付，不重发通知，也不会为迟到的包重建播放器。播放器仍用原来的四个参数，第三项不能当作音频时钟。

视频的检查时机是定时任务开始同步绘制时。假设原列表为甲、乙、丙，甲绘制后移除自己和丙，再加入新窗口。直接递增下标会跳过已移到第一位的乙，把甲这批画面给新窗口。[visitYuvPlayers](../ICP-React/src/sdk/bridge/yuv-draw.ts) 与 [renderFrame](../ICP-React/src/runtime/media/frame-owner.ts) 都先固定这批对象，再核对成员。旧乙仍能看到本帧，新窗口从下一帧开始。112 在本轮共享只读 I420 像素，最后向原 Worker 回一次 130。115 为每个同步读者克隆独立的帧句柄，读完关闭，最后归还原句柄。这个边界不改压缩帧、关键帧等待或解码降级。

运行 `npm run test:sdk -- --grep '透传中挂断'`，核对合成 112 的序号 7、8 各确认一次，两批 115 的 6 个句柄全部归还。再用[完整组合](build-contract.md#独立-sdk-与工作台组合)运行 `npm run test:bridge -- @options --grep '点呼第一包'`。检查 `dist/reports/pcm-call-*.json`，点呼的通知内挂断后没有播放入队，随后同号入会的四包依次经过通知、播放器、播放入队。这里保留实际 RTP 和解码线程，送包、业务接通和上级回调由本机模拟。

### 45. 点呼的声音晚了一秒，怎么区分是哪里在等

[feedCallAudio](../ICP-React/tests/e2e/call-timing.ts) 在模拟器的 RTP Worker 中按首包起每 20 ms 一个节拍送入 8 kHz 单声道 G.711 A 律包。1 包有 160 点，从第 80 点起用正负 24 写入包序号。六秒组只需 9 位，二十四秒组用至第 90 点，避开起播时前 16 点的淡入。这种弱音高于数字静音门限，又不足以触发周期重叠。静音组每秒后半段改用 A 律数字静音，解码为 +8，不插序号。上行不请求设备，下行把播放器增益设为零，不录音。

解码 Worker 交付 114 后，页面上的 [observeCallTiming](../ICP-React/tests/e2e/call-timing.ts) 在 `feed` 入口核对原始采样，再从 `AudioBufferSourceNode.start` 前的声道副本读出标记。线程间以 `performance.timeOrigin + performance.now()` 对齐，只保存相对毫秒。记录每个标记时，把该节点的起播时间减去 `AudioContext.currentTime`，换成毫秒加到观察时刻。正常一个块包含两包，第二包在常速时要再加 20 ms，单独的变速实验还要除以节点实际倍率。这里记录的是排程计划，设备时钟粒度、浏览器隐私取整和测试探针会带来误差。

| 同一标记的时间段 | 报告字段 | 可能包含的等待 |
| --- | --- | --- |
| 名义节拍到实际投递 | `sourceLateMs` | 合成源定时器误差或刻意推迟送包。保留早到的负值 |
| 实际投递到页面播放入口 | `toPageMs` | 本机 RTP、解码、跨线程消息和主线程排队 |
| 播放入口到提交播放块 | `toSubmitMs` | 第 51 包的测试阻塞、等满块、未排程队列和计时器 |
| 提交到包在块内的计划起点 | `aheadMs` | 浏览器已排程的声音、起播提前量与块内偏移 |

逐包有 `totalMs = toPageMs + toSubmitMs + aheadMs`，再加 `sourceLateMs` 得到 `fromTickMs`。分位数不能直接相加。`peakAheadMs` 量的是已排程到播放块末尾的最大时长，不能覆盖仍在等提交的声音。标记数与输入序号必须一起看，缺失的声音不能记作零延迟。

用[复测命令](build-contract.md#视频点呼下行计时)比较 `quiet` 与 `delivery`。前者占用主线程，后者只推迟送包。两者在首包后第 1 秒制造 1200 ms 中断，但延迟出现的时间段不同。再看连续弱音的 `stall`，即使排程峰值已受限，未排程队列仍可能让最后一包延迟一秒以上。[实测记录](validation.md#视频点呼下行计时)不包含网络、麦克风、上行编码、扬声器或可懂度。

生成 `dist/reports/call-timing.html` 后，在「主线程阻塞 · 连续弱音」中把滑块拖到末端。用同轮的原件和候选相互比较。若候选的绿色排程段很短，蓝色待提交段仍很长，说明等待还在播放器中。切到「有静音」再试，曲线空白处是没有标记的数字静音。图上从名义节拍计时，表中还提供从真实投递时刻计时的结果，两者之差就是投递前的误差或刻意推迟的时间。

### 46. 已经保留所有弱音包，为什么还是不能直接启用提速

一个 40 ms 的播放块装有两包单声道 8 kHz PCM，共 320 个采样。播放器主线程必须先等它们可供提交，再由 Web Audio 处理。把节点的播放倍率设到 16/15，整块的计划时长就从 40 ms 变为 37.5 ms。即使每块都能这样做，播放 16 秒的原始输入也只能缩短 1 秒，不能在主线程刚恢复时立刻补回丢掉的时间。

[WeakBlockPace.rate](../ICP-React/src/runtime/media/weak-block-pace.ts) 只装入独立实验。调度器将本块、尚未排程的 PCM 和已排程提前量相加。积压至少 500 ms、连续三个合格整块时，前两个常速，第三个起每次减去原块时长的 1/64，上限 4/64。回落到 180 ms 或遇到静音半块、强采样、周期信号、非有限数值及短尾立即恢复常速。断档重新累计，暂停、带时标或变长输入所在的旧队列先常速排空。原有数字静音省略、周期重叠和 1500 ms 硬上限仍单独生效，不能推断任意长中断都能保留全部声音。

每半块至少一个点大于数字静音 ±8，整块绝对峰值不超过 128，单位为有符号 16 位采样值。低电平也会有音高。实验先扣除两段各自的直流偏置，在相隔 1～120 个点的区间检查归一化正相关。达到 0.8 时放弃本块提速。早期直接加速弱正弦使 200 Hz 变成约 213.33 Hz，加上判定后两款浏览器的离线输出回到 200 Hz。声音复杂时仍可能误判，不能把这个筛选当作语音识别或保音高算法。

[调度器](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts) 同步借用每路浮点工作区，读取后复制到独立的 AudioBuffer，原媒体通知、采集和录音字节不经过提速。一次性播放节点使用设备接受的实际倍率，排程结束点为起点加原时长除以倍率。自然结束就摘回调并断开，出错释放失败节点，挂断清空队列和追赶计数。上层继续负责关闭音频上下文。没有引入跨路共享音频设备或后台计时器。

按[构建规范](build-contract.md#连续弱音的恢复实验)运行，在 `call-recovery.html` 点「定位到实验组恢复点」，按左方向键。查看两包之间「名义合计」从达到 200 ms 到持续低于 200 ms 的变化。数值显示到一位小数，判定使用未取整的记录。这是整段观测结束后的回看指标，与 SDK 退出时使用的 180 ms 队列水位含义不同。另打开 `weak-audio-*.json`，用 `renderings` 检查两种输出采样率下的频率，用 `disconnected` 与 `atStop` 检查挂断时归还的节点数。见[本机验证](validation.md#连续弱音的恢复实验)。

## 47. 等待设备时挂断，谁来收走还没登记的播放器资源

旧版多窗口 .090 收到 3003 或 3006 后，页面会先创建收包和解码用的两个专用 Worker，再等容器、摄像头、麦克风及解码能力。直到播放器构造完成，页面才把连接、采集器和播放器写进按 `cid` 查找的媒体表。等待期间用户已挂断，查不到这一行，单靠媒体表无法回收资源。连续打开会议或电话时，可以留下多组尚未开始解码的线程。

[withVideoWaiting](../ICP-React/build/bridge-source.ts) 只为完整组合的上述处理器标注等待阶段。[installOpeningRelease](../ICP-React/src/runtime/media/opening-release.ts) 在页面主线程保存每次创建的记录。原生设备申请、画面探测和 DOM 轮询都在各自原来的时钟下完成。等待时挂断会按以下顺序处理。

1. 先从等待表摘掉本代，标记尚未发送编解码初始化。只移除 SDK 本次新建且仍在原父节点下的预览。若等到初始化开始才登记预览，构造函数抛错时会留下黑框。
2. 停止已取得的采集器。授权框不一定能关闭。若用户稍后允许设备，播放器的 [prepare](../ICP-React/src/sdk/bridge/capture-lifecycle.ts) 会停掉迟到流中不属于当前流的音轨和视频轨。后面已失效的处理器不能再次启动采集、挂载播放器或按号码清理新路。
3. 两个线程仍分别收到原消息 `{ type: 101 }`。空闲解码器没有初始化，无需等待退出回报。收包线程仍要清网络和定时器，沿用原私有端口确认和 500 ms 的本地兜底。主线程同步交还原消息通道。这里没有转移任何帧或改变关键帧、解码和重试策略。

开始构造播放器后，播放器即将写入原媒体表。此时回调中同步要求挂断要让当前挂载任务先结束，再走原关闭入口。还没到已核对的等待点时，先记下请求，原 60 秒兜底仍在。容器一直缺失时，独立执行原有的三秒轮询并给上级一次 `onMediaNotify`。不能用线程已经退出推断通知应该被撤回。

按[复测说明](build-contract.md#等待中挂断与同号重开)查看 `video-cancel-*.json`。在 `permission` 行，`blocked` 时旧任务还没返回，`live` 应为 0，尚未交给 SDK 的两条合成轨道仍为 `live`。新路挂载后再放回旧结果，`reopened.tracks` 应都为 `ended`，`reopened.mounted` 为 1。另查 `video-failure-*.json` 的 `missing` 和 `closed` 两行，比较通知的字段和等待毫秒数。见[本机验证](validation.md#等待中挂断与同号重开)。

## 不改代码也能做的阅读练习

打开 [模拟监控统计函数 statsTick](../eSDK_JS/JS_DEV/Multi-Window/html/js/mock-monitor.js#L1092)，找出 `fedCount`、`decTotal` 和 `backlog`。

假设累计输入 250 帧，统计到解码输出 225 帧，页面显示“积压 25 帧”。能据此断定播放器落后 1 秒吗？

**还不能。** 如果 25 帧都在排队，按 25 帧/秒可粗估为 1 秒。如果这 25 帧已在解码前丢弃，最新画面仍可能紧跟输入。先看最近输入与输出的同源时间戳差，再核对解码队列、丢帧和绘制耗时。模拟页的 [打包链路计数](../eSDK_JS/JS_DEV/Multi-Window/html/js/mock-monitor.js#L980) 甚至可以在禁用绘制时继续计数，因而不能单凭解码 FPS 判断画面是否流畅。

在 `ICP-React/` 下先执行 `npm run build`，再依次执行 `npm run test:flow` 和 `npm run test:compare`。对照 [playbackDelta](../ICP-React/tests/e2e/playback-sample.ts) 及 `dist/reports/render.json`，看看禁绘时的 `feedFps`、`receiveFps`、`drawFps`。模拟器每次 [feedTick](../ICP-React/vendor/sdk/js/mock-monitor.js#L1032) 给每路送一帧，由主线程定时器调度。目标 25 fps 与实际送入速率可能不同。

想先从简化的浏览器编解码入手，可以读[离线校准图的生成与释放](../ICP-React/src/runtime/media/README.md)。各组结果、运行条件和限制见[验证记录](validation.md)。
