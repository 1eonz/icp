# 开源音视频项目与 ICP 媒体链路知识库

> 更新日期：2026-12-23
> 适用工程：`ICP-React/` 免插件 SDK、`eSDK_JS/` 兼容基线
> 复核起点：ICP-React 第一阶段基线提交 `2ec1a39`
> 研究范围：多路监控、视频会议、视频点呼、RTP/WebRTC 媒体传输、浏览器解码、资源释放和内存稳定性

这份文档用于交接和后续复测。它把成熟开源项目公开的设计和 ICP 当前实现放在同一张图上，帮助后续开发者判断一个优化是否有先例、会改变哪条兼容边界、应该怎样验证。

## 先看结论

成熟项目的流畅和低延迟来自一组互相配合的约束，而不是某一个“更快的解码器”。本评审把服务器、MSP、现有业务协议和网络媒体流作为冻结边界。第一阶段还配套重建页端和 Worker WASM，因此可以评估外部协议兼容，不能把整份 integrated 运行包描述为严格的纯 JavaScript 变更。页面与 Worker 之间的私有消息可以配套变化，但不能变成新的外部协议：

1. **每路媒体都有明确的所有者和上限。** RTP、解码、渲染和音频播放之间使用每路队列或固定槽位；队列满时按实时业务丢弃可恢复内容，不能无限等待或无限缓存。
2. **新鲜度优先于完整性。** 直播画面通常保留最新帧、关键帧和必要的重传数据；过期预测帧、过时 NACK 或慢消费者数据会被丢掉。会议音频的策略不同，不能直接套用视频丢帧规则。
3. **生命周期是状态机。** 关闭必须幂等，取消、断开队列、关闭端口、等待 Worker、释放解码器和移除拓扑引用都有明确顺序。迟到回调需要代号、端口对象或存活状态校验。
4. **恢复依赖现有流语义。** 解码器重建后等待随机访问帧；只有原有协议已经提供并且旧代码已经使用的反馈、重传或缓存才能继续沿用。当前迁移不新增 PLI/FIR、GOP、NACK、码率或服务器端点，也不改 RTP/WSS 字节。
5. **内存稳定靠可观察的上限和持续回归。** 共享缓冲、线程本地暂存、对象池、引用计数、弱引用、watchdog 和指标可以减少泄漏机会，但不能证明“永不泄漏”。成熟项目的变更记录仍然持续修复会话、定时器、发布失败和关闭路径上的泄漏。

对 ICP 的直接结论是：当前免插件链路已经采用了其中一部分关键原则，尤其是每路 Worker、Transferable 数据、关键帧门控、代号校验和停止确认。下一步可在不改变服务器、MSP 和网络媒体格式的前提下，把**队列水位、丢弃原因、慢消费者、长时间回落和失败路径**变成可复测指标，并以完整浏览器运行目录作为灰度和回退单元。

## 如何阅读证据

文中结论分三类：

- **开源源码证据**：链接到项目官方 GitHub 文档或源码。上游默认分支会变化，复查时应记录提交号和读取日期；本文链接用于定位设计，不把当前网页视为 ICP 的运行依赖。
- **ICP 静态证据**：链接到本工作区源码和文档，表示代码中已经存在相应机制或约束。
- **ICP 本地实测**：来自 `docs/media-review.md`、`docs/validation.md` 等已有记录，表示在本机合成流或浏览器中观察到的结果。它不代表真实服务器、真实设备或长时间现场结果。

第一阶段评审记录了 `npm run verify:protocol`、`npm run verify:integrated`、`npm run test:wasm-sessions` 和 `npm run test:integrated` 的实际结果。协议命令检查 3 套锁定组合的消息表及静态收发分支；integrated 校验通过 37 项运行清单、8 项改件，并编译检查内部消息路由。`test:wasm-sessions` 对当前 page64/worker64 与选定旧供件比较合成 RTP、PCM、I420 输出摘要、媒体时标和释放结果，结果通过，每组 48 个音频输出和 15 个视频输出；RTP 入堆合成对照显示分配次数由 51,000 次降至 1 次。`test:integrated` 的本地浏览器套件 51 项通过，包含监控断线恢复、原 `cid` 释放、16 路合成显示和资源停止场景。该套件使用本地业务端口替身、拦截的 WebSocket 和合成输入。这些结果不证明真实服务器字段/回调时序、所有设备编码配置、产品浏览器帧率、生产容量或长期无泄漏。

对外契约的证据仍分层看待：`build/api-coverage.ts` 静态比较 314 个 SDK dispatch 方法签名，无法替代请求序列化和现场回调联调；浏览器媒体测试用本地业务端口替身、拦截的 WebSocket 和合成流。真实平台和设备没有在本轮测试中连接。

