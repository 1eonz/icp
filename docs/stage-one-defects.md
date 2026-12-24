# 第一阶段免插件缺陷处理记录

2026-12-23 · 多窗口 SDK `026.100.090` · [试用与回退](stage-one.md) · [本轮验证](media-review.md) · [媒体原理](video-monitor.md#65-解码线程恢复后为什么还要等一张关键帧)

**本轮只修改组合版的免插件实现及其测试。** 清单来自外部静态审查，下表按原编号记录实际触发条件和处理。新增两对可复编的会话供件，旧工程、既有 `vendor/` 快照、插件实现、共享线程和上级的加载入口不变。默认 Demo 仍使用锁定的原件。测试中的设备拒绝、超时和线程故障由本机注入，不能据此判断现场崩溃的根因。

## 与后续报告的对应关系

2026-12-24 的[追加复核](stage-one-review.md)使用 P1、P2、P3 编号。下表保留 B5、C6 原处理范围。第四批补齐 P2-2 的设备枚举异常和 P2-3 的监控控制回调，见[第四批回归](validation.md#设备枚举与监控控制回归)。其余日志分支见 P2-4。C3 和 D2 分别对应 P2-7 和设计-7，仍保留历史回执及同步完整录音导出。前两批见[静音换麦的前后对照](validation.md#静音换麦与采集失败恢复)。第三批补齐 P1-3、P1-4、P2-1 和 P3-3 图片等待，见[第三批验收](validation.md#语音和解码失败通知与全量静音)。

## 如何沿症状定位

| 现象 | 首先区分 | 可重复检查 |
| --- | --- | --- |
| 连接还在，画面停止 | 无包、缺关键帧、解码器不再出帧、画布不可用是四种状态 | 查 112/115 是否到页端、130/131 是否发回，另看实际绘制和 132/133。确认数不代表绘制成功 |
| 换麦或换扬声器后没声音 | 业务受理、浏览器授权、音轨和播放节点就绪分属不同阶段 | 先看两类回执，再看旧输入何时结束、候选能否接管和挂断后是否仍有设备 |
| 点呼或会议结束后资源不降 | 旧连接、正在建立的同号连接、共享监控从窗可能同时存在 | 按对象检查预览、播放器、监听、线程、音频图和 WASM 回调，不能只检查 `cid` |
| 长时间录音或广播占用内存 | 全量历史、可复用样本与停流后滞留要分别测 | 比较 `getRecordData()` 的长度和每个样本。挂断后再看旧录音器、设备与回调是否还可达 |

## 监控编号与并发启动

- **编号保持。** [临时恢复表](../ICP-React/src/sdk/noplugin/page/connection-recovery.js)覆盖播放器摘表到下次握手的空档。重试沿用原类型编号、地址、音视频 SSRC 和开通处理器。异常后只从本地通话表确认原业务，成功后上级仍按原号挂断。耗尽时补查并在仍通话时正常释放，绝不由 SDK 再发 `monitorVideo`。共享窗口、主动挂断、同号新路、容器转交、页面退出和关闭全部都不允许复活。未更改平台重试、服务器字段、共享业务脚本或上级调用方式。
- **连接失败。** [收包线程](../ICP-React/src/sdk/noplugin/rtp/transport.js)的 WebSocket 构造被同步拒绝时没有后续关闭事件，原异步消息处理器可能只留下未处理的拒绝。现在按本地阶段和原号交给原 7 号清理入口，未创建播放器就不发解码初始化。缺少服务器关闭码时不伪造。收包 Worker 本身无法加载或出图后因未捕获异常自行退出，也可能等不到套接字通知。[建链入口](../ICP-React/src/sdk/noplugin/page/connection.js)按当前线程对象处理这两类本地失败。普通套接字错误仍等实际关闭。只有已获监控开通通知且仍在通话的多窗口监控允许恢复。网络打开、等待容器、解码探测后均重新核对窗口，允许首次未渲染的容器在等待期交付。一旦绑定节点则只认原对象。与单路已经出图再断开分别测。
- **资源隔离。** 同页编译复用按同源精确路径和在用线程计数。[页端](../ICP-React/src/sdk/noplugin/lifecycle/page-module.ts)不读取音视频数据，[解码端](../ICP-React/src/sdk/noplugin/lifecycle/decoder-module.ts)各自实例化，堆和函数表隔离。一次加载失败不污染后续开通，克隆和实例化故障只能让相应读者退回原厂加载。同一线程在下载期间复位沿用一次端口应答，实例化超时后拒绝安装旧运行时，也不会因其迟到错误追加下载。最后一路退出清空引用。它不能代替网络重连，也不能保证 16 份解码内存和图形资源够用。
- **连续送音。** [解码输入](../ICP-React/src/sdk/noplugin/decoder/input.js)在同线程自愈时只暂存最近的 PCMU、PCMA、AMR 完整包，按最多 10 包且不超过 200 ms 取交集。只有同一通话在[第四次故障换线程](video-monitor.md#75-第四次故障时怎样区分在途声音和已经播放的声音)前经原端口确认交回的未解码声音才允许跨代接续。已经交给解码器的包、主动挂断或另一通话均不可重播。另行量化进播放器前缺口、进入排程的缺口和最长排程空隙。收齐数据也可能发生短暂停顿。
- **证据边界。** 另一台电脑的排队重试源码当前不可得。这里未推断该实现的具体缺陷，后续可按[复测步骤](build-contract.md#监控故障与并发启动复测)对照握手、开始编译、实例就绪、首输出和释放的时间顺序。原 SSRC 能否在平台重新建立媒体连接须留给现场验证。

## P0 与 P1

| 编号 | 处理、兼容决定和验证 |
| --- | --- |
| A1 | [线程自愈](../ICP-React/src/sdk/noplugin/decoder/recovery.js)连续自愈最多三次，距上次恢复满 60 秒重新计数。再次失败或收到配置前已无法继续运行时，发送内部 133 并保留旧退出标志。脚本加载失败或收到配置前自行退出时，[页端](../ICP-React/src/sdk/noplugin/page/decoder-fallback.js)按线程对象记下失败，待当前连接挂载完成才恢复。各类故障共用一次替换机会，只换解码端及其端口，保留收包、WebSocket、播放器和上行。再耗尽或创建失败会撤下失效引用、归还名额并记录错误，仍可走原挂断和重开流程。没有伪造服务器断链、点呼释放或入会事件。[真实线程试验](../ICP-React/tests/e2e/media-flow.spec.ts)分别注入首次脚本响应 503、等待容器时退出和连续四次运行错误，每次检查新画面的三平面上传。 |
| A2 | [自愈清理](../ICP-React/src/sdk/noplugin/decoder/shutdown.js)保留最新 122 透传订阅和已收到的 2 号摄像头规格，复用本代加载器恢复，挂断及取消订阅优先。旧代返回不能复活。[单元测试](../ICP-React/tests/unit/integrated-decoder-recovery.test.ts)核对旧代回调。[打包线程回环](../ICP-React/tests/e2e/integrated-worker-recovery.spec.ts)只初始化一次摄像头，三次自愈前后分别送 116 和 117，核对 111 的 RTP 帧尾和 112 的实际像素。通常点呼的上行在页端编码，不能把旧入口失效推定为所有点呼必然断流。 |
| B1 | [静音和恢复](../ICP-React/src/sdk/noplugin/page/volume.js)按本路 `capture` 判断。仅有上行也能静音，只有下行返回原字符串失败码。全局 `-1` 遍历方式保留。 |
| B2 | [扬声器切换](../ICP-React/src/sdk/noplugin/player/decoder/speaker.js)先选中输出再交接。沿用音量和暂停状态，失败、再次选择或停止均关闭候选音频图。新输出失败时旧输出继续接收样本。`switchSpeaker` 仍为 `Promise<void>`，不向上级补发新的结果。[浏览器用例](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)分别核对播放节点实际排程、发起关闭和音频上下文最终关闭。 |
| B3 | [原生编码](../ICP-React/src/sdk/noplugin/player/capture/encoders.js)保留初次明确不支持时的旧兼容档。探测拒绝或超时、最终配置不可用、编码故障，或积压超过 30 帧且 3 秒无输出，转[软件编码](../ICP-React/src/sdk/noplugin/player/capture/software-encoder.js)。每代只交接一次，首次探测拒绝时不再重复查询。沿用原生写端的 `ArrayBuffer`，按设备画幅等比缩小至 640×480 范围。语音继续通过原回调发送，不重开设备。软件编码失败走原错误入口。[浏览器用例](../ICP-React/tests/e2e/integrated-codec-fallback.spec.ts)用真实 WASM 核对 1280×720 降为 640×360、H.264 参数集、帧尾和停视频后的语音续送。 |
| B4 | [页端等待](../ICP-React/src/sdk/noplugin/lifecycle/browser-wait.ts)与[解码线程](../ICP-React/src/sdk/noplugin/decoder/webcodecs.js)的单次能力查询上限均为 3000 ms。线程探测最终失败或配置抛错时直接用本路 WASM，先发 132 再输出 I420。超时不永久写入不支持缓存。16 个挂起探测用受控时钟验证。[打包线程](../ICP-React/tests/e2e/integrated-worker-recovery.spec.ts)另检查真实定时器和迟到支持结果前后的画面。 |
| B5 | [设备操作](../ICP-React/src/sdk/noplugin/page/device-control.js)与[设备切换](../ICP-React/src/sdk/noplugin/page/switch-device.js)捕获同步异常和拒绝，复用无设备或空能力分支。查询临时借用的摄像头轨道即使能力读取失败也要归还。错误原因只在本地做摘要，保留上级结果结构。 |
| B6 | [换麦](../ICP-React/src/sdk/noplugin/player/capture/switch-microphone.js)仅申请音频，保留原视频轨、预览与编码器。内置录音器就绪再交接，静音状态跟随当前通话。失败保留旧设备，掉线仍由原静默保活处理。再次选择、重新初始化或挂断撤销待用录音器，迟到轨道单独归还。文件广播和自定义输入处理沿用已有入口。[视频电话用例](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)分别检查拒绝后旧波形、静音中的 PCMU 保活和恢复后的新波形。 |
| B7 | [监控重连](../ICP-React/src/sdk/noplugin/page/reconnect.js)恢复绘制后，原 5 秒查询超时只补查一次本地共享线程。两次未知保留画面，有效全表缺号或明确不在通话才关闭。挂断或同号重开使旧查询失效。未扩大服务器重连次数。 |
| B8 | [多窗口绘制](../ICP-React/src/sdk/noplugin/page/frames.js)仅在有窗口完成绘制后通知首帧。WebGL 不可用时，[播放器](../ICP-React/src/sdk/noplugin/player/render/software-output.js)把紧凑 I420 复制到临时 `VideoFrame`，用 2D 画布绘制，退出时必定关闭。不能取得二维上下文或构造临时帧时跳过当前显示，仍归还帧并确认。GL 申请失败后按 1 至 5 秒间隔重试，独立播放器只在新帧到达时尝试。[画布交接](../ICP-React/src/sdk/noplugin/page/render-channel.js)成功或停流时撤销恢复监听并归还缩放表面。旧绘制器关闭抛错不阻断交接。[双浏览器用例](../ICP-React/tests/e2e/integrated-codec-fallback.spec.ts)校验亮暗像素、旋转、临时帧释放与恢复后的上传。 |

## P2 与 P3

| 编号 | 处理、兼容决定和验证 |
| --- | --- |
| C1 | [播放器解码](../ICP-React/src/sdk/noplugin/player/decoder/webcodecs.js)按同一编码族读写熔断键。`avc1` 对应 H.264，`hev1` 对应 H.265。不会因一个编码族失败禁用另一个。 |
| C2 | [页端创建](../ICP-React/src/sdk/noplugin/page/video-call.js)核对返回对象的挂载与停止方法。保留公开构造器的错误返回和仅采集的业务分支，错误对象不进入播放器表。 |
| C3 | **保留旧回执差异。** 找不到目标实例时，操作回调为数字 `rsp: -1`，历史事件仍为字符串 `rsp: '0'`。设备枚举本身失败走原单次失败回执。硬件操作沿用 100 ms 延迟，不能用先返回的事件推定硬件成功。只有本次选择仍有效且已实际成功才记住设备。统一这两个值会改变上级约定。 |
| C4 | [码流查询](../ICP-React/src/sdk/noplugin/page/windows.js)遇到无解码器或投递抛错时，经原 `OnQueryVideoInfoResult` 返回失败和原类型 `cid`。不重复发送受理回执。 |
| C5 | [提示音](../ICP-React/src/sdk/noplugin/page/ringtone.js)按播放实例管理音源、元数据回调和两遍时长定时器。同号重播时先注销旧监听与时钟，批量关闭使用快照。 |
| C6 | [线程入口](../ICP-React/src/sdk/noplugin/decoder/commands.js)记录处理阶段、数字命令和筛选后的异常类别。避免输出整条媒体消息、异常原文和栈。 |
| D1 | [解复用](../ICP-React/src/sdk/noplugin/decoder/demux.js)每帧检查队列。回到低水位即解除积压限制。若实际跳过预测帧，则等待下一张关键帧，避免把参考图不完整的后续帧交给解码器。正常等帧期间暂停停滞判定。长关键帧间隔仍会影响恢复时间。 |
| D2 | **保留同步全量导出。** [录音历史](../ICP-React/src/sdk/noplugin/lifecycle/recording.ts)保留已有的麦克风分块和零样本压缩。内部 WAV/AMR 广播仅复用 4096 个样本逐点相同的包，最多索引 512 个候选。读取 `pcmBuffer` 时还原独立包。600 轮合成循环中 1800 包仅有三份不同波形，仍需顺序索引。[不同波形对照](../ICP-React/tests/unit/integrated-broadcast-history.test.ts)验证了索引相同但波形不同的两包不会混用。连续 513 个不同包再送首包，索引保留 512 个候选，仍按原顺序导出全部 514 包。8 kHz、单声道、16 位连续不同样本约 54.93 MiB/小时，导出还需要整份副本。不能静默截断或承诺恒定内存。 |
| D3 | [宿主样式](../ICP-React/src/sdk/noplugin/player/render/host-style.js)记录实际节点、原行内值及优先级。最后一个使用者归还 SDK 写入的定位、背景和隐藏属性，保留宿主后写的值、原窗口尺寸及同名新节点。 |
| D4 | [多窗口建链](../ICP-React/src/sdk/noplugin/page/install.js)复用 3003/3006 同号、同源、同窗口且无独立应答的有效连接。换源或带应答时先完成新连接构造和端口投递，再按实例退出旧路。挂载完成但登记任务尚未退出时也遵守这个顺序。同步构造失败保留旧连接，主动挂断仍优先。关闭共享从窗不标记主窗待挂断。[受控时钟用例](../ICP-React/tests/unit/integrated-session.test.ts)检查挂断、同号重开、停止回调再换源及回执次数。另保留 15 路监控，第 16 窗轮换监控、点呼和会议 24 轮，每次重复开通，按对象核对旧帧归还与最终释放。[打包链用例](../ICP-React/tests/e2e/media-flow.spec.ts)核对换源端口失败后的持续绘制和退出。 |

## 架构建议及范围

- **E1、E5 部分采纳。** [内部媒体消息表](../ICP-React/src/sdk/protocol/media-messages.ts)只在组合版登记 133。解码线程向页面报告耗尽，故障窗口内另在原 RTP 专用端口用带 `phase` 的 133 [收回尚未消费的声音](media-review.md#故障期间的通话)。保留旧字符串通知，主动停止仍经私有端口确认。未向共享信令、服务器、MSP 或上级增加编号。页端的设备和编码故障由资源持有者处理。
- **E2、E3 按入口处理。** 一次读写、持续事件、媒体透传分别管理。[共享线程请求](../ICP-React/src/sdk/noplugin/page/window-routing.js)避免同毫秒编号覆盖，仅删除本次读写回调。能力探测、枚举、候选音频节点就绪有时限，用户权限弹窗不加超时，原服务器重试和回执时间不变。
- **E4 延后。** 旧实验仍引用 `src/sdk/bridge` 与 `src/runtime/media`。本阶段继续复用，稳定后再决定是否迁移。未启动第二阶段。

## 本机复测与回退

在 `ICP-React/` 执行下列命令。每一步成功再继续，故障注入只在测试进程内生效。完整分档与本次数据见[本轮音视频验收](media-review.md)和[缺陷首轮复测](validation.md#第一阶段缺陷复测)。

```powershell
npm run check
npm run build:integrated
npm run verify:integrated
npm run build
npm run verify:demo
npm run test:integrated -- integrated-codec-fallback integrated-device-handoff integrated-player-release integrated-capture-release camera-input
npm run test:integrated-bridge -- --grep '同号换源失败|等待容器时退出|原生解码探测超时|解码脚本首次加载失败|缺少 WebGL|摄像头 116|连续故障三次'
```

如上级观察到回调数量、加载路径、画面或音频回退异常，先停止全部媒体，关闭同源页面并确认专用及共享线程退出。将测试基址切回上一次核验过的整套 `runtime/`，清理同源缓存后重新打开页面。逐件核对匹配的 `sdk.json`，避免混用不同版页端、线程、播放器及 WASM。保留浏览器版本、分辨率、输入帧率、操作顺序和不含业务内容的资源计数。
