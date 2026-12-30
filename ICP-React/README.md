# ICP 免插件 SDK 与 React 联调台

这是与 `eSDK_JS/` 同级的独立工程。一个 npm 项目管理 React 多页面、会话、SDK 与 UMP 适配、原版 Worker、播放器、WASM 和测试。原有上级应用继续使用已交付的脚本和目录。新调试站点可单独部署或撤下。

继续开发请先读[交接文档和下一阶段计划](../docs/handoff.md)，复查结论时再看[实测记录](../docs/validation.md)。

## 第一阶段多窗口 SDK

插件和免插件共用一套多窗口运行目录。`eSDK_JS` 负责公共接口、信令与插件维护。`ICP-React/src/sdk/noplugin` 负责免插件的收包、解码、采集、播放和回收。上级继续用原有 `mode`、`new ICPSDK(config)` 和 `cloudICP.dispatch.*`，不需要引入 React。详见[第一阶段计划与观察清单](../docs/stage-one.md)和[旧工程升级步骤](../docs/upstream-sync.md#第一阶段源码同步)。

排查解码中断、切换设备、重复建链和资源释放时，先按[第一阶段缺陷处理记录](../docs/stage-one-defects.md)查对应源码与用例，再看[本轮复测和未测范围](../docs/media-review.md)。普通 Demo 使用锁定原件，验证修复时请选择下面的组合版入口。

监控恢复与关闭沿用原 `cid`。多路共享只读编译结果，每个解码 Worker 单独持有堆。第一阶段运行供件来自页端 `vendor/media/sessions-v1/page64` 和解码线程 `vendor/media/sessions-v2/worker64`，执行 `npm run verify:wasm-sessions` 与 `npm run test:wasm-sessions` 检查配对及真实字节回环。仅维护原生代码时需要[独立复编](../docs/build-contract.md#复现会话编解码供件)。

在本目录使用 Node.js 26、npm 11。全新检出先执行 `npm ci`。常规构建不读取同级旧工程、历史实验缓存或发布脚本。

```powershell
npm run check
npm run build:integrated
npm run verify:integrated
```

输出在 `dist/sdk/integrated-摘要/`。`sdk.json` 记录 37 个文件的来源与摘要，`runtime/` 是整套接入目录，包含 19 段提示音。保留原相对位置，不能再用旧包覆盖 `ICPSDK_ALL.js`、`worker.js` 或 `msp-plugin.js`。参见[构建清单、原接入顺序和回退](../docs/build-contract.md#第一阶段组合构建)。如需排除现场复制漏件，`npm run verify:integrated -- --js-dir <本机多窗口js目录>` 可对照本地 `js` 副本的 8 个改件，不访问服务器。

需要在两台机器间传递同一套文件时，先完成上面的构建，再执行 `npm run pack:integrated`。本机压缩工具使用 Python 3.12 标准库，输出 `dist/evaluation/icp-multi-026.100.090-stage1-摘要.zip`，不会上传。已有同名包只核验，不覆盖。解压后由静态站点提供 `runtime/` 下的目录，`sdk.json` 留给维护者复核。详见[打包与复核](../docs/build-contract.md#本地试用压缩包)。

### 调试组合版

```powershell
npm run build
npm run verify:demo
npm run preview:integrated
```

打开[多窗口工作台](http://127.0.0.1:4517/sdk/multi/index.html)查看参数、发起调用并观察回执和后续事件。第一次可以先打开[离线演示](http://127.0.0.1:4517/sdk/multi/index.html?demo=1)，等首路显示“首绘”后选“园区大道”并点“开始监控”。两格都出图后释放窗口 2，观察窗口 1 仍在播放。该页使用模拟业务与校准图，适合熟悉步骤。要检查 SDK 实际媒体路径，在[监控模拟器](http://127.0.0.1:4517/sdk/multi/mock-monitor.html)选择「打包产物链」。独立 [UMP](http://127.0.0.1:4517/ump/standalone/index.html) 仍用原件。普通 `npm run dev` 和 `npm run preview` 保留锁定运行件。调试结束先停止媒体，关闭同源标签，再用 Ctrl+C 停止本地服务。

使用原版 SDK 联调时，多窗口免插件握手成功后工作台即登记 `MSPNotify.onMediaNotify`，不会自动开启透传。需要检查实际数据时，对已建立的通话显式调用 `device.setMediaMode`。插件模式还会监听 `OnSetMediaModeResult`。工作台每秒汇总各格式的通知次数，`typedBytes` 只计能确认的二进制长度。失败立即单列，原始字节、设备和通话编号不进入这份摘要。本地采集失败后下行仍可能正常，请分别观察数据与通话释放。见[检视与验证](../docs/validation.md#跨业务开通与媒体透传)。

#### 使用本机录制对照帧率

测试监控视频或会议下行时，在 `ICP-React/` 下运行 `npm run build:integrated`、`npm run verify:integrated`、`npm run preview:recording`，打开[独立录制页](http://127.0.0.1:4518/sdk/recording/)。该入口只提供经核验的多窗口组合及内存中的回放页，不需要构建 Demo 或加载 UMP。`ICP_PORT` 和 `ICP_BASE` 可改变端口和子目录，按命令显示的地址访问。

在已核验完整 Demo 的机器上，`npm run preview:integrated` 也提供工作台的“录制回放”入口。在受控环境同时选中 `index.json` 和同批任意几路 `rtp_*.bin`。页面按索引顺序编号，不显示文件名、号码和原始同步源。停止保留最后一组读数，清空释放文件。普通预览和交付用的 SDK 包没有该页面。

1. 先跑单路，再按机器余量增加路数。首组视频参数可能在第 4 秒才到，先等首画。选择 WASM 可复现软解，自动探测组还要核对每路实际解码方式。选择超过四路时默认只显示画面、路号、状态和实时帧率，停止后显示整段均值。勾选“逐路详情”可展开入包、解码、送达和绘制计数。详情会改变画布尺寸，做两组对照时请保持相同布局。
2. 比较同一路段、同一前台窗口和相同像素比。勾选“原尺寸亮度纹理对照”跑完一轮，再取消勾选重跑，交换顺序重复。小窗优化只在同页多路 I420 同时绘制且实际视口足够小时启用。检查“小窗优化”帧数和画布像素，再看逐路均值、在途丢弃、确认往返和最长间隔。
3. “暂停输入”只冻结文件时钟。均值和最长间隔会包含暂停时间。循环每轮关闭后重建媒体连接，不能拿循环跨段的停顿当作现场断流。输入结束后仍会等待尾帧和确认。若显示收尾超时，请勿将该轮数字当作完整结果。画面仍含现场内容，请勿截图、上传或放进静态目录。
4. 停止后点“保存本轮统计”。`icp-replay-stats.json` 只包含核验过的组合版本、本轮参数、匿名路号、负载类型、尺寸、计数与相对耗时。先核对 `sdkId` 与页头、终端打印的组合目录名一致。使用 `pt`、`durationMs` 和 `packets` 确认对照各路的输入条件，PT 102 为 H.264，PT 104 为 H.265。仅将 `completed` 为真、`hidden`、`paused`、`layoutChanged` 都为假的完整跑次用于前台稳态对照。`codec` 记录最后一次送达的类型，`wasmFrames` 与 `webCodecsFrames` 分别统计两类送达数。核对 `canvasWidth`、`canvasHeight`、`sampled`、`meanFps`、`meanRenderMs`、`ackMs`、`maxGapMs`。确认 ≥40 ms、≥50 ms 分别对应 25 和 20 fps 的名义帧间隔，两者不能相加。浏览器外另记机器配置、浏览器版本。

查看 `dropped` 中的 `dropBefore5Ms` 和 `dropAtLeast40Ms`，可区分上一张等确认不足 5 ms 和至少 40 ms 时各丢了多少张。其余为 5 至不足 40 ms。多张输出可能在同一次确认前被丢弃，不能将这些张数当作慢确认次数。独立回放在响应副本中关闭调试保存，无需清除原站的设置。

**会议录制**支持一条 H.264 合成图和同连接的 PCMU 混音。每次选文件、换起始路或改变路数都恢复静音，仍会解码声音。在允许播放现场谈话的环境里，可于开播前勾选“播放会议声音”。播放器无法确认静音时会中止本轮。内容只在本机使用，切勿上传录制、原始索引、截图、声音或带身份信息的日志。回放只模拟下行，不登录、不建会、不启用采集。需要复核实际 3003/3006 的等比与铺满时，另跑下方的合成图测试。

按 `audioPackets`（文件混音包）、`pcmuSubmitted`（送入软解）和 `pcmBlocks`（页面收到的 114）依次看缺口。每块为 8 kHz 单声道 160 个 Int16 样本，`pcmSamples` 应为块数的 160 倍。`audioGain` 是播放器读回的增益，零表示静音。送达和增益都无法证明声卡实际听感。起播时原链路仅暂存最近 10 包且每包最多 200 ms，末尾请等页面正常收尾后再比较。`sourceMismatches` 是实收源与登记源不同的轨道数，取值 0～2。原同步源不会写入统计。

```powershell
# 将变量指向同一批会议的本机目录，目录中只需 index.json 和配套的 rtp_*.bin。
$conference = '../docs/doc/doc/mock-recording/record-20261225-conf-0959'
npm run verify:recording -- $conference
# 两个版本的原生软解逐包对照画面和 PCM，不输出原始内容。
npm run test:recording-codec -- $conference
# 同一组合和原始采集节奏，两次都静音。交换顺序重复，避免把系统负载差异当成优化。
npm run test:recording -- $conference --full --direct-video
npm run test:recording -- $conference --full
# 单独核对起播时有多少混音在等待、实际补投多少、未提交多少。
npm run test:recording -- $conference --full --probe-audio
# 自动探测组按最终实际解码类型记录，WebCodecs 不能单独证明硬件加速。
npm run test:recording -- $conference --full --auto
# 逐条比对解码线程的媒体输出与页面通知。命令行只打印计数，回放仍保持静音。
npm run test:recording -- $conference --auto --probe-media
# 从已校验的会议混音分出 PT 0，逐次完整回放组呼、2003 和 2007。每种约一分钟。
npm run test:recording -- $conference --probe-voice
# 权限由本机替身明确拒绝。分别把相同下行交给视频点呼和会议，检查失败后仍能出画、送达混音。
npm run test:recording -- $conference --probe-call=video --auto --probe-media
npm run test:recording -- $conference --probe-call=conference --auto --probe-media
# 独立上级页由公开 register 登记，用合成 PCMU 检查重注册、组呼换权和停止。
npm run test:integrated -- --grep 公开媒体订阅 --trace=off --workers=1
# 十域操作号静态对照和三种模式的模拟回执。无需本机录制，不连接登录、短信或其它真实服务。
npm test -- tests/unit/sdk-business-routing.test.ts
npm run test:integrated -- --grep 十域 --trace=off --workers=1
# 用合成白图检查实画黑边，无需上述文件或摄像头。
npm run test:integrated -- --grep 会议合成图
# 可选，本机需有可信 FFmpeg。未加入 PATH 时用 ICP_FFMPEG 指向可执行文件。
node tests/baseline/conference-ffmpeg.ts $conference
```

`--direct-video` 只在单路会议 WASM 整段对照的测试响应中把短等待预算设为 0，不改变磁盘上的 SDK。默认预算为 12 ms，实际执行还受任务调度影响。独立 FFmpeg 检查仅支持本批视频序号连续、单 NAL 或 FU-A 的会议文件。它按视频时标重组，跳过开头缺少参数的预测片，末组无后续时标则不提交。严格解码只输出计数，不生成音视频文件。见[会议复核](../docs/media-review.md#一键组会与下行合成图)。

`--probe-audio` 只在单路整段回放的收包线程测试副本里计数。`held` 是解码器就绪前尝试暂存的包数，`forwarded` 是首次就绪时实际补投的包数，差值 `missed` 必须等于文件混音包数减去 `pcmuSubmitted`。缺少就绪、解码线程换代、多次补投或数字不符都会报错。请与 `--controls`、`--repeat` 和 `--probe-tail` 分开运行。

`--probe-media` 从本地合成编号登记后开启透传，逐路核对 PCM 和压缩视频的编号、格式、类型、字节与回调次数。可配合 `--mixed16` 或 `--full`，与并发、循环、交互和尾帧实验分开。回放页不登录，只检查本机事件表。出现 `webCodecsFrames` 时必须有压缩回调。若只走 WASM，`compressed: 0` 仅表示本次没有取得压缩输出。计数起点晚于握手，短测页面还会按周期采样，不能用总包数减去回调数计算丢包。见[透传说明](../docs/video-monitor.md#87-画面正常为什么上级收到的编码会不对)。

`--probe-voice` 仅支持单路会议，不能与循环、交互或排空尾帧合用。先按所选模式检查视频，停止并确认线程退出后，将已替换同步源的混音按录制的到达间隔交给真实收包线程和页端语音解码器。三次都播完整条混音，组呼中途换一次远端讲话人，点呼在握手期先停麦。每次读回零增益后才送包。只核对本机合成控制下的下行，不能由此推断实际呼叫信令或扬声器听感。预期每次 `sent` 和 `delivered` 均等于该段混音包数，`invalid` 和 `requests` 均为 0。

`--probe-call=video` 和 `--probe-call=conference` 分别模拟 3003 视频点呼和 3006 会议。测试仅对单路带混音的会议录制补充业务类型，在浏览器内固定拒绝设备申请。每次应有一次本地模拟请求、一次脱敏失败，采集启动次数和 `invalid` 均为 0。可另加 `--full` 核对整段。与 `--probe-voice`、循环、交互和尾帧实验分开运行。普通回放不会进入采集分支。

在 `ICP-React` 下还可用 Windows 命令复测。素材仅在本机显式选择。`--mixed16` 额外比对[这批匿名统计](mock/recordings/mixed16.json)，换批时去掉。`--from` 从 1 计，`--count` 限制本次路数，`--batch` 指每批并发，不指定时逐路测试。命令行在选择文件前和开播前检查本机预算。完整 16 路启动需可提交余量至少 10,240 MiB，可用物理内存至少 5,376 MiB。未达到时停止该档，不自动降档。`test:recording` 因预算不足退出时返回 2，其它校验或播放失败返回 1。浏览器手动选择文件时无法读取 Windows 提交余量，测试 16 路前请用 `npm run test:wall16 -- --integrated --preflight` 预检。

`--probe-tail` 只用于测试。请单独选一路，启用 `--auto --full`，不同时测试暂停和循环。它要求所有包到达同一代 WebCodecs 解码端，解码队列与回执都已清空。`calls` 是压缩帧提交尝试数，`before` 和 `after` 是排空前后的解码输出数，`extra` 是额外输出，`sent` 和 `dropped` 只统计这些额外帧的投递与丢弃。不满足条件或回退到 WASM 时不会给出对照结果。

```powershell
$recording = '../docs/doc/doc/mock-recording/record-20261224-1624'
npm run verify:recording -- $recording
# 无需录制，仅用合成小文件检查导入、16 格布局、清空和独立站点隔离
npm run test:recording-ui -- --trace=off --workers=1
# 全量软解对照。在同一模拟时钟下逐包核对原生统计和新旧解码输出，不保存图像
npm run test:recording-codec -- $recording
# 默认逐路首画。--auto 允许探测 WebCodecs，--controls 与 --repeat 用于操作和循环验证
npm run test:recording -- $recording --mixed16
# 分别观察 H.264、H.265 的实际解码路径，默认一次只打开一路。
npm run test:recording -- $recording --mixed16 --auto --probe-media
# 可选，单独检查 WebCodecs 在文件末尾是否仍有尚未输出的图像。仅此命令会主动排空，不能用来比较帧率
npm run test:recording -- $recording --mixed16 --from=5 --count=1 --auto --full --tile --probe-tail
# 两路同窗全段对照。实际环境余量足够时再去掉 --from 和 --count 并改为 --batch=16
# 三路同屏使用 --from=1 --count=3 --batch=3，脚本会给第二排留出足够的可见高度。预检不足时不要强开。
npm run test:recording -- $recording --mixed16 --from=2 --count=2 --batch=2 --full --tile --full-texture
npm run test:recording -- $recording --mixed16 --from=2 --count=2 --batch=2 --full --tile
# --tile 默认宽度 384。另测非整数缩放时可先设 $env:ICP_PREVIEW_WIDTH = '288'，两组都按相同宽度重跑
# 该变量也会影响下面的合成对照。复测默认值前，可用 Remove-Item Env:ICP_PREVIEW_WIDTH -ErrorAction SilentlyContinue
# 无需录像。比较 16 个 WebGL 画布的吞吐上限和合成节拍下的绘制，均不含真实解码
npm run test:preview-luma
npm run test:preview-luma -- --paced
```

浏览器测试默认使用 Chrome，`$env:ICP_BROWSER = 'firefox'` 可切到工程已有的 Firefox。`ICP_SDK_WALL_HEIGHT` 可指定合成源高度 360、540、720、1080，`ICP_PREVIEW_WIDTH` 可选 160～480 整数像素，默认 320。输入格式、结果和未测范围见[监控回放验证](../docs/validation.md#本机录制回放与多路小窗)。

`npm run test:integrated` 检查空白宿主与播放器。`npm run test:integrated-bridge` 通过工作台模拟通话与挂断。`npm run test:integrated-ui` 复核上级接入和各模式。`npm run test:integrated-decode16` 默认包含 16 份独立 H.264 浏览器解码与显示。[仅解码输出诊断](../docs/stage-one.md#区分解码输出和绘制)的报告与常规验收隔离。`npm run test:memory -- --integrated` 用 Chrome 分段观察播放器预热与关页。现场可先用 `npm run test:wall16 -- --integrated --preflight` 核验清单和系统余量，预检不会启动浏览器。逐路 RTP、WASM、解码和显示使用 `npm run test:integrated-ladder` 或 `npm run test:wall16 -- --integrated`，保留内存保护。测试命令、限制和实测结果见[验证记录](../docs/media-review.md)。

跑完[稳定观察步骤](../docs/stage-one.md#怎样复测同一版本)后执行 `npm run report:integrated -- --run 27`。这条命令只读本地记录，按当前 37 项清单核对两款浏览器的 16 路独立解码、逐路收包和 8 轮通话。`--run` 仅指定逐路分档批次，按实际批次替换。未完成或清单不一致时返回 2。独立解码和通话另列采样时间，不能据此认定 16 路完整链路已经达标。

要比较重构前后的 16 路表现，按[旧版与新版本机对照](../docs/stage-one.md#旧版与新版本机对照)依次执行 `test:original-decode16` 和 `test:integrated-decode16`，再给汇总命令追加 `--compare-original`。两版分别核对浏览器、像素格式和完整清单。再跑完[24 轮开停](../docs/stage-one.md#点呼延迟和反复开停怎么复测)后，用 `npm run report:integrated -- --run 27 --compare-original --extended` 同时检查 20 组记录。`--extended` 追加每端 72 次开停和 60 秒静置的检查，保留原来的短测。

## 原件与历史候选对照

下列 `build:sdk`、`build:media` 和 `build:bridge` 继续用于复现重构前的实验。第一阶段维护使用上面的 `build:integrated`。

### 单独验证免插件 SDK

多窗口 `026.100.090` 可在没有 React 页面、模拟服务和真实账号的宿主中单独加载。音频追赶、软件帧复制限制、缩放复用、停止和重开保护均在 SDK、播放器或 Worker 内。Demo 负责演示调用、编辑参数、查看结果和释放资源。旧应用继续使用原有入口。

调试反复点呼和入会时，可先跑[建链和挂载失败的离线回归](../docs/build-contract.md#视频建链与登记后失败)。它覆盖专用线程构造、端口握手、编解码初始化和画面挂载。故障由测试主动注入，SDK 本地回收当前连接，保留上级预置的控件和原异常。浏览器不请求摄像头、麦克风或真实服务器。可从[视频笔记第 55 节](../docs/video-monitor.md#55-播放器已经登记为什么启动失败还会留下两只线程)跟读。

要检查成功挂载后立即挂断，关注同一组命令中的「成功挂载后立即挂断」和「解码启动中先关闭网络」。[视频笔记第 56 节](../docs/video-monitor.md#56-已经收到了两个停止确认为什么还要看线程列表)解释了为什么要同时核对停止确认和浏览器线程列表。该改动在候选的页端和 RTP 专用线程内，需使用同一份构建清单。

以下命令在本目录使用 Node.js 26、npm 11 和已安装的工程依赖。原件组不需要复编。候选需要[已核验的单线程 RTP 复编缓存](../docs/build-contract.md#rtp-组帧候选)，两组均可独立于 `npm run build` 运行。

```powershell
npm run build:sdk -- --original
npm run verify:sdk -- --original
npm run test:sdk -- --original
npm run build:sdk
npm run verify:sdk
npm run test:sdk
```

输出在 `dist/sdk/original-摘要/` 和 `dist/sdk/candidate-摘要/`。`runtime/` 保留脚本与提示音的相对路径，旁边的 `sdk.json` 记录输入和输出摘要。这是本地接入对照，未替换正式交付包。测试用空白宿主和合成帧，16 路显示与完整 16 路解码的区别见[验证记录](../docs/validation.md#独立-sdk-与免插件媒体回归)。需要在工作台观察同一组文件时按[组合命令](../docs/build-contract.md#独立-sdk-与工作台组合)启动。

Firefox 在部分 16 路显示短测里使用逐路画布更快。需要单独对照时，给 `build:sdk`、`verify:sdk`、`test:sdk` 分别追加 `-- --no-surface`，保留语音与资源释放改动。该组合仍占用每路各自的中间画布。三种构建均无需改动上级业务参数。

独立构建核对多窗口 .090 的 262 个常规方法和 52 个免插件内部方法签名。[空白宿主示例](tests/e2e/sdk-runtime.spec.ts)包含原脚本顺序、12 项业务的合成参数、逆序回执和重复失败。可分别运行 `npm run test:sdk -- --grep '第三方空白宿主|逆序回执|语音提示|十六路'` 和 `npm run test:sdk -- --original --grep '第三方空白宿主|逆序回执|语音提示'`。语音测试只用包内提示音，静音排程报告写入 `dist/reports/sdk-speech-*.json`。十六路待绘测试使用模拟线程。单独的 `--grep '16 个播放器'` 从已解码输入测量同步绘制和等待。完整链仍需 `npm run test:wall16 -- --sdk`，详见[本轮验证](../docs/validation.md#待绘撤销与断档恢复)。

测试摄像头挂断、异步迟到和静默保活可运行 `npm run test:sdk -- camera-input.spec.ts`，无需真实摄像头。只有显式的[页端复编实验](../docs/build-contract.md#页端原生编解码实验)才替换内联 WASM。默认独立候选保留原件内联模块。`--camera`、`--page-codec` 和 `--page-codec-64` 互斥。用 `npm run test:sdk-bridge -- --page-codec-64` 在本机模拟器验证独立 SDK 的实际通话链路，另用 `npm run test:memory -- --page-codec-64` 看 Chrome 页端预热，详见[准备与复测](../docs/build-contract.md#页端预热增长与真实打包链的本地回放)。解码后 16 路显示的分辨率与内存要求见[单独显示保护](../docs/build-contract.md#十六路独立显示的资源保护)，触发保护的组属于未完成。

对照软件解码后的画面，运行 `npm run test:sdk -- --grep '软件帧首窗绘制异常|112 原 WebGL 上传'`。默认候选仅在原 WebGL 同步读取完整 I420 输入时省去一份播放器副本。打包链和同一连接交错计时按[复测说明](../docs/build-contract.md#软件帧上传与同批绘制异常)执行。详细边界见[一帧的三个平面](../docs/video-monitor.md#53-软解画面交给显卡之前还要再复制一次吗)。

在 Demo 与独立候选都构建完成后，运行 `npm run test:sdk-bridge -- --grep '上行首包内挂断'`。对照原件用 `npm run test:audio -- --grep '上行首包内挂断'`。看[首包内停止和保活重开](../docs/build-contract.md#上行首包内停止和保活重开)，可核对同一采集器重开后的旧采样、定时器、保活缓存和真实内联编码器输出。

复现挂断和同号重开可运行 `npm run test:sdk -- --grep '纯语音重开|同屏重开|原生页端解码器'`。对照加 `--original`，原件不做递归停止。纯语音通过本地 G.711 A 律小包实测解码，报告在 `dist/reports/decoder-*.json`。排程诊断另用 `npm run test:audio -- --grep '排程分项'`。指标说明与本轮内存边界见[页端回收验证](../docs/validation.md#页端解码器释放与长周期语音)。

要复现上级在透传通知里同步挂断，以及一个窗口退出后下一窗口仍需播放的情况，运行 `npm run test:sdk -- --grep '透传中挂断'`。再按[完整组合](../docs/build-contract.md#独立-sdk-与工作台组合)运行 `npm run test:bridge -- @options --grep '点呼第一包'`。后者以合成 G.711 A 律包经过 RTP 和解码线程，核对点呼与同号会议的[交付顺序](../docs/video-monitor.md#44-上级在音频通知里挂断下一行还能继续播放吗)。

视频点呼可按[分段计时命令](../docs/build-contract.md#视频点呼下行计时)对照正常送包、主线程卡住和延后送包。先核对弱音标记是否齐全，再看 `toPageMs`、`toSubmitMs`、`aheadMs` 和末包时差。`peakAheadMs` 只覆盖已排入播放设备的部分。

至少完成一对相同条件的原件和完整组合后，执行 `npm run report:call-timing`，在本机浏览器打开 `dist/reports/call-timing.html`。切换主线程阻塞和延后送包，点曲线或拖动滑块看同一包在两版中的等待。报告独立于部署站点，不需要新的 SDK 参数。

## 第一次运行

使用 Node.js 26 和 npm 11。本机验证版本为 Node.js 26.8.1 和 npm 11.19.0。进入本目录执行以下命令。依赖已经装好时可直接运行 `npm run dev`。

```powershell
# 全新检出时按根锁文件安装。npm ci 会重建当前工程的 node_modules。
npm ci
npm run dev
```

打开[开发首页](http://127.0.0.1:5173/)，推荐使用支持 SharedWorker 的 Chrome。不要双击 HTML。部署时需提供完整目录、同源 HTTPS、正确的 JavaScript MIME 和 `application/wasm`。

**按旧版操作**　进入[多窗口 SDK](http://127.0.0.1:5173/sdk/multi/index.html) → 保留「统一登录」预填模拟号 → **离线登录** → **查询摄像头** → 点设备目录中的 **园区大道** → **开始监控**。不需要密码。只想看画面可直接点[运行监控演示](http://127.0.0.1:5173/sdk/multi/index.html?demo=1)。详见[旧版操作对照与常见问题](../docs/demo-quick-start.md)。

手动模式下，蓝色编号提示下一步。执行栏先显示设备和目标窗口，再分别显示受理、接通与首绘状态。**定位画面** 会定位当前格，**回到窗口 N** 可找回点呼或会议。上述定位操作不会发起请求。查不到设备时先核对目录筛选词。

**查接通通知**　在「事件日志」里点 `OnCallConnect`，核对下方正文。点「复制详情」可复制选中这条已脱敏的内容。浏览器拒绝写入且按钮仍有焦点时，按 Ctrl+C 复制已选中的正文。页面宽度不超过 1100 像素时，顶部「记录」直达日志，「画面」回到播放墙。

**生成离线操作录像**　在本机 Chrome 和 Playwright 录屏器可用时，依次执行 `npm run build`、`npm run verify:demo`、`npm run guide:demo`。脚本另外打开本机临时站点，录制登录、查询、监控、日志、16 格合成演示、电话、会议和登出。控制台会给出 WebM 路径，旁边还有 9 张标注截图。录像只标出复制按钮，不写入剪贴板。详见[录制条件和查看方法](../docs/demo-quick-start.md#录制一份操作演示)。

1. 左侧「接口目录」按旧版 10 组业务收放。中间显示当前接口签名、输入、重置和执行按钮。「输出」按样例编号显示最后发起那次调用的脱敏回执，点「查看记录」核对本地关联记录。再点「显示全部记录」查看后续通知。收到回执、接通、首绘是三个阶段，首绘计时只在浏览器真正画出本地测试图后出现。
2. 选择另一台摄像头，点击「开始监控」。默认优先选择空闲窗口。目录中「窗口 1」等标记对应本页普通监控的接通位置。窄屏可用吸顶栏直达目录、参数、画面或记录。
3. 多窗口 SDK 的 `explore_more` 支持单路、按组查看四路或 4×4 同屏。离线登录后选「监控」，直接点「补满 16 路演示」切换布局并用模拟号填空位。单独点「4×4」只切换布局。双击图像放大单路，再次双击返回。隐藏路的本地解码器释放，恢复时等新关键帧。「放大监控墙」只改变布局，点击「退出放大」或按 Esc 返回原位置。轮巡期间保留单独的停止入口，原版联调继续由 SDK 管理播放。切换失败回执、接通无首帧或接通后断流，观察首绘与释放的区别。清空日志不会结束播放。
4. 在离线 `explore_more` 下先停止轮巡并「全部释放」，再选「视频电话 → 发起点呼」或「视频会议 → 加入会议」。样例分别在 6 秒和 2 秒后接通。可在振铃前点「挂断点呼」「离开会议」，也可等出图后再结束并重开。演练只支持一路，使用本地校准图，不打开真实设备。手工 JSON 仅回放接口样例。
5. 用 `Ctrl+K` 聚焦离线目录搜索。离线登录后选「语音」「群组」「短信」，可回放语音点呼、加入组呼和发送短信。号码和正文只填模拟值，短信回放先检查间隔，再检查登录和内容。页面隐藏日志中的正文与收件号码。快捷表单和手工 JSON 独立，切换业务不丢失输入。非认证 JSON 草稿按样例编号独立保存在当前离线页面，点击「按快捷参数重填」才会覆盖手填内容。切到原版联调不携带草稿。
6. 在「接口目录」搜索 `voice.release`、`group.leaveTalkingGroup`、`device.getVolume`、`gis.subscribeGIS` 或 `gis.unsubscribeGIS`。这些离线快捷参数按原样例分开回放。音量只回放受理结果，位置通知固定为脱敏样例，均不访问设备。
7. 同源打开第二个相同入口和相同模式的标签，观察登录继承和主标签移交。独立 UMP 与多窗口 SDK 分属不同文档，不能混用其全局实例。

| 入口 | 用途 |
| --- | --- |
| `index.html` | 选择入口，默认不构造原 SDK |
| `sdk/multi/index.html` | 多窗口，支持 `explore_more`、`window`、`wssflow` 三种离线模式 |
| `ump/standalone/index.html` | 离线时回放底层 SDK 样例。原版联调时使用独立 UMP，保留 `UMPSDK`、`ICPUISDK` 和 `metting` |
| `sdk/multi/mock-monitor.html` | 原版媒体模拟器，可分别验证直连 Worker、打包链、WebCodecs 与 WASM。建议先选单路、无音频 |
| 多窗口 SDK 入口加 `?runtime=original` | 自动按本机配置加载并连接 SDK，手工输入账号和密码后登录 |
| 独立 UMP 入口加 `?runtime=original` | 手动加载原文件、确认 MDC 地址并登录，不读取多窗口配置 |

在多窗口「原版联调」中，先检查「SDK 配置」。默认地址为 `sdkserver.cloudicp.huawei.com`，HTTPS 和 WSS 端口均为 8002，`debugMode` 为字符串 `"false"`。选择「修改配置」编辑 JSON。「恢复默认配置」只重填草稿，「保存并重新连接」才把校验后的输入写到当前站点的 `localStorage`（键名 `icp.sdkConfig`）并刷新。登录账号、密码、强制登录和模拟摄像头开关不随配置保存。其他标签已建立的会话仍由共享线程管理，切换环境前先结束原业务并关闭同源标签。

- `mode` 支持 `explore_more`、`window`、`wssflow`。证书域名 `serverDomain` 省略时使用服务地址。免插件可选数字 `decodeType`，0 表示优先 WebCodecs，1 表示 WASM 软解，缺省由原 SDK 决定。页面固定管理回调、媒体类型和 Demo 开关。可编辑字段见[配置校验](src/runtime/sdk/config.ts)。
- SDK 就绪后可先进入「配置 sdkserver 本地 DNS」，核对参数再点「调用原接口」。DNS 回执中的安装包地址以文本展示。收到 `4100` 时应先核对在线会话，勾选 Force 可能使其他会话下线。
- 只在多窗口免插件联调时提供「模拟摄像头」。开启后本页后续视频请求使用 640×360 彩条，音频仍可能申请真实麦克风。关闭开关会停止已生成的模拟轨道，下一次采集才会使用真实摄像头。
- 输出和日志显示多窗口 SDK 的实际业务回执与事件字段，可能包含账号和设备名称。请求中的账号、口令、令牌、短信正文、按键等仍隐藏，媒体仅显示摘要。复制前核对可见内容。点击「查看记录」后再次发起调用，日志恢复显示所有操作。

**真机登录前先核对日志去向。** 原免插件 Worker 的 `unifiedLogin` 会将含账号和口令的登录参数交给 `serverLogger`，后者尝试访问脚本内置的独立日志服务。工作台只对自己的可见记录脱敏，原脚本控制台及网络行为保持原样。正式联调前请核对原运行环境和日志授权，仅使用获准的测试账号。本工程的自动化测试不向真实服务器或 MSP 提交登录。

## 工程入口与阅读顺序

| 文件 | 负责什么 |
| --- | --- |
| [app/main.tsx](src/app/main.tsx) | 在 React 渲染外装配页面、适配器和会话，处理离开与后退重进 |
| [pages/workbench](src/pages/workbench/index.tsx) | 协调目录、参数表单、播放墙和调试记录，私有组件与 Less 就近维护 |
| [hooks/use-workbench.ts](src/hooks/use-workbench.ts) | 订阅页面快照，加载脱敏目录，失败可重试 |
| [services/monitor.ts](src/services/monitor.ts) | 组装监控参数，保留字符串、数值、缺省字段和独立嵌套对象 |
| [session](src/session/index.ts) | 按操作号、通话号和窗口关联回执、事件、首绘与提前释放 |
| [runtime/sdk](src/runtime/sdk/index.ts) 与 [runtime/ump](src/runtime/ump/adapter.ts) | 分别加载原脚本，按原契约注册和调用，不在 React 中重写服务器或插件通信 |
| [contracts/events.ts](src/contracts/events.ts) | 说明事件目录如何对照 Worker 注册名及 UMP 静态转发点 |
| [runtime/mock](src/runtime/mock/mock-worker.ts) | 在本地共享线程回放业务，保留通知顺序与标签生命周期 |
| [runtime/media](src/runtime/media/README.md) | 解释测试源的帧队列、首次绘制、降级与释放，区分原版媒体链 |
| [diagnostics/safe-log.ts](src/diagnostics/safe-log.ts) | 可见历史最多 200 条，标题和内容的 UTF-8 总量最多 192 KiB，媒体只留摘要 |
| [build/runtime.ts](build/runtime.ts) | 按入口装配运行文件和脱敏数据，原脚本、WASM 等按 SHA-256 验证 |

### 样例与兼容范围

- `mock/data/` 来自用户提供的 10 份业务数据，保留 209 条脱敏样例，其中 58 条资料标注有实测依据。摄像头只展示实际返回的 5 条明细，另显示样本声明的总量 157。样例数量不等于验收过的接口数。
- `conf.exitVideoConf` 有两条记录，保留两条供对照。`video.switchWindow` 样例虽省略参数标记，调用仍按原方法传对象。
- 多窗口 SDK 的 `explore_more` 登录后，选择“轮巡”或目录中的 `video.videoPoll`，设置 1 至 16 路、至少 5 秒间隔和分辨率。离线可点“填入模拟号码”。每秒启动一路，整组释放并确认清理后才重新启动。普通监控墙和轮巡分别停止。释放超时后可点“复查释放”。页面复用 `monitorVideo` 和 `release`，未新增 SDK 接口。详见[上游对照](../docs/upstream-sync.md)。
- `vendor/sdk/` 和 `vendor/ump/` 都显示 `026.100.090`，页端和部分媒体实现字节不同。`vendor/nested/` 单独保留内嵌 `026.100.070`，不混入当前站点。原 `explore_one` 单窗口缺配套文件，尚未开放。
- 原联调页只展示能观察到的阶段。接通时如果缺少原播放器首次绘制的可靠回调，首绘保留为「—」。离线画面为 640 × 360、目标 15 fps 的校准图，具备条件时使用 H.264 编解码，否则明确显示 Canvas。真实视频性能要在媒体模拟器或设备上另测。

## 构建与验证

```powershell
# 类型、静态检查、格式、单元与契约测试、离线运行时摘要
npm run check

# 构建到 dist/demo-react，核对整站后开启本地预览
npm run build
npm run verify:demo
npm run preview
```

预览地址为 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)。只需将 `dist/demo-react/` 内的文件整套部署到调试站点。不要将 `dist/reports/`、缓存、原资料或测试文件放入上级交付目录。

| 命令 | 验证范围 |
| --- | --- |
| `npm run test:dev`、`npm run test:e2e` | 本机 Chrome 无头测试，分别访问开发根路径和打包后的子路径 |
| `npm run test:firefox` | 用 Playwright 配套 Firefox 验证打包工作台。Firefox 媒体用例需另外指定浏览器，见[验证记录](../docs/validation.md) |
| `npm run report:api` | 按三套 SDK 的实际挂载名与原型声明核对样例，结果在 `dist/reports/api-coverage.json`，无法据此判定真机兼容 |
| `npm run test:all` | 检查、构建、整站校验、打包页面回归和四组原媒体冒烟 |
| `npm run test:calls` | 固定帧入队时挂断，再轮换监控、电话和会议，最后检查建链断开、同号复用和换页。默认 6 轮，设置 `ICP_CALL_ROUNDS=8` 可覆盖两次完整的接通码和开停时机组合 |
| `npm run test:wall16` | 32 GB 工作站的固定测试。先构建带采集和转移的 RTP 组，另选 `-- --wasm=64` 跑同工具链对照。浏览器串行，预检不足或采样不完整时返回 2，详见[操作与结果](../docs/build-contract.md#十六路组合压测) |
| `npm run test:bridge-ladder -- --capture --transfer --wasm=rtp` | [16 路完整组合压测](../docs/build-contract.md#十六路组合压测)。使用各自独立的 Worker、WASM 和实际播放器，同时核对可见彩条与停流。需要足够的系统提交余量 |
| `npm run test:ladder` | Windows 本机分档压测，默认 1、2、4、9 路，每档全部首绘后采 10 秒。查看报告中的 `status` 与 `reason` 判断是否保护性停止。解码分段计数、停流 30 秒观察、消费确认和各组保护条件见[实验说明](src/runtime/media/README.md) |
| `npm run test:flow` | 模拟页面消费变慢，比较基线、逐帧确认、限制等待队列 |
| `npm run test:compare` | 双路 WebCodecs 正常与禁绘、单路 WASM 复制与转移独占 I420 缓冲区，分别交错运行三轮 |
| `npm run test:cycles` | 默认 20 轮开停，`ICP_CONTROL` 可设为 `clear-log` 或 `revoke-url` 分别复测 |
| `npm run test:stability` | 默认连续播放 180 秒并观察 30 秒。`ICP_STABLE_ROUNDS` 控制同页开停次数，`ICP_STABLE_STOP` 选择 original、guard、confirmed。后两组可配 `ICP_STABLE_CLOCK=original` 或 `aligned` 核对 WebCodecs 逐路停顿，详见[验证记录](../docs/validation.md) |
| `npm run test:bridge-cycles -- @options`、`npm run test:bridge-stability -- @options` | 使用[组合构建参数](../docs/build-contract.md#候选的重复开停与稳态测试)测试 SDK 自身的停止确认、反复开停和自然回落。默认原件命令不变，报告按组合和浏览器分开 |
| `npm run preview -- --aligned` | [本机模拟器校时对照](http://127.0.0.1:4183/sdk/multi/mock-monitor.html)。只在内存中把合成源计时起点改为首次送帧，默认端口为对应预览端口加 10。去掉参数恢复原样，不改变真实设备流 |
| `npm run build:media` 与 `npm run verify:media` | 常规站点构建后，在 `dist/experiments/` 生成和独立复核免插件候选，不改主站点 |
| `npm run test:audio` 与 `npm run test:candidate` | 原播放器与单项实验对照、独立产物回归。`npm run preview:media` 在本机 4174 预览，详见[构建与回退](../docs/build-contract.md) |
| `npm run test:stop` | 同页比较发送 101 后立即终止与等待本路确认，另测监控、视频电话和会议在建链中挂断。仅计数用例为模拟页添加隔离响应头 |
| `npm run build:bridge` 与 `npm run verify:bridge` | 单独装配多窗口页端、播放器和两个专用线程，保持原脚本名和相对路径。常规预览仍加载原件 |
| `npm run test:bridge` 与 `npm run test:bridge-ui` | 从组合候选站点运行媒体和工作台回归。用 `npm run preview:bridge` 在本机 4175 查看，撤回时停止该预览、使用 4173 常规站点 |
| `npm run build:bridge -- --transfer` | 可选的独占缓冲区转移。之后对 `verify:bridge`、`test:bridge`、`test:bridge-ui`、`preview:bridge` 同样加 `-- --transfer`，预览为 4176。只在本机用合成源观察 112/114，去掉参数退回 4175 |
| `npm run test:retire` | 只测解码初始化前的退出。用 `ICP_IDLE_STOP=direct` 对照目前的早挂断策略，另两组用于复现 Firefox 残留，详见[验证记录](../docs/validation.md) |
| `npm run build:wasm`、`npm run verify:wasm` | Windows 本机可选离线复编。先按[工具和缓存说明](../docs/build-contract.md#单线程解码-worker-离线复编)准备归档。普通构建不依赖此步骤 |
| `npm run build:wasm -- --rtp` | 单独复编 64 MiB 的 C++ RTP 尾包释放候选。用 `npm run verify:wasm -- --rtp` 核对，浏览器及六文件组合加 `--wasm=rtp`。对照实验还需要原复编 64 的缓存 |
| `npm run test:wasm -- --wasm=64` | 本机浏览器验证单线程 Worker 的音视频回环、增长、同号重开和 WebCodecs 降级。另选 `512`、`original` 对照 |
| `npm run build:bridge -- --capture --transfer --wasm=64` | [六文件本机组合](../docs/build-contract.md#六文件组合与回退)。后续校验、测试、预览带相同参数。浏览器回归另设 `ICP_BROWSER=firefox` 复跑。默认站点继续加载原件 |
| `npm run test:memory` | Chromium 空白页分开记录播放器导入、WASM 预热、换页和关页。先 `npm run build:media` 再加 `-- --player` 比较播放器候选。设置 `ICP_MEMORY_PRELOAD=hold` 可暂缓原模块的自动预热，默认 auto。自然等待每段默认 10 秒，`ICP_MEMORY_IDLE_SECONDS` 可设 1 至 180 秒。结果仅代表本机空载 |
| `npm run build:bridge -- --capture` | 指定采集保护，后续 `verify:bridge`、`test:bridge`、`test:bridge-ui`、`preview:bridge` 带相同参数。单独预览为 4177，同时加 `--transfer` 为 4178。见[设备与录音回归](../docs/build-contract.md#采集保护与设备切换) |
| `npm run verify:protocol` | 按三套 SDK 组合核对版本、15 份免插件消息表及关键收发分支，已包含在 `check`，详见[构建规范](../docs/build-contract.md) |
| `npm run verify:original` | 有本地还原索引时，严格比对同级旧树。同步至 `687af2e` 后已知 15 个上游差异，日常构建没有此依赖 |
| `npm run verify:upstream` | 无索引也能只读对照同级旧树的 100 项登记样本，识别 `687af2e` 的 5 项已审核差异。任何其它变化均失败。范围见[同步记录](../docs/upstream-sync.md) |
| `npm run prepare:runtime` | 缺失旧运行文件时，从同级完整旧树按锁补充，不覆盖不同版本 |
| `npm run import:mock -- --source="含 data 的目录"` | 重新转换本批样例并更新 mock 摘要。仅在换资料时显式执行，需复核脱敏结果 |

### 复测 16 路和语音恢复

先构建 Demo 与上表的 RTP 组。PowerShell 下按顺序执行，换浏览器将 `ICP_BROWSER` 改为 `firefox`。校准图用例是 16 个可见的本地解码窗口，完整 720p/1080p 媒体需要按[组合分档](../docs/build-contract.md#十六路组合压测)另测。系统保护停止会将未达目标标记为跳过。

```powershell
$env:ICP_BROWSER = 'chrome'
$env:ICP_PREVIEW_SECONDS = '30'
npm run test:bridge-ui -- --capture --transfer --wasm=rtp --grep '十六路同屏' --output=dist/reports/wall-ui/playwright
Remove-Item Env:ICP_PREVIEW_SECONDS

# PCMA 本地回环的三组对照。改为 main 模拟主线程繁忙，改为 120 测短抖动。
$env:ICP_LOOP_PAUSE = 'delivery'
$env:ICP_LOOP_SIGNAL = 'tone'
$env:ICP_LOOP_PAUSE_MS = '1200'
$env:ICP_LOOP_PULSES = '6'
npm run test:audio -- audio-loop.spec.ts --output=dist/reports/loop-original/playwright
npm run test:bridge -- --capture --transfer --wasm=rtp audio-loop.spec.ts --output=dist/reports/loop-bridge/playwright
$env:ICP_LOOP_RECOVERY = '1'
npm run test:audio -- audio-loop.spec.ts --output=dist/reports/loop-recovery/playwright
Remove-Item Env:ICP_LOOP_RECOVERY, Env:ICP_LOOP_PAUSE, Env:ICP_LOOP_SIGNAL, Env:ICP_LOOP_PAUSE_MS, Env:ICP_LOOP_PULSES, Env:ICP_BROWSER
```

校准图采样可设 3～300 秒。回环用 `tone` 使第二段音调穿过阻塞，`silence` 在两次起音间的安静期阻塞。报告 `audio-loop-*.json` 中同时看 `marks[2].scheduledMs`、`peakAheadMs` 与 `voiced.missingMs`，对应下一次起音时延、排程提前量峰值和有效音窗减少量。保音对照仅在带诊断的本地响应中启用，不写入六文件组合。详见[结果和局限](../docs/validation.md#持续音与阻塞恢复)。

音频启动对照包含在 `npm run test:audio` 中。在 `dist/reports/audio-startup-*.json` 对照 `early`、`ready`、`next` 三个边界前的输出数和顺序。提前送包和就绪时排空只在实验响应中使用，见[上游记录](../docs/upstream-sync.md)。

浏览器用例按顺序运行，共用 `dist/reports/playwright/`，性能 JSON 单独保存在 `dist/reports/`。新旧运行文件保持隔离。发现手工改动的既有站点时构建会退出，先把该站点与对应回执留存。回退时撤下新站即可，保留原应用及整套原运行时。正式旧包的 `stage:legacy`、`verify:legacy` 需要独立确认的清单，详见[构建与交付规范](../docs/build-contract.md)。

进一步阅读 [架构决策](../docs/architecture.md)、[视频监控学习笔记](../docs/video-monitor.md) 和 [实测与待验收项](../docs/validation.md)。