本轮新增的浏览器候选排序和许可证核对见[浏览器端方案适配度排序](#浏览器端方案适配度排序)与[许可证和维护活跃度复核](#许可证和维护活跃度复核)。开源项目的公开性能说明只用来定位设计，不与 ICP 本机测试数字直接比较。

本轮开源源码复核固定到以下提交，后续可按提交重现具体实现：

| 项目 | 固定提交 |
| --- | --- |
| LiveKit | [`98929e9`](https://github.com/livekit/livekit/tree/98929e9e5cdb242a7a392503c124f34cdbebfd77) |
| mediasoup | [`5162b81`](https://github.com/versatica/mediasoup/tree/5162b81ea7035de6d7ead564a704e6c72b941c76) |
| Janus | [`0ff90f7`](https://github.com/meetecho/janus-gateway/tree/0ff90f7142aa16526a354d8b178c9a35699c344f) |
| Pion WebRTC | [`e24ba76`](https://github.com/pion/webrtc/tree/e24ba76d88dd9f66f5417ecedb1170c225ef9925) |
| MediaMTX | [`c235c47`](https://github.com/bluenviron/mediamtx/tree/c235c472cc9230e06ee23313ee31b43c24f8d01d) |
| go2rtc | [`d9f8b7a`](https://github.com/AlexxIT/go2rtc/tree/d9f8b7ab499831d312135a34bd5ed6d03cd776dc) |
| ZLMediaKit | [`0629d2a`](https://github.com/ZLMediaKit/ZLMediaKit/tree/0629d2ad72cda3b339b16e1f82042c939b63b2bb) |
| Frigate | [`8c5c9c9`](https://github.com/blakeblackshear/frigate/tree/8c5c9c9da5e482fb5d9c4bb1c4f36f2fb463a251) |
| SRS | [`5737819`](https://github.com/ossrs/srs/tree/5737819fefed695a977556e7e79fdaf4ce2d61e8) |

开源项目和 ICP 的职责边界不同。LiveKit、mediasoup、Janus 更偏向服务端 SFU 和 RTP 转发；MediaMTX、ZLMediaKit、SRS 更偏向媒体服务器和协议转换；Frigate 偏向监控采集和分析；ICP 还必须保留旧 SDK 的业务字段、回调顺序、`cid`、窗口关系、WSS 和 WASM 交付路径。因此，下面的“借鉴”只用于客户端资源管理、诊断和验证设计，不能把服务端能力带入本阶段，也不能直接复制代码或改变协议。

## 浏览器端方案适配度排序

以下排序衡量候选与 ICP 现有输入、编解码和浏览器 Worker 链的接近程度。它不表示性能排名。没有对这些项目和 ICP 做同设备、同码流的基准测试，公开 README 的帧率和低延迟描述不作为实测结论。

| 顺位 | 候选 | 协议和输入 | 编解码与浏览器运行 | 多路和资源观察 | 许可与维护 | 对 ICP 的判断 |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | ICP 当前 WebCodecs + WASM 路径 | 保留现有媒体 WSS、RTP 分包、负载号与旧回调 | H.264/H.265 使用 WebCodecs 能力探测并逐级回退，H.265 长 GOP 另有 WASM 软解路径。PCMU、PCMA、AMR-NB 继续由当前 WASM 会话处理 | 每路 RTP/解码 Worker 与原生状态分开，同页可共享只读编译结果。短期线程和帧回收已有本机验证，完整 16 路与长稳仍缺现场证据 | 沿用已有供件，本轮未新增依赖，既有第三方授权仍需核查。实际编码专利与平台授权仍另行核对 | 直接适配度最高，也是当前基线。已有验证显示长 GOP、浏览器解码能力差异和逐路资源约束需要保留分档处理 |
| 2 | [Jessibuca v3](https://github.com/langhuihui/jessibuca/tree/edddf5bb3caebf70056afa8404f8ac2419cb034a) | README 列出 HTTP-FLV、WebSocket-FLV 和配合 Monibuca 的私有 WebSocket 裸流。不是 ICP RTP 输入 | README 列出 H.264、H.265、PCMA/PCMU、WebCodecs、MSE、WASM 回退和 Worker 解码。功能表没有列 AMR-NB，不能据此假定其完全不支持 | 列出多实例和 Worker。多线程 WASM、SIMD 优化位于 PRO 特性表，不能算作开源版保证。公开文档没有与 ICP 同规格的 9/16 路内存、关闭和长稳数据 | GPL-3.0。默认分支 `v3` 最近提交为 2026-12-13 | 作为浏览器播放架构和低延迟丢帧策略的参考最有价值。FLV/私有裸流、播放器生命周期和 GPL 条款使其不能直接替换 ICP |
| 3 | [mpegts.js](https://github.com/xqq/mpegts.js/tree/34dd0d3bacb01e402e1ea3096cc5e1e3913e4cea) | HTTP/WebSocket 上的 MPEG-TS 或 FLV，转封装成 fMP4 后送入 MSE。不能直接消费 ICP RTP | README 列出 H.264/H.265 与若干容器音频格式。解码交给浏览器 MSE，支持受限环境中的 Worker MSE。没有列 PCMA 或 AMR-NB | 每个播放路由过 MSE 和 video element。README 提供约 10 MiB JS heap 的实例估计，但未构成多路端到端实测 | Apache-2.0。`master` 最近提交为 2026-11-18 | 适合参考浏览器容器和 MSE 背压，不覆盖 ICP 的 RTP 组帧、G.711/AMR 会话或现有 WASM 生命周期 |
| 4 | [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/60210d087f9848852e923d49c18027ff18896da2) | JavaScript 将数据交给 FFmpeg WASM 虚拟文件系统和 Worker 命令。把持续 RTP 小包接入会增加适配与复制 | 解码能力由发布 core 的实际 FFmpeg 配置决定。FFmpeg 上游可包含 H.264、HEVC、G.711 和 AMR 相关解码器，但不能推定某个 ffmpeg.wasm core 已编入这些功能 | 多线程 core 依赖 SharedArrayBuffer 和跨源隔离条件。每个独立 core 的线性内存、Worker 和文件系统成本需另测 | ffmpeg.wasm 仓库许可为 MIT，该提交的 core 与 core-mt 均声明 GPL-2.0-or-later。README 标记 experimental。`main` 最近提交为 2026-12-21 | 适合作为格式覆盖、离线样本解码和故障对照工具，不适合作为当前多路低延迟 RTP 主路径 |
| 5 | [libde265](https://github.com/strukturag/libde265/tree/4fb298ec1af0686211dc2def73f4f41c2ce19ce5) | C API 解码 HEVC 码流，RTP 分片、重排、音频、播放和业务协议仍需 ICP 自己处理 | 上游支持 HEVC Main/Main 10 与扩展范围，仓库不是面向 ICP 的完整浏览器播放器。是否可用的 Emscripten 构建需单独核对 | 支持 WPP 与 tile 并行，但不能把原生 Linux 基准外推到浏览器 Worker 或多路 WASM | 库 LGPL-3.0，示例 MIT。`master` 最近提交为 2026-09-29 | 适合读 HEVC 解码器或作为隔离研究对象，协议和资源边界离当前产品链最远 |

### RTP 分片和 AMR 编解码专项参考

以下两项只覆盖单个环节，按专项选择，不与完整播放器混排。日期取 GitHub 默认分支最近提交，核对时均未归档，近期提交较少。

| 专项 | 核对结果 | 对 ICP 的限制 |
| --- | --- | --- |
| [Streamedian](https://github.com/Streamedian/html5_rtsp_player/blob/7cbd55348296c972d721a8717f367cca40874c0f/README.md)，2024-01-18，[Apache-2.0](https://github.com/Streamedian/html5_rtsp_player/blob/7cbd55348296c972d721a8717f367cca40874c0f/LICENSE) | [RTP 载荷解析](https://github.com/Streamedian/html5_rtsp_player/blob/7cbd55348296c972d721a8717f367cca40874c0f/src/client/rtsp/rtp/payload/parser.js)按 H.264、AAC 分派，再封装为 MP4 片段交给浏览器。适合对照分片边界 | 依赖 RTSP WebSocket 代理，README 另要求代理许可文件。此解析入口不能证明能处理 PT 104、8、114。每路转封装和媒体缓冲要单测，不引入代理 |
| [BenzAMRRecorder](https://github.com/BenzLeung/benz-amr-recorder/blob/c9433e9debf6899921acf910e3e0ccc8a81c2e78/README.md)，2022-09-27，[MIT](https://github.com/BenzLeung/benz-amr-recorder/blob/c9433e9debf6899921acf910e3e0ccc8a81c2e78/LICENSE) | [录音器](https://github.com/BenzLeung/benz-amr-recorder/blob/c9433e9debf6899921acf910e3e0ccc8a81c2e78/src/BenzAMRRecorder.js)处理 8 kHz AMR-NB，按编解码任务创建 Worker，正常回信后终止。适合对照离线录音 | 整段声音和每 20 ms 一包的连续会话有不同状态。不能按包创建 Worker，也不能从根许可推断内嵌编解码实现的授权。无视频或 PCMA 能力依据 |

### 浏览器源码与资源释放

- [Jessibuca Worker](https://github.com/langhuihui/jessibuca/blob/edddf5bb3caebf70056afa8404f8ac2419cb034a/src/worker.js)可查积压时的 dropping 状态、帧关闭和渲染资源销毁。[WebCodecs 模块](https://github.com/langhuihui/jessibuca/blob/edddf5bb3caebf70056afa8404f8ac2419cb034a/src/decoder/webcodecs.js)有 AVC 配置解析和解码器关闭。不能把 PRO 列表当作开源版 HEVC 硬解的证明。ICP 在压缩帧层必须区分参数集、随机访问起点和续片，已解码画面才可按显示需要覆盖。
- [mpegts.js 播放线程](https://github.com/xqq/mpegts.js/blob/34dd0d3bacb01e402e1ea3096cc5e1e3913e4cea/src/player/player-engine-worker.ts)分别销毁媒体源控制器和转封装器。MSE 指媒体源扩展，浏览器接管缓冲和解码。需分别验证具体 MIME 与编码组合、Worker 中的 MediaSource 和主线程路径。即使 JS 堆很小，视频元素和浏览器解码表面仍占资源。
- ffmpeg.wasm 的 [JS 接口](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/60210d087f9848852e923d49c18027ff18896da2/packages/ffmpeg/package.json)声明 MIT，[单线程](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/60210d087f9848852e923d49c18027ff18896da2/packages/core/package.json)和[多线程](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/60210d087f9848852e923d49c18027ff18896da2/packages/core-mt/package.json)核心均为 0.13.0、GPL-2.0-or-later。[接口实现](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/60210d087f9848852e923d49c18027ff18896da2/packages/ffmpeg/src/classes.ts)分开处理输入转移、文件删除和 Worker 终止。离线试验应先核对实际二进制的编解码器清单，再按方向试编码和解码，分别核算仍留在虚拟文件系统的内容和堆容量。
- [libde265 API](https://github.com/strukturag/libde265/blob/4fb298ec1af0686211dc2def73f4f41c2ce19ce5/libde265/de265.h)区分归还当前图片与销毁整个解码上下文。若跨线程绘制，不能把已归还的图像指针交给异步回调。Main 10 输出也不能按当前 8 位 I420 平面直接读取。

ICP 下行见[页面选档](../ICP-React/src/sdk/noplugin/page/decode-policy.js)。当前 Firefox 的 H.265 直接选 WASM，其他环境还需区分安全上下文、具体配置探测、首帧输出与连续出图。上行见[采集器](../ICP-React/src/sdk/noplugin/player/player/video-capture.js)，H.264 原生编码与软件回退需要分别核对分包、序号和时标。候选支持 H.265 播放不能推导出 ICP 可发送 H.265。PCMA 是 G.711 A 律，AMR-NB 是窄带自适应多速率编码，两者都要核对原有载荷与解码历史。Safari、移动 WebView 和实际硬解并发上限尚未实测。

### 按场景借鉴的开源架构顺序

直接播放器项目之外，原先核对的九个服务端或网关项目按 ICP 可借鉴的客户端原则分组。它们都不是同协议替换方案。

1. **MediaMTX 与 go2rtc**：先看慢消费者队列上限、丢弃计数、轨道隔离和父子资源关闭。这些原则能映射到本地 RTP 队列和连接所有权。
2. **LiveKit 与 mediasoup**：看发送节拍、Worker 隔离、关闭状态和队列边界。服务端 NACK、pacer、pause/resume 不能移植成 ICP 新信令。
3. **Janus 与 Pion**：看单次销毁、状态检查、固定容量恢复队列和缓冲区返还。它们的锁和 Go/C 运行时语义不等于浏览器 Worker/WASM。
4. **Frigate**：看固定帧槽、慢消费者统计和 watchdog。FFmpeg 子进程的 kill/join 流程不能照搬成浏览器的终止顺序。
5. **ZLMediaKit 和 SRS**：看 GOP/缓存所有权、异步关闭和历史故障清单。服务器侧关键帧缓存、协议转换和 NACK 都越过当前兼容边界。

## 许可证和维护活跃度复核

2026-12-23 直接核对 GitHub 仓库的根许可证文件和默认分支最近提交 Atom feed。固定 SHA 的源码设计依据见上表之前的[提交清单](#如何阅读证据)。最近提交时间只是维护活动的一个信号，不能代替 release、CI、依赖更新和安全响应检查。

| 项目 | 默认分支 | 根许可证 | 最近提交 feed 更新，UTC | 官方核对入口 |
| --- | --- | --- | --- | --- |
| LiveKit | `master` | Apache-2.0 | 2026-12-23 13:41 | [LICENSE](https://github.com/livekit/livekit/blob/98929e9e5cdb242a7a392503c124f34cdbebfd77/LICENSE) · [提交](https://github.com/livekit/livekit/commits/master.atom) |
| mediasoup | `v3` | ISC | 2026-12-23 16:16 | [LICENSE](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/LICENSE) · [提交](https://github.com/versatica/mediasoup/commits/v3.atom) |
| Janus | `master` | GPL-3.0 | 2026-12-21 10:54 | [COPYING](https://github.com/meetecho/janus-gateway/blob/0ff90f7142aa16526a354d8b178c9a35699c344f/COPYING) · [提交](https://github.com/meetecho/janus-gateway/commits/master.atom) |
| Pion WebRTC | `main` | MIT | 2026-12-18 03:56 | [LICENSE](https://github.com/pion/webrtc/blob/e24ba76d88dd9f66f5417ecedb1170c225ef9925/LICENSE) · [提交](https://github.com/pion/webrtc/commits/main.atom) |
| MediaMTX | `main` | MIT | 2026-12-23 05:08 | [LICENSE](https://github.com/bluenviron/mediamtx/blob/c235c472cc9230e06ee23313ee31b43c24f8d01d/LICENSE) · [提交](https://github.com/bluenviron/mediamtx/commits/main.atom) |
| go2rtc | `master` | MIT | 2026-12-22 03:53 | [LICENSE](https://github.com/AlexxIT/go2rtc/blob/d9f8b7ab499831d312135a34bd5ed6d03cd776dc/LICENSE) · [提交](https://github.com/AlexxIT/go2rtc/commits/master.atom) |
| ZLMediaKit | `master` | MIT | 2026-12-22 14:26 | [LICENSE](https://github.com/ZLMediaKit/ZLMediaKit/blob/0629d2ad72cda3b339b16e1f82042c939b63b2bb/LICENSE) · [提交](https://github.com/ZLMediaKit/ZLMediaKit/commits/master.atom) |
| Frigate | `dev` | MIT | 2026-12-23 14:10 | [LICENSE](https://github.com/blakeblackshear/frigate/blob/8c5c9c9da5e482fb5d9c4bb1c4f36f2fb463a251/LICENSE) · [提交](https://github.com/blakeblackshear/frigate/commits/dev.atom) |
| SRS | `develop` | MIT | 2026-12-23 01:33 | [LICENSE](https://github.com/ossrs/srs/blob/5737819fefed695a977556e7e79fdaf4ce2d61e8/LICENSE) · [提交](https://github.com/ossrs/srs/commits/develop.atom) |
| Jessibuca | `v3` | GPL-3.0 | 2026-12-13 15:27 | [LICENSE](https://github.com/langhuihui/jessibuca/blob/edddf5bb3caebf70056afa8404f8ac2419cb034a/LICENSE) · [提交](https://github.com/langhuihui/jessibuca/commits/v3.atom) |
| mpegts.js | `master` | Apache-2.0 | 2026-11-18 03:11 | [LICENSE](https://github.com/xqq/mpegts.js/blob/34dd0d3bacb01e402e1ea3096cc5e1e3913e4cea/LICENSE) · [提交](https://github.com/xqq/mpegts.js/commits/master.atom) |
| ffmpeg.wasm | `main` | JS MIT，两个核心 GPL-2.0-or-later | 2026-12-21 18:34 | [LICENSE](https://github.com/ffmpegwasm/ffmpeg.wasm/blob/60210d087f9848852e923d49c18027ff18896da2/LICENSE) · [提交](https://github.com/ffmpegwasm/ffmpeg.wasm/commits/main.atom) |
| libde265 | `master` | 库 LGPL-3.0，示例 MIT | 2026-09-29 22:52 | [COPYING](https://github.com/strukturag/libde265/blob/4fb298ec1af0686211dc2def73f4f41c2ce19ce5/COPYING) · [提交](https://github.com/strukturag/libde265/commits/master.atom) |

根许可证不涵盖所有子模块、静态链接库、预编译 WASM 和打包资源。准备引入任何实现前，都要按精确 tag/commit 核查完整依赖清单、许可证文本、分发义务和专利风险。H.264、H.265、AAC 等编码专利与开源版权许可分开判断。当前工作没有复制第三方源代码或二进制。

## 迁移前提：服务器和媒体流是冻结边界

本知识库按用户澄清的范围复核：本次目标只重构 JavaScript。迁移约束要求服务器和 MSP 地址、对外请求头、命令、字段名和值类型、缺省和省略规则、超时与重试、回调次数与时机、网络 RTP/WSS 字节、编码格式、SSRC、序列号、媒体时间戳和旧上级调用方式沿用现行链路。页面与 Worker 之间的私有消息、缓冲所有权、解码调度和本地恢复可以变化，但这些变化必须留在浏览器运行时内。当前静态检查和合成回环支持实现方向，尚未由真实平台和设备联调证明所有外部时序与真实码流均无差异。

把链路拆成四层，可以避免把开源服务器方案误当成客户端迁移方案：

| 层 | ICP 必须保持的内容 | 本阶段允许的工作 |
| --- | --- | --- |
| 对外控制面 | SDK 方法、参数、`cid`、窗口主从、回调/事件、释放接口、命令和调用顺序 | 页面适配和会话归属实现，需按旧调用契约验证 |
| 网络数据面 | WSS/RTP 连接语义、线上字节、序列号、时间戳、SSRC、编码和服务器/MSP 响应 | 接收原流后进行本地 Buffer 转移、排队和解码，不增加线上信令 |
| JS 内部链路 | 私有 Worker 消息编号可随实现配套变化，不能成为新服务器/MSP/上级协议 | 页面、RTP Worker、解码 Worker 间可增加私有 ACK、档位通知和恢复交接 |
| 表现面 | 上级可观察的播放器容器、回调和资源路径 | 本地队列上限、Worker 隔离、绘制和音频节点释放、指标 |

本阶段禁止新增服务器端点或字段、引入新的 RTCP 反馈、修改 RTP 头或 payload、改变服务器码率/GOP/NACK 策略、让两套代码同时订阅同一路媒体，或跨版本拼装页面、Worker、播放器和 WASM。

### 本次重构已出现的私有 Worker 消息差异

“外部协议沿用”不等于页面与 Worker 的私有消息编号和收发关系完全不变。当前 integrated 组合把以下消息用于浏览器内部协作：

| 编号 | JS 内部方向 | 用途 | 发往服务器、MSP 或上级 |
| --- | --- | --- | --- |
| 131 | 页面 → 解码 Worker | 页面消费 WebCodecs 帧后确认，供本地在途帧背压使用。锁定旧 .090 解码 Worker 有接收端，旧页面没有对应发送 | 否 |
| 132 | 解码 Worker → 页面 | 通知本地解码档位变化，切换页面渲染通道 | 否 |
| 133 | 解码 Worker ↔ RTP Worker，并由解码 Worker 通知页面 | 本地解码恢复耗尽后的暂停、语音交接和页面侧恢复处理 | 否 |

这些消息会改变浏览器内部排队、解码或恢复时序，因此仍需检查首帧、帧率、音频连续性和停止释放。`build/integrated/compile.ts` 对 integrated 源码组合执行两端消息表和收发能力检查。`build/media-protocol.ts` 独立命令核对的是已锁定历史组合，不能单独证明 integrated 组合通过。

另一个边界是当前 integrated 包并非严格意义上的“只改 JS”。它改写了 8 项运行文件，其中包含重新生成的 Worker `sdk.js`/`sdk.wasm`，播放器也内嵌了重新生成的页端 WASM。源码 `build/integrated/compile.ts`、`build/session-codec.ts` 和产物 `dist/sdk/integrated-4955704626d69d41bef3/sdk.json` 可核对该事实。它没有因此改变服务器接口，但 WASM/C++ 媒体处理也发生变化。若交付约束要求 WASM 与现有媒体处理资源逐字节不变，这个 integrated 包尚不符合该约束，不能作为纯 JS 重构版本直接灰度。严格的 JS-only 候选需要从原有页端/Worker WASM 摘要起步，确认 JS 适配仍满足 ABI；依赖新 WASM 导出或原生隔离能力的改动要单独评估能否在 JS 范围内重做，不应假定能无损删除。

### 开源建议如何折算到 ICP

| 开源项目常见做法 | ICP 本阶段结论 | 处理方式 |
| --- | --- | --- |
| 每路有界队列、过期视频丢弃、关键帧门控 | 可以落在客户端表现面 | 继续使用 `backlog.js`、RTP 队列和解码代号；补充水位、丢弃原因和恢复指标 |
| Transferable、线程本地缓冲、对象池、幂等 close、等待 Worker 退出 | 可以落在本地资源管理 | 按连接和代次隔离，确保所有成功、失败、取消和重复关闭路径都归还 |
| watchdog、pprof、ASAN、长稳指标 | 可以作为验证和诊断方法 | 浏览器侧分别记录 JS heap、WASM/Worker、进程工作集、GPU 和线程/定时器 |
| SFU、simulcast、selective subscription、服务端 pause/resume | 本阶段只作架构参考 | 不新增服务器能力，不改变现有监控/点呼/会议请求 |
| 服务端 GOP、PLI/FIR/NACK、协议转换、码率调度 | 本阶段只作问题解释参考 | 只有旧协议已经存在的语义才能沿用，不能新加反馈或改媒体流 |
| 同一路线上旧、新版本影子订阅 | 默认禁止 | 会产生重复业务请求、双倍解码、ACK/关闭竞争和服务器资源变化；仅可用于离线合成流诊断 |

## 双版本共存的正确边界

旧代码和重构代码可以在不同静态资源根中并存，但同一活跃会话只能由一个 runtime 处理。不同会话能否同时使用两版，取决于服务器和 MSP 现有并发登录、会话限制及账号策略。本地源码不能证明该能力，也不能证明并行会话不会多占服务器资源。因此按会话并行灰度属于待现场确认的部署选项：

- 若现有部署支持按入口或会话分流，`runtimeProfile` 应在页面或会话初始化、登录和首次业务请求前确定，并在整个会话生命周期内保持不变。建议本地登记 `{ runtimeProfile, assetManifestSha, runtimeGeneration, cid, container }`，该记录不加入业务协议。
- 同一页面、同一 `cid`、同一容器、同一监控/点呼/会议会话不能同时由旧版和新版调用 `monitorVideo`、`dialVideo` 或 `joinConf`。业务请求只能发出一次，媒体 WSS 只能由一个 owner 持有。
- 旧版和新版不要在同一个文档加载两套全局 SDK。旧 SDK 会写入 `window.cloudICP`、`window.myWorker`、`ICPSDK` 和播放器/WASM 全局；新版 loader 也会向同一文档装载全局脚本。安全默认是不同页面或独立 iframe/浏览上下文，并使用独立静态根和明确的桥接消息。
- 不要让新版本接管已经由旧版本受理的 `cid`，也不要让旧版本接管新版本已经建立的 WSS。现有接口没有跨实现的 handoff 契约，活动通话不能承诺无缝切换。
- 如果需要比较旧、新表现，优先使用不同会话、不同页面、不同容器和同一服务器条件；同一 RTP 流的影子 tee 只允许在离线合成或受控诊断中使用，不能作为生产灰度方案。

## 版本资源隔离和完整回退

旧运行目录保持原静态基址和完整清单，新运行时使用独立版本目录或 URL 根。每一版都必须把页端胶水、SharedWorker、专用 Worker、播放器、WASM、CSS、语言和辅助脚本作为一个 manifest 管理，并保存 SHA-256 和加载顺序。

必须满足以下约束：

1. 不覆盖旧目录中的同名 `worker.js`、`sdk.wasm`、`ICPSDK_ALL.js`、`msp-plugin.js` 或播放器文件。
2. 不跨版本拼装页端、线程、播放器和 WASM；构建和回退都以完整清单为单位。当前独立 SDK 的 37 项资源校验是这条原则的现有落点。
3. 同源并行时仍要核对 SharedWorker URL/名称、页面全局、WASM 实例、DOM 容器和缓存是否碰撞。无法证明隔离时使用独立浏览上下文。
4. 回退停止当前会话、切回完整旧版入口并重载页面，再由旧版重新初始化和登录。不能在活动通话中替换单个 Worker 或 WASM 后继续使用原 `cid`。

## 切换状态机和安全条件

切换发生在会话边界，推荐按以下顺序执行：

```text
Idle
  → Selected(runtimeProfile, assetManifestSha)
  → Active(业务请求、WSS、播放器均归当前 owner)
  → Stopping(冻结新操作，按原接口 release/endConf/exitVideoConf)
  → Released(终态回调已到，WSS/队列/端口/解码器/Worker/播放器已收敛)
  → Selected(下一次会话选择旧版或新版)
```

进入下一版本前必须同时满足：业务终态回调已到；对应 WSS 已关闭；RTP 队列已销毁；MessagePort 已 close；解码器和 WASM session 已 stop；专用 Worker 已 terminate 或收到停止确认；播放器、AudioContext、对象 URL、临时画布和容器子节点已清理。任何一项未满足，都延迟切换或整页重载，不能在原容器上启动另一版本。

业务请求已经受理或 WSS 已建立后发生故障时，先按照当前 runtime 的原有 release、重连和错误语义结束会话。请求发出前的加载失败可以选择旧 runtime；请求发出后的会话不能由另一 runtime 重复拨号接管。重开使用新的业务会话和新的本地代次。

## 灰度迁移阶段

1. **冻结基线。** 记录旧入口、脚本顺序、资源 SHA、请求样本、回调/事件顺序、RTP 摘要和释放结果。
2. **隔离验证。** 新版只在独立静态根、独立页面或 iframe 中验证离线样例、合成 RTP、协议签名、资源路径和停止顺序。
3. **小范围切换。** 优先通过现有页面入口或部署配置选择 JS 版本，每个页面和会话只加载一个 runtime。只有确认服务器与 MSP 允许相应并发模式后，才按用户、设备或会话并行分流；否则分批切换入口，并通过原方式回退到旧版，不同时建立影子会话。
4. **逐级扩大。** 按版本分别记录受理率/拒绝码、首包、首解码、首绘 P50/P95、30 秒帧间隔、丢弃、有效语音裁剪、重连、异常断开、停止确认和资源回落。
5. **稳定窗口后切换默认。** 只有连续稳定窗口、异常率和资源回落达到项目门槛，才扩大到更多页面或用户；全量切换后仍保留旧完整目录和回退开关一段时间。

切换比较必须固定浏览器、设备、流规格、服务器条件和测试时长，并按版本分开统计。若并行会话受服务器策略限制，应使用相邻时段的单版本对照，避免把两版会话混在一个平均值里。不能用一次短时内存回落推断长期无泄漏。

## 项目地图

| 项目 | 主要职责 | 与 ICP 最相关的公开机制 | ICP 本阶段可借鉴的内容 | 本阶段排除的内容 |
| --- | --- | --- | --- | --- |
| [LiveKit](https://github.com/livekit/livekit) | 分布式 WebRTC SFU | simulcast、selective subscription、pacer、有界 NACK、幂等关闭、有限冲刷 | pacer、有限队列、关闭状态机的思想 | 服务端转发、订阅策略、码率、RTCP 和线上 padding 改造 |
| [mediasoup](https://github.com/versatica/mediasoup) | 低层 SFU，支持 WebRTC 和 plain RTP | Worker 隔离、pause/resume、拓扑级联释放、SCTP 队列阈值 | Worker/对象拓扑、背压、级联释放 | 服务端 pause/resume、Node/Rust API 或协议替换 |
| [Janus](https://github.com/meetecho/janus-gateway) | 插件式 WebRTC 网关 | publisher/subscriber 分离、配置化码率/FIR、原子销毁、引用和锁 | 会议角色分离、一次性销毁、引用保护 | Janus 插件协议、服务端码率/FIR 配置 |
| [Pion WebRTC](https://github.com/pion/webrtc) | Go WebRTC 实现 | 按需 RTX reader、固定容量 repair channel、消费后返池 | 有界队列、缓冲所有权、区分丢弃和泄漏 | Go runtime 资源模型不等于浏览器 Worker/WASM；该接收路径的停止也不能证明队列已 drain 或 reader 已 join |
| [MediaMTX](https://github.com/bluenviron/mediamtx) | 实时媒体服务器 | ring buffer、慢读者丢包、`writeQueueSize` 上限、丢帧指标、pprof | 队列上限、丢弃计数、观测方法 | 服务器路由、写队列和协议参数改造 |
| [go2rtc](https://github.com/AlexxIT/go2rtc) | 多协议流桥接 | per-track 有界 channel、非阻塞丢包、父子节点级联关闭 | 轨道级背压和拓扑释放 | 其协议节点图不能替代 ICP 的业务会话表 |
| [ZLMediaKit](https://github.com/ZLMediaKit/ZLMediaKit) | 高性能媒体服务器 | GOP/关键帧缓存、按 reader 延迟关闭、`weak_ptr`、协议转换 | 异步引用、延迟关闭的二次确认思想 | 服务端 GOP、协议转换和自动关流 |
| [Frigate](https://github.com/blakeblackshear/frigate) | 摄像头采集和分析 | 共享内存帧槽、有界队列、慢消费者丢帧、FFmpeg watchdog | 固定内存预算、慢消费者和 watchdog 观测 | 分析进程、采集协议和服务器管线 |
| [SRS](https://github.com/ossrs/srs) | RTMP/WebRTC 等媒体服务器 | 多协议管线、GOP/NACK、失败路径修复记录、ASAN 经验 | 失败清理清单、长稳回归、泄漏案例分类 | 服务端媒体管线、NACK/GOP 和协议变更 |

## 各项目的关键做法

### LiveKit：转发层先限制队列，再让订阅者选择质量

LiveKit 的 README 把它定位为分布式 WebRTC SFU，并列出 simulcast、selective subscription、数据轨道和多区域等能力。`pkg/sfu/downtrack.go` 中的 `DownTrack` 是订阅者方向的轨道对象，源码注释明确它从创建、绑定到关闭是单向生命周期，关闭后不能复用。

可核查的实现点：

- `maxPendingNACKs` 给待重传序列号设置上限；通知 channel 使用非阻塞发送，慢处理不会拖住媒体主路径。
- RTP 交给 pacer 串行发送，避免每个调用方自行争抢发送节奏。
- `Close` 使用原子状态保证幂等；`CloseWithFlush` 在有限时间内冲刷解码器，随后丢弃旧包元数据，防止重启后的 NACK 重新引用旧状态。
- `CloseWithFlush` 可选发送 blank keyframe，并给 flush 设置最多 1 秒等待。它产生服务端线上 RTP 行为，ICP 当前边界只借鉴“有限等待”，不复制这类包或 RTCP 策略。

官方定位：

- [LiveKit README](https://github.com/livekit/livekit/blob/98929e9e5cdb242a7a392503c124f34cdbebfd77/README.md)
- [`pkg/sfu/downtrack.go` at 98929e9](https://github.com/livekit/livekit/blob/98929e9e5cdb242a7a392503c124f34cdbebfd77/pkg/sfu/downtrack.go)

对 ICP 的启发只保留本地表现面的“显示”和“解码”分层。LiveKit 的选择性订阅、层级和服务端调度属于参考能力，本阶段不新增对应服务器接口；页面只能沿用旧 SDK 已有的请求语义，不能自行暂停服务器订阅或改码率。

### mediasoup：Worker 隔离、pause/resume 和拓扑级联关闭

mediasoup 的目标是低层 SFU，支持 WebRTC 和 plain RTP，设计上不绑定信令协议。媒体 Worker 使用 C++/libuv，Node.js 或 Rust 侧通过消息和对象管理媒体资源。

源码中的重点是：

- `Producer.cpp` 为部分命令解析和 RTP header extension 处理复用线程本地暂存区，减少这些临时字节存储与向量的重复分配。Producer pause/resume 会更新关联 RTP stream 状态；已收包在后续 paused 分支停止处理，恢复后请求关键帧。不能据此说整个 RTP 路径都没有逐包动态分配。
- `Consumer.cpp` 的 30 项目标层缓存用于关键帧切换时暂存和重放包；常规 NACK 重传缓存位于 `RtpStreamSend.cpp`，另有独立的目标项、总量与保留时长限制。
- `Transport.cpp` 对 SCTP send buffer 和每条 DataChannel 队列设置阈值，并在资源耗尽时向 DataConsumer 回压通知。这些限制针对服务端 SCTP/DataChannel，不是通用 RTP 队列。
- `Router.cpp` 关闭 Transport 时级联处理 Producer/Consumer。Producer 关闭时通知并清理关联 Consumer，再从 Router 映射中移除关系；这里应理解为拓扑关系清理，不能笼统推成所有媒体对象都用同一种引用计数释放。

官方定位：

- [mediasoup README](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/README.md)
- [`Producer.cpp` at 5162b81](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/worker/src/RTC/Producer.cpp)
- [`Consumer.cpp` at 5162b81](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/worker/src/RTC/Consumer.cpp)
- [`Router.cpp` at 5162b81](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/worker/src/RTC/Router.cpp)
- [`Transport.cpp` at 5162b81](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/worker/src/RTC/Transport.cpp)
- [`RtpStreamSend.cpp` at 5162b81](https://github.com/versatica/mediasoup/blob/5162b81ea7035de6d7ead564a704e6c72b941c76/worker/src/RTC/RTP/RtpStreamSend.cpp)

对 ICP 的启发是为每路媒体建立清晰的“父对象 → RTP Worker → 解码 Worker → 播放器”关系，父对象销毁时级联回收，并把“队列满时怎么做”写成本地表现面策略。ICP 当前的代号、端口和 `shutdownDecoder` 已经承担了类似职责；服务端的 pause/resume、SCTP 阈值和重传缓存不能移作 ICP 新协议。

### Janus：会议角色分离和一次性销毁

Janus VideoRoom 是 publisher/subscriber 模式的 SFU 插件。它允许一个 peer 拆分发布和订阅连接，也支持多流订阅，避免频繁重协商影响会议体验。VideoRoom 配置包含 publisher 上限、码率、FIR 周期、Opus FEC/DTX 和 Transport-Wide CC 等参数。

固定提交 `0ff90f7` 的 ICE handle 销毁用 atomic compare-and-exchange 标记一次性完成，挂断 peer、设置 stop flag、从活动 session map 移除并排入 detach 通知。incoming RTP 交给插件前会检查 handle 是否已 stopped/destroyed。VideoRoom 的 publisher、subscriber 与 forwarder 清理在各自路径使用 mutex/refcount 和映射移除，不是所有对象共用同一种锁或引用计数。

官方定位：

- [Janus README at 0ff90f7](https://github.com/meetecho/janus-gateway/blob/0ff90f7142aa16526a354d8b178c9a35699c344f/README.md)
- [`janus_videoroom.c` at 0ff90f7](https://github.com/meetecho/janus-gateway/blob/0ff90f7142aa16526a354d8b178c9a35699c344f/src/plugins/janus_videoroom.c)
- [`ice.c` at 0ff90f7](https://github.com/meetecho/janus-gateway/blob/0ff90f7142aa16526a354d8b178c9a35699c344f/src/ice.c)

对 ICP 的启发是把会议主席、普通成员、点呼被叫和监控观看者当作不同的业务角色处理。当前原 SDK 已区分 `endConf` 与 `exitVideoConf`，页面不能把所有关闭都压成一个“释放视频”动作。

### Pion：有界修复队列和缓冲归还的边界

Pion WebRTC 是纯 Go 实现，提供直接 RTP/RTCP 访问、NACK、TWCC、simulcast 等能力。固定提交 [`e24ba76`](https://github.com/pion/webrtc/tree/e24ba76d88dd9f66f5417ecedb1170c225ef9925) 中，`RTPReceiver` 的 RTX reader 按需启动，每条 repair channel 容量为 50，MTU 缓冲使用 `sync.Pool`。消费端将包复制到调用方缓冲后返池，读错、空包和部分异常路径也会返池。channel 满时非阻塞丢包，但该分支未返池，后续由 Go GC 回收且会损失池复用。

停止边界也需要如实保留：`RTPReceiver.Stop()` 关闭输入流和关闭通知，但没有 drain repair channel，也没有显式等待该 RTX reader 退出。receiver 仍被引用时，队列中的池化切片仍可能随之保留。`sync.Pool` 不提供立即回收保证，`PeerConnection.GracefulClose()` 的通用文档也不能证明这条 reader 已被单独 join。此例支持“固定队列和明确所有权有助于限制增长”，不支持“停止后立即清空”或“没有泄漏”的结论。

官方定位：

- [Pion WebRTC README at e24ba76](https://github.com/pion/webrtc/blob/e24ba76d88dd9f66f5417ecedb1170c225ef9925/README.md)
- [`rtpreceiver.go` at e24ba76](https://github.com/pion/webrtc/blob/e24ba76d88dd9f66f5417ecedb1170c225ef9925/rtpreceiver.go)
- [`track_remote.go` at e24ba76](https://github.com/pion/webrtc/blob/e24ba76d88dd9f66f5417ecedb1170c225ef9925/track_remote.go)

对 ICP 的启发是：Transferable 只解决所有权转移，不等于对象自动释放。每一个 `ArrayBuffer`、`VideoFrame`、AudioContext、Worker 和定时器都需要在成功、失败、取消和重复关闭分支中有归还路径。本例按固定提交于 2026-12-23 复核，不能将通用关闭文档套用为该 RTX reader 的逐项 join 证明。

### MediaMTX：实时环形队列和可观测的慢读者

MediaMTX 的官方文档明确说明实时路由优先低延迟：UDP 拥塞时允许丢弃迟到包，出口使用 circular buffer，写队列满时记录 `reader is too slow`。`writeQueueSize` 必须是正数并限制为固定大小；调大队列会增加 RAM。项目暴露 `webrtc_sessions_outbound_frames_discarded` 等指标，并提供 pprof 观察运行时。

`internal/stream/reader.go` 为每个 Reader 建立 ring buffer。push 失败只计数并丢弃；停止时先关闭 buffer、停止计数器，再等待错误通道收敛。

官方定位：

- [降低丢包文档](https://github.com/bluenviron/mediamtx/blob/c235c472cc9230e06ee23313ee31b43c24f8d01d/docs/2-features/28-decrease-packet-loss.md)
- [`internal/stream/reader.go` at c235c47](https://github.com/bluenviron/mediamtx/blob/c235c472cc9230e06ee23313ee31b43c24f8d01d/internal/stream/reader.go)
- [监控指标文档](https://github.com/bluenviron/mediamtx/blob/c235c472cc9230e06ee23313ee31b43c24f8d01d/docs/2-features/22-metrics.md)

对 ICP 的启发是把队列长度、丢弃数、最老帧年龄、首帧时间和停止等待时间作为一组指标，才能区分“网络丢包”“页面处理慢”“解码失败”和“资源没有收回”。

### go2rtc：按轨道限长、非阻塞丢包和父子节点回收

go2rtc 的 `track.go` 为不同媒体轨道设定有限队列：该提交中的视频 RTP、普通视频和音频上限分别为 4096、64 和 128。Input 使用非阻塞 select，队列满时增加 `Drops`；消费由独立 goroutine 处理。`Close` 在 mutex 下关闭 channel、置空引用，再关闭 Node，避免写入已关闭 channel。`Close` 本身不调用独立的 `Sender.Wait()`，所以节点关闭与消费 goroutine 已退出应分别检查。

`node.go` 维护父子节点关系。删除子节点时使用并发安全快照；子节点关闭后从父节点移除，父节点没有子节点时再递归关闭，避免链路残留。

官方定位：

- [`pkg/core/track.go` at d9f8b7a](https://github.com/AlexxIT/go2rtc/blob/d9f8b7ab499831d312135a34bd5ed6d03cd776dc/pkg/core/track.go)
- [`pkg/core/node.go` at d9f8b7a](https://github.com/AlexxIT/go2rtc/blob/d9f8b7ab499831d312135a34bd5ed6d03cd776dc/pkg/core/node.go)
- [`pkg/core/writebuffer.go` at d9f8b7a](https://github.com/AlexxIT/go2rtc/blob/d9f8b7ab499831d312135a34bd5ed6d03cd776dc/pkg/core/writebuffer.go)

对 ICP 的启发是把“丢了多少”作为一等数据。当前 RTP 队列已经按关键帧和媒体时钟做追赶，但后续应在诊断结果中区分被丢弃的预测帧、等待关键帧的帧、未消费的 `VideoFrame` 和音频被裁剪的采样。

### ZLMediaKit：GOP 缓存、按观看者回收和弱引用

ZLMediaKit 的媒体服务器支持 RTSP、RTMP、WebRTC、GB28181 等协议转换。`PacketCache` 按 timestamp 和关键帧聚合，RTP 一帧包含多个同 timestamp 分片时会等完整帧再输出；`TSMediaSource` 用 GOP ring buffer 管理秒开和追赶。`clearCache()` 同时清理当前 packet cache 和 ring。

当没有 reader 时，MediaSource 先启动延迟关闭 timer；回调执行时再次确认 readerCount，只有配置 `auto_close` 才真正关闭。异步 timer 使用 `weak_ptr`，避免回调反向延长媒体源生命周期。

官方定位：

- [ZLMediaKit README](https://github.com/ZLMediaKit/ZLMediaKit/tree/0629d2ad72cda3b339b16e1f82042c939b63b2bb)
- [`PacketCache.h` at 0629d2a](https://github.com/ZLMediaKit/ZLMediaKit/blob/0629d2ad72cda3b339b16e1f82042c939b63b2bb/src/Common/PacketCache.h)
- [`TSMediaSource.h` at 0629d2a](https://github.com/ZLMediaKit/ZLMediaKit/blob/0629d2ad72cda3b339b16e1f82042c939b63b2bb/src/TS/TSMediaSource.h)
- [`MediaSource.cpp` at 0629d2a](https://github.com/ZLMediaKit/ZLMediaKit/blob/0629d2ad72cda3b339b16e1f82042c939b63b2bb/src/Common/MediaSource.cpp)

对 ICP 的启发是分开管理“现有流可提供的关键帧恢复状态”和“普通实时帧队列”。二者的清理、上限和恢复语义不同；隐藏窗口关闭时需要再次确认本地是否有新的播放器 owner，不能单靠一个旧 timer 直接释放新会话资源。服务端 GOP 缓存和无人观看自动关流不在本阶段改造范围内。

### Frigate：固定共享帧槽和进程 watchdog

Frigate 的 FFmpeg 采集器把输出写入固定的 shared-memory frame slots，完整写入后再非阻塞入队；队列满时记录 skipped，并可复用当前 slot。JSMpeg 输出队列按检测帧率设定 `maxsize`，慢消费者直接丢帧。`reset_capture_thread` 的顺序是先 terminate FFmpeg，最多等待 30 秒再 kill，然后 join capture thread 5 秒并记录仍存活状态。无帧或持续 FPS overflow 也会触发 watchdog 重启。

官方定位：

- [`ffmpeg.py` at 8c5c9c9](https://github.com/blakeblackshear/frigate/blob/8c5c9c9da5e482fb5d9c4bb1c4f36f2fb463a251/frigate/video/ffmpeg.py)
- [`camera.py` at 8c5c9c9](https://github.com/blakeblackshear/frigate/blob/8c5c9c9da5e482fb5d9c4bb1c4f36f2fb463a251/frigate/output/camera.py)

对 ICP 的启发是把“线程不退出”作为独立故障，而不是只看业务回调是否返回。已有 `confirmWorkerStop` 和专用 Worker 列表可以继续扩展为 watchdog 诊断，但停止时长和强制终止必须遵守原 SDK 的回调时序。

### SRS：把历史泄漏修复当成回归目录

SRS 的架构文档展示了从 MediaSource 到 Ingester/Stream Converter 再到 RTMP/WebRTC 输出的媒体管线。固定提交中的 CHANGELOG 保留了历史修复记录，包括 WebRTC session 清理、每次播放的 track description 泄漏、TCP close 前 DTLS 未释放、发布失败的 publish state、camera/mic 未释放、NACK timer race、GOP cache 和队列等待等。这些是修复历史，不能据此断言当前提交仍有这些故障。

官方定位：

- [SRS 架构 at 5737819](https://github.com/ossrs/srs/blob/5737819fefed695a977556e7e79fdaf4ce2d61e8/trunk/doc/Architecture.md)
- [SRS CHANGELOG at 5737819](https://github.com/ossrs/srs/blob/5737819fefed695a977556e7e79fdaf4ce2d61e8/trunk/doc/CHANGELOG.md)

对 ICP 的启发是建立“失败路径清单”：握手失败、解码器初始化失败、首帧前挂断、已挂载后立即挂断、重连中取消、设备授权迟到、同号重开、页面退出和隐藏窗口等都要核对 Worker、端口、队列、定时器、原生堆和 DOM 是否收回。

## ICP 当前实现对应关系

下表只写工作区中已有源码或验证记录能够支持的事实。

| 开源通用原则 | ICP 当前入口 | 当前状态 |
| --- | --- | --- |
| 每路独立媒体处理 | [`page/connection.js`](../ICP-React/src/sdk/noplugin/page/connection.js) 为每路建立 RTP Worker、解码 Worker 和 MessageChannel | 静态已证实；多路冷启动和释放已有本机合成流记录 |
| Transferable 所有权 | [`rtp/queue.js`](../ICP-React/src/sdk/noplugin/rtp/queue.js) 用 transferable `ArrayBuffer` 送 RTP；页面帧处理在 [`page/frames.js`](../ICP-React/src/sdk/noplugin/page/frames.js) 回原 Worker | 静态已证实；不能据此宣称全链路零复制 |
| 有界实时队列 | [`decoder/backlog.js`](../ICP-React/src/sdk/noplugin/decoder/backlog.js)、[`runtime/media/README.md`](../ICP-React/src/runtime/media/README.md) 记录帧边界追赶、关键帧门控和队列保护 | 静态已证实；仍需长期多路实测校准上限 |
| 关键帧恢复 | `backlog.js`、`decode-policy.js`、`webcodecs.js` 在跳帧、降级和重建后等待关键帧 | 静态已证实；现场恢复时延待真实流验证 |
| 幂等停止 | [`decoder/shutdown.js`](../ICP-React/src/sdk/noplugin/decoder/shutdown.js)、[`video-player.js`](../ICP-React/src/sdk/noplugin/player/player/video-player.js) 先解绑、停解析、释放输入、终止线程、关闭解码器并确认 | 本机模拟场景已验证部分路径；真实设备和长稳待验 |
| 代号/端口防迟到回调 | [`rtp/queue.js`](../ICP-React/src/sdk/noplugin/rtp/queue.js)、[`decoder/webcodecs.js`](../ICP-React/src/sdk/noplugin/decoder/webcodecs.js)、[`lifecycle/decoder-module.ts`](../ICP-React/src/sdk/noplugin/lifecycle/decoder-module.ts) 校验当前端口、generation 和加载所有权 | 静态已证实；应继续覆盖同号快速重开 |
| 音频与视频分开处理 | RTP 线程按 payload 区分音视频；[`call-audio.ts`](../ICP-React/src/sdk/noplugin/lifecycle/call-audio.ts) 和 [`pcm-ring-buffer.ts`](../ICP-React/src/runtime/media/pcm-ring-buffer.ts) 维护音频时钟和上限 | 静态已证实；连续真人语音和真实声卡待验 |
| 会议角色释放 | 旧入口按主席走 `endConf`、成员走 `exitVideoConf`；见 [`index.html`](../eSDK_JS/JS_DEV/Multi-Window/html/index.html) | 兼容基线已证实；真实会议拒绝和重连待验 |
| 轮巡串行和释放确认 | 旧入口的 `script.js` 等待 `pollCell` 清空后再重开 | 兼容基线已证实；应继续观察页面长时间轮巡 |
| 资源归零观察 | `docs/media-review.md`、`docs/validation.md` 已记录短时专用线程、定时器和帧归还结果 | 不能推出现场“无内存泄漏”；需要同构建长稳、进程工作集和浏览器/GPU 数据 |

### 当前 ICP 的一条完整媒体路径

1. 业务入口按原 SDK 发送监控、点呼或会议调用，保留原 `cid`、回调和事件。
2. `connection.js` 建立本路 RTP Worker、解码 Worker 和端口。
3. `transport.js` 在 Worker 中接收媒体 WSS；`queue.js` 识别 RTP payload，将音频和视频分发给本代解码端口。
4. 解码 Worker 选择 WebCodecs 或 WASM，使用 `backlog.js` 判断是否追赶、等待关键帧或丢弃过期数据。
5. 页面 `frames.js` 校验连接和端口，将帧交给播放器，并在消费结束时关闭 `VideoFrame` 或回送原协议确认。
6. 停止时先取消本代异步工作，再关闭队列、端口、解码器、WASM 解析状态、渲染和音频节点；原业务释放回调仍由旧 SDK 规则决定。

这条路径与开源项目共有的核心是“媒体对象有所有者、有界、有关闭顺序”。它仍然必须保留 ICP 自己的协议号和旧上级接入方式。

## 为什么这些项目可以低延迟

“低延迟”需要拆成几个可测的阶段：网络收包、抖动/重传等待、解码等待、页面绘制、音频排程和设备输出。开源项目普遍采用以下取舍：

- **限制等待时间**：队列、NACK、GOP 和重传缓存都有上限；超过预算的数据被丢掉或从关键帧重新开始。
- **减少不必要的复制**：线程本地缓冲、对象池、共享内存帧槽和 Transferable 可减少分配和结构化克隆，但所有权必须清楚。
- **让慢消费者显式失败**：写队列满时计数并丢弃，避免一个慢浏览器拖住所有路。
- **按需开启昂贵功能**：RTX reader、编码器、解码器、转码器和分析进程不在没有使用者时常驻。
- **恢复时追赶最新可解码点**：关键帧/GOP 是恢复入口，过期预测帧没有价值。
- **服务端调度只作背景参考**：simulcast、选择性订阅、优先级和码率上限需要服务器配合，ICP 本阶段不新增这些能力；客户端只能优化已经收到的本地数据。

这些设计并不保证每条链路都更快。比如 ICP 现有验证已经观察到，逐帧确认可以降低在途帧数量，却可能把帧率压低；因此必须同时观察首帧、帧间隔、丢帧和消费确认，不能只看一个计数器。

## 为什么不会轻易内存泄漏

成熟项目把“不会泄漏”拆成可执行的约束：

1. **对象图可达性有限**：父子节点、Producer/Consumer、播放器和 Worker 之间的引用在关闭时逐级移除。
2. **异步回调不持有旧对象**：使用 generation、存活标记、weak reference 或关闭前撤销 listener；迟到结果即使返回也不能安装到新会话。
3. **缓冲区有硬上限**：ring buffer、NACK、write queue、shared memory slots 和音频 ring buffer 都限制最大数据量。
4. **需要时显式确认后台工作收敛**：join、done channel、err channel 或确认消息可证明对应 Worker/线程完成退出；只删除 JS 引用不够，close 返回本身也不一定表示所有后台任务都已 join。
5. **每个失败分支都做释放**：初始化失败、网络异常、超时、重连取消、重复关闭和页面销毁分别覆盖。
6. **持续监控和回归**：指标、pprof、ASAN、Valgrind、长稳压力和 changelog 把真实泄漏变成可追踪问题。

ICP 当前已经具备第 2～5 类机制的多个局部实现，但第 6 类仍需要补齐现场级观测。浏览器 JS heap 也不能代替 Worker/WASM 线性内存、浏览器进程工作集和 GPU 内存，三者必须分开记录。

## 建议的 ICP 后续验证矩阵

下表是知识库的执行清单，不表示本轮已经完成。

| 场景 | 需要记录的证据 | 通过条件 | 关联现有命令/入口 |
| --- | --- | --- | --- |
| 1/4/9/16 路启动 | 每路 301、握手、首包、首解码、首绘、WASM 请求数 | 单路故障不连带健康路；请求数和回收符合构建版本 | `npm run test:ladder`、`npm run test:bridge-ladder` |
| 慢页面消费者 | 输入帧、待绘帧、丢弃原因、ACK、帧间隔 | 队列有上限，停流后未消费帧全部关闭 | `npm run test:flow`、`tests/e2e/frame-probe.ts` |
| 解码器重建 | generation、端口、关键帧等待、恢复首帧 | 旧代结果不能安装到新会话；恢复后不补发过期视频 | `decoder/recovery.js`、`decoder/handoff.js` |
| 首帧前挂断 | Worker、端口、WASM、计时器、DOM 节点 | 业务回调顺序保持；所有本代资源收回 | `npm run test:retire`、`npm run test:stop` |
| 同号快速重开 | 原 `cid`、连接对象、窗口和迟到事件 | 旧连接不能关闭新连接；不重复发业务释放 | `npm run test:calls` |
| 音频突发和主线程阻塞 | 输入采样、排程、裁剪、空隙、设备输出 | 音频队列有上限；区分静音裁剪和有效语音裁剪 | `npm run test:audio`、`pcm-ring-buffer.ts` |
| 隐藏/切换窗口 | 本地播放器 owner、绘制、恢复关键帧、容器和 Worker | 不发生跨 runtime 资源碰撞；重新显示沿现有会话语义恢复 | 需要补充浏览器场景 |
| 长稳和自然回落 | JS heap、Worker/WASM 堆、进程工作集、GPU、线程/定时器数 | 多轮开停后回到稳定基线；有差异时能定位归属 | `npm run test:stability`、`npm run test:memory` |
| 真实设备和服务器 | 版本、浏览器、硬件、流规格、网络、账号、日志去向 | 与本地合成流分别记录，不混合结论 | 需获准现场环境 |

## 本地验证顺序

观察期追加候选的[本机结果](validation.md#预测帧分片跨过五秒)单独记录。先运行 `npm run build` 和 `npm run build:integrated`，再核对清单。分别设置 `$env:ICP_BROWSER = 'chrome'` 和 `$env:ICP_BROWSER = 'firefox'`。长组专项使用独立 PowerShell，避免环境变量改变常规套件的用例数。

下面的命令都在 `ICP-React/` 中运行。每轮先固定完整组合并记录 `sdk.json` 摘要、浏览器版本、系统余量和测试输入摘要；不要把旧件、历史候选和本轮 integrated 产物拼在一起。Chrome 与 Firefox 串行运行，避免同一机器的并发测试影响资源保护和帧间隔读数。

| 顺序 | 验证目标 | 命令或入口 | 能支持的结论和边界 |
| ---: | --- | --- | --- |
| 1 | 外部消息表、运行清单和编解码供件 | `npm run verify:protocol`、`npm run verify:integrated`、`npm run verify:wasm-sessions` | 核对静态协议分支、37 项 integrated 文件和成对 WASM。静态检查不替代真实上级、MSP 或服务器联调。 |
| 2 | 合成 RTP、PCMU、PCMA、AMR-NB、H.264 输出和会话释放 | `npm run test:wasm-sessions` | 对配对页端与 Worker 供件逐包比较 PCM、I420、时标和退出结果。输入为固定合成样本，不测真实网络抖动和设备编码器。 |
| 3 | H.264 逐路媒体链和跨浏览器解码 | `npm run test:integrated-ladder`、`npm run test:integrated-decode16` | 前者包含合成 RTP、WASM 解复用、专用 Worker 与绘制的逐路链；后者只验证 16 个 WebCodecs 解码器和画布，不能代替完整 16 路网络链。 |
| 4 | H.265 长 GOP 与恢复 | `$env:ICP_HEVC_LONG_GOP = '1'` 后执行 `npm run test:integrated -- --grep 'H.265 长关键帧间隔' --trace=off` | 使用真实解码 Worker 和固定 HEVC 合成样例，比较正常 3,600 与漂移 3,000 的 90 kHz 时标。它只证明本机无 B 帧、无丢包软解样例，不能代表原生 HEVC 能力或现场长稳。 |
| 5 | 页面语音 owner、PCMU/PCMA/AMR-NB 和多路隔离 | `npm run test:integrated -- --grep '多路语音独立送包' --trace=off` | 实际浏览器加载本轮播放器和 WASM，按 payload 0、8、114 比对双路样本、同号重开和关闭。只使用合成音频、静音输出。 |
| 6 | 音频排程与设备切换的回归参考 | `npm run test:audio`、`npm run test:audio -- audio-loop.spec.ts` | 锁定运行件上的 PCMU/PCMA/AMR-NB 回环可观察编码映射、停顿与释放。它不是 integrated 产物验收，不能单独支持新组合的语音听感结论。 |
| 7 | integrated 生命周期、挂断和资源收敛 | `npm run test:integrated` | 复核本地空白宿主、原 `cid`、重试取消、同号重开、Worker 停止和帧归还。过去 51 项通过的记录见本节前文；本机替身不证明平台拒绝、现场登录限制或真实回调时序。 |
| 8 | 完整 16 路前置资源检查 | `npm run test:wall16 -- --integrated --preflight` | 只读取文件与系统余量。第一阶段记录的可提交余量为 7,487 MiB，低于 10,240 MiB 要求，因此完整 16 路三轮未运行。不得降低保护门槛，也不能用 16 路纯显示或独立 WebCodecs 结果替代整条链。 |

验证后要把每项归到对应构建摘要，并分别记录收包、解码、绘制、帧关闭、Worker 退出和进程内存。现成的 `test:stability` 不能当作本次 integrated 包的八小时验收。真实设备、真实服务器和八小时现场稳定性仍属于交接文档标记的后续阶段。

## 诊断字段建议

后续若扩展诊断，建议每路只保留摘要，避免把高频媒体内容放进 React state 或日志：

- `sessionId`/本地连接代号、原 `cid` 脱敏映射、窗口和播放器身份；
- `receivedPackets`、`droppedPackets`、`droppedFrames`，并区分预测帧、等待关键帧、队列满和无消费者；
- `queueDepth`、`oldestFrameAgeMs`、`decodeQueueSize`、`inFlightFrames`；
- `firstPacketAt`、`decoderReadyAt`、`firstDecodedAt`、`firstDrawAt`、`lastDrawAt`；
- Worker、MessagePort、WASM session、VideoFrame、AudioContext 和定时器的创建/关闭计数；
- 关闭原因、关闭阶段、确认耗时和是否有迟到回调；
- 音频 `scheduledMs`、`trimmedFromNonQuietFrames`、排程提前量和设备切换代号。

日志必须沿用当前脱敏规则，不保存 URL、账号、令牌、完整媒体包或录音内容。指标只记录数量、时刻和阶段，不能改变旧业务回调和媒体协议。

## 当前风险和边界

- 开源项目的 README 和源码是设计证据，不是 ICP 兼容性证明；许可证和版本需要在引入代码前另行审查。
- 上游默认分支会变化，复查应保存 commit SHA、访问日期和具体文件摘要。
- 本工作区已有的多路、回收和内存数据主要来自本机合成流和短时间浏览器测试；16 路完整链、真实设备、真实服务器、长时间轮巡和八小时稳定性仍按现有交接记录待验。
- “队列有上限”只能证明内存增长受到控制，不能证明没有 JS 引用、WASM 原生对象、浏览器媒体对象或 GPU 资源泄漏。
- 服务端的丢包、NACK、GOP 和选择性订阅策略需要服务器配合，本阶段只把它们作为开源背景知识；页面不能为了追求低延迟自行修改 ICP 的服务器字段、命令、回调、请求次数、超时重试或二进制格式。
- 若现有服务器和 MSP 允许并行会话，旧、新版本也只能按完整会话单选分流；该并发能力仍待确认。不能同一页面加载两套全局 SDK、同一 `cid` 双发监控/入会、同一路线上双订阅、未等释放就重开，或用短测内存回落宣称没有长期泄漏。

## 交接入口

后续接手者建议按这个顺序阅读：

1. [`AGENTS.md`](../AGENTS.md)：兼容边界、验证和交付规则。
2. [`docs/handoff.md`](handoff.md)：当前阶段、入口和已知待验收项。
3. [`docs/media-review.md`](media-review.md)：已有音视频评审与本地结果。
4. [`docs/video-monitor.md`](video-monitor.md)：从收包、解码、绘制到释放的学习笔记。
5. 本文的“ICP 当前实现对应关系”和“验证矩阵”：把开源原则映射到源码和下一步观察。
6. `ICP-React/src/sdk/noplugin/`：免插件真实媒体链；`eSDK_JS/JS_DEV/Multi-Window/html/index.html`：旧入口加载顺序和业务释放语义。

每次完成一轮实测，应在本文的对应表或 `docs/validation.md` 中补充版本、浏览器、设备、流规格、持续时间、观察数据和剩余风险。不要只写“流畅”“无泄漏”这类无法复核的结论。
