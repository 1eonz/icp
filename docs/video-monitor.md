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

可对照 [源码中的确认发送点](../eSDK_JS/JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js#L1161) 与 [多窗口 Demo 副本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L5652)。备份中的后者缺少 WebCodecs 帧的对应确认。是否造成实际积压，需要在运行时对照消息和内存趋势。

## 不改代码也能做的阅读练习

打开 [模拟监控统计函数 statsTick](../eSDK_JS/JS_DEV/Multi-Window/html/js/mock-monitor.js#L1092)，找出 `fedCount`、`decTotal` 和 `backlog`。

假设累计输入 250 帧，统计到解码输出 225 帧，页面显示“积压 25 帧”。能据此断定播放器落后 1 秒吗？

**还不能。** 如果 25 帧都在排队，按 25 帧/秒可粗估为 1 秒。如果这 25 帧已在解码前丢弃，最新画面仍可能紧跟输入。先看最近输入与输出的同源时间戳差，再核对解码队列、丢帧和绘制耗时。模拟页的 [打包链路计数](../eSDK_JS/JS_DEV/Multi-Window/html/js/mock-monitor.js#L980) 甚至可以在禁用绘制时继续计数，因而不能单凭解码 FPS 判断画面是否流畅。
