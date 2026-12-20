# 浏览器本地视频实验

先分清两种输入。工作台的离线窗口使用 [startPreview](preview.ts) 生成校准图，适合学习首绘、排队与释放。原版播放器性能在 `sdk/multi/mock-monitor.html` 里测，它使用另一套 H.264 视频源、原版 RTP 处理和解码 Worker。真实联调保留 SDK 的容器和播放逻辑，三者互不替换。

## 从一张校准图读代码

1. [校准源](preview-source.ts)在第一个可见窗口开始时创建一份静态网格。主线程按 640 × 360、目标 15 fps 绘制移动标记和时钟。监控表单里的分辨率属于 SDK 请求参数，不改变这张图。
2. 同一文档的校准图使用一个编码器，微秒时间戳从本次源启动计。输入交给 `VideoEncoder.encode` 后在 `finally` 关闭本地引用。同一只读 H.264 Annex B 压缩块交给每个可见窗口独立解码，画面编号在各自的最终画布上叠加。正式媒体没有共享这里的源或任何实例。
3. 编码队列达到 3 时跳过新输入。某路解码队列达到 3 时仅该路进入 `waitingKey`，等待下一关键帧再恢复。新加入的解码器也会请求关键帧，不能直接使用依赖前序画面的压缩帧。常规关键帧间隔两秒。
4. 解码回调 `enqueue` 至多留一张待绘制的帧。新帧到达时关闭被替代的旧帧，下一次 `requestAnimationFrame` 触发后用 `drawImage` 提交。成功才记录首次绘制，绘制报错也在 `finally` 释放。该计时不包含显示器扫描输出。
5. 标签隐藏时暂停生产，关闭待绘帧。重新可见时重置采样时间并请求关键帧。停止时取消定时器、动画回调、可见性监听并逐路关闭解码器。最后一个可见订阅离开即关闭共享编码器并释放源画布。迟到的帧仍由接收方关闭。
6. 工作台切换布局时保留全部挂载点，免插件多窗口最多 16 个。[Sample](../../pages/workbench/components/monitor-wall.tsx) 保留画布节点，隐藏路的 `PreviewRun` 卸载时停止测试源、清空本轮统计并将画布宽度归零。恢复多画面时重新申请绘图缓冲，从关键帧和新统计开始，原会话记录的首绘时间保持不变。离线点呼和会议复用这一入口。原版的子节点和媒体流由 SDK 管理。

缺少 WebCodecs、编解码报错或持续 3.5 秒没有画出本地帧时，页面切到明确标注的 Canvas 绘制。回退仅用于校准图。队列峰值是两个编解码 API 待处理数之和，不包含显存或已转交浏览器的全部帧。

## 自己验证

在工程根目录运行 `npm run dev`，打开[离线监控](http://127.0.0.1:5173/sdk/multi/index.html?demo=1)。观察首绘、路径和帧率，切到其他标签几秒，再回来释放一路并重开。页面仅订阅低频统计，逐帧内容不会进入 React 状态或日志。

需要定位原播放链时，先 `npm run build`，再运行以下独立测试。所有实验只在本机 Playwright 测试文档及其专用线程生效，不会写入 `vendor` 或交付物。

| 观察点                                           | 命令与源码                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 直连、打包、WASM 与双路是否能连续输出            | `npm run test:media`，见 [media.spec.ts](../../../tests/e2e/media.spec.ts)                                                                          |
| 主线程晚消费 90 ms，如何区分关闭帧与确认消费     | `npm run test:flow`，见 [frame-probe.ts](../../../tests/e2e/frame-probe.ts)                                                                         |
| 实际送入速率、禁绘后解码输出、转移独占 I420 副本 | `npm run test:compare`，见 [playback-sample.ts](../../../tests/e2e/playback-sample.ts) 及 [transfer-probe.ts](../../../tests/e2e/transfer-probe.ts) |
| 重开后的线程数、内存回落与浏览器进程占用         | `npm run test:cycles` 和 `npm run test:stability`，见 [media-flow.spec.ts](../../../tests/e2e/media-flow.spec.ts)                                   |

## 两类停流时序

`npm run test:calls` 先让一张真实 `VideoFrame` 入队，在定时绘制前挂断，观察 `pending-*.json` 中收到与关闭的差。随后交替调用三类媒体，查看 `calls-*.json` 的 `remaining`、`afterRequest` 和 `closed`。前两项能区分首次释放与测试补救，最后一项检查收尾。设置 `ICP_CALL_ROUNDS=8` 以复测两轮完整组合。

- [opening-release.ts](opening-release.ts) 只记录本次 3003 或 3006 的建链与本地释放意图。真正的采集器在原函数内，另需 [withOpeningChecks](../../../tests/e2e/media-fixture.ts) 检查异步边界。只安装外层观察器无法防止所有迟到的写入。
- [frame-owner.ts](frame-owner.ts) 只管已经转移给页面的消息 115。断链前关闭待绘帧，共用画面时向每位仍在本批的同步消费者交付独立句柄。消息 112 沿用原像素绘制与 130 确认协议，`--flow` 由 [yuv-draw.ts](../../sdk/bridge/yuv-draw.ts) 保护取消、确认和本批窗口。消息 114 由 [pcm-delivery.ts](../../sdk/bridge/pcm-delivery.ts) 在上级通知返回后核对连接及播放器，避免同步挂断后继续投递。三者均不让本轮回调里加入的窗口收到旧数据。

## 多路压测

Windows 上运行 `npm run test:ladder`，按 720p 和 1080p 各跑一组，从 1、2、4、9、16、24 到 36 路顺序建链。每档全部首绘后开始采样，停流后继续观察 3 秒。逐档报告在 `dist/reports/ladder-*.json`，保留前一次数据请在复测前另存。浏览器套件须串行执行。

| PowerShell 环境变量                    | 范围                                                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ICP_BROWSER`                          | 默认本机 Chrome，也可设 `firefox`。仅 Chrome 读取 CDP 进程工作集与私有提交                                                                                                                             |
| `ICP_LADDER_MAX`、`ICP_LADDER_SECONDS` | 上限须为上述档位之一，默认 9 路。每档采样 5 至 300 秒，默认 10 秒                                                                                                                                      |
| `ICP_LADDER_DEMUX`                     | `original` 原链，`guard` 只加待绘帧保护，`light` 再加 [H.264 组帧](h264-assembler.ts)，`video-only` 进一步移除该 Worker 的 WASM 工厂，遇到降级需求即失败退出                                           |
| `ICP_LADDER_CLOCK`                     | `original` 沿用模拟器调度，`aligned` 仅校正喂流时基，报告另加 `-aligned`                                                                                                                               |
| `ICP_LADDER_DRAW`                      | 默认为 `timer`。在启用待绘帧保护的分组可设置 `immediate`，仅对照 115 在消息回调内同步绘制，报告另加 `-immediate`                                                                                       |
| `ICP_LADDER_TRACE`                     | 默认 `0`。设为 `1` 时按路统计帧尾、组帧、解码提交、输出、转移、队列水位与回调等待时间，报告另加 `-trace`                                                                                               |
| `ICP_LADDER_QUEUE`                     | 默认为 `original`。只在 `video-only` 且开启分段观察时可选 `short`、`ack`、`window2`、`window3`。依次为解码水位 12/6、原水位下归还帧后回传 131、同样回传 131 并允许两张或三张未确认帧。报告追加对应后缀 |
| `ICP_LADDER_COOL_SECONDS`              | 默认 `3`。设为 `30` 时，在达到指定上限或触发卡顿保护的档位继续观察到 30 秒，报告另加 `-cool30`。内存阻止启动下一档时不会回头补测                                                                       |

分段观察读取 [decode-probe.ts](../../../tests/e2e/decode-probe.ts) 的每路计数。`rows[].decoders` 中各项独立按自身的 `elapsedMs` 换算帧率。检查 `evicted` 与 `unmatched` 后再解释 `meanMs`，两项都为零时可用 `pendingStart + submitted - output = pendingEnd` 核对在途帧。末档 `cooldown` 记录停止后的实际毫秒数，Chrome 另存进程快照。解码请求和页面接收的采样边界略有不同。

在 `window2` 和 `window3` 组查看 [createFrameWindow](frame-window.ts) 和 `decoders[].delivery`。每路收到首条 131 后对新发送计数，不包含协商前的突发。统计从开启保护到稳定期结束，超时放行或峰值超过指定上限时会先检查停流，再标记失败。只在模拟器每路单消费者下试用。

[保护预算](../../../tests/e2e/ladder-memory.ts)在启动前和播放中分别检查 Windows 可用物理内存与系统提交余量。出现停止原因请先检查报告，不跳过前档。关闭测试页即可撤销全部响应修改。轻量路径只覆盖固定头 H.264 合成视频，未经音频、多媒体同步和真实设备验证。

相关原理见[视频笔记](../../../../docs/video-monitor.md)，实际设备、参数、数值和限制见[验证记录](../../../../docs/validation.md)。

## PCM 播放候选

`PcmRingBuffer` 将解码后的交错 PCM 写入定长环形内存，`PcmAudioScheduler` 在调用方触发时最多排入一个完整 `AudioBuffer`，并限制 AudioContext 时间轴前方未播放的长度。候选跟踪活动 `AudioBufferSourceNode`，播放结束时断开，销毁时清空队列、停止并断开节点。`AudioContext` 由会话持有，调度器销毁不会关闭共享上下文，也不会创建自己的定时器。

免插件 Worker 和页面把 C++ 音频回调的第三个整数命名为 `pts`。本地浏览器探针已对当前锁定 Worker/WASM 哈希组合实际解码合成 PCMU 包，Chromium 与 Firefox 都观察到该值等于输入 `cid`，而不是 RTP 时间戳。相邻播放器目录的 C++ 源码与打包文件构建映射仍有差异，所以该结论限定当前锁定哈希组合；版本切换后应重跑探针。没有经核实的音频时钟时，候选只按样本容量限流。队列容量、播放块和排程范围都由调用方明确提供，合成测试中的数字不作为业务默认。

在 `ICP-React/` 根目录运行 `npm run check` 可执行假 Web Audio 节点测试，覆盖溢出时保留新样本、声道拆分、排程上限、异常失败统计和逐节点销毁。测试不连接真实 `AudioContext`、麦克风、MSP 或旧 Worker，不能测出扬声器时延或验证呼叫改善。另运行 `npm run test:audio` 在真实浏览器对照 PCMU 与 PCMA 的两条播放路径。`src/sdk/audio/pcm-output.ts` 在原定时器绑定前接入独立候选，切换扬声器时创建新实例。`npm run build:media` 及 `npm run test:candidate` 验收不带诊断钩子的产物。原理和测量限制见[视频笔记](../../../../docs/video-monitor.md)。

## 跨线程计时和启动限流

仅用于 `test:ladder`。同时开启 `ICP_LADDER_TRACE=1`、`ICP_LADDER_TIMELINE=1` 后按线程和序号配对 115 转移、页面接收、关闭和可选的 131 返回。每路上限 2048 个序号。支持 `ICP_LADDER_LAST_SECONDS` 单独延长末档稳态，计时开启时最多 60 秒，关闭时最多 300 秒。`ICP_LADDER_COOL_SECONDS` 可选 3、30 或 60 秒。

在 `video-only` 上选择 `ICP_LADDER_QUEUE=startup` 还要求打开上述两项计时。第一张确认前只允许一张在途，之后按三张窗口继续。出现 1000 ms 超时让位仍判失败。旧应用可能从不回复确认，禁止直接当作默认配置。复现参数见[交接计划](../../../../docs/handoff.md)。

## 缩放与退出复测

在上述 video-only、aligned、分段观察下设置 `ICP_LADDER_SCALE` 为 `staged` 或 `direct`，默认 `off`。分别保留原中间画布或只在本次响应跳过中间画布。固定小窗，送入、目标绘制和指定分支计数不一致时失败。用 `ICP_LADDER_RUN=1` 至 `99` 区分交错轮次。执行 `npm run test:compare -- --grep '同帧缩放像素差'` 单独比较同帧 RGB，不将读回耗时计入分档结果。

设置 `ICP_CALL_ROUNDS=12`、`ICP_CALL_COOL_SECONDS=60`，执行 `npm run test:calls -- --grep '建链与待绘帧保护|建链探测时断开'`。可选 0、30、60 秒，默认 0 沿用原报告名。非零使用轮数和观察时长区分，末轮后不切页、不强制回收。逐路释放失败后仍尝试收完其余建链，再抛出首个异常。测试不会修改旧包或代替原 SDK 登出。
