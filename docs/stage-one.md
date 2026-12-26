# 第一阶段实施与稳定观察计划

2026-12-26 · 多窗口 SDK · [架构决策](architecture.md) · [验证记录](validation.md)

**阶段一处于本地观察期。** 最新源码组合见[当前候选及回退](handoff.md#当前落点)，已有试用 ZIP 仍为观察版 `integrated-4955704626d69d41bef3`。选定版本后只用该版 `runtime/` 内的 37 份文件，按对应 `sdk.json` 整套核对。开发与调试入口见[工程首页](../ICP-React/README.md#第一阶段多窗口-sdk)。默认调试站点和正式应用保持原版本，第二阶段尚未启动。

- **核对会议、点呼和组呼。** 先核对下行格式、混音和公开事件，再复测握手期间挂断、停麦、放权、远端换人及授权拒绝。见[跨业务检视](media-review.md#跨业务代码检视)和[录制回放及模拟边界](validation.md#跨业务开通与媒体透传)。

- **核对设备与监控。** 901 操作受理后，检查 `OnGetSoundDeviceResult` 的 `rsp` 区分失败与正常空列表。监控控制遇到无播放器的通话返回一次 `'-7'`，由上级决定是否释放。见[第四批说明](stage-one-review.md#第四批设备枚举与监控控制)和[第四批回归](validation.md#设备枚举与监控控制回归)。
- **核对失败通知。** 用原上级入口订阅 `MSPNotify.onMediaNotify`。收到字符串 `'-1'` 时读取原类型的通话编号和失败说明，不把它当作一包音视频。上级仍决定是否关闭或重开。全量静音部分失败时两次回执均体现失败。见[第三批验证](validation.md#语音和解码失败通知与全量静音)。

- **复测静音期间换麦。** 当前版本对内置和宿主包装转调两种路径均有[包内容对照](stage-one-review.md#静音期间换麦)。旧候选仍有静音风险。检查时核对实际加载的版本及[第二批回归](validation.md#静音换麦与采集失败恢复)，完全自管音频的接入方需另验。

- **优先验证异常恢复。** 第一次模块加载失败、开通前线程退出、连续解码错误、原生编码器失效、WebGL 暂时不可用与同号换源已分别设置复测入口。故障分类及保留的旧行为见[缺陷处理记录](stage-one-defects.md)，当前版本的读数见[本轮复测](media-review.md)。
- **试用先关注。** 分别记录 16 路独立浏览器解码与逐路监控。检查各路首帧、最长间隔和每次停止后仍在工作的对象。长中断后本地播放会缩短积压声音来控制延迟，实际点呼还要核对首句、尾音和缺字。
- **留待现场。** [媒体验证](media-review.md#多路与资源回收)分开记录共享显示、独立解码和逐路收包。16 路完整监控受本机内存保护限制。真实上级、MSP、32 GB 设备的 16 路监控、实际听感和八小时长稳尚待验收。稳定观察期内若发现问题，按下方索引在阶段一处理。

## 第一次本地试用

1. 按[构建步骤](build-contract.md#第一阶段组合构建)运行 `npm run preview:integrated`。启动后从[一路演示](http://127.0.0.1:4517/sdk/multi/index.html?demo=1)看「东门入口」，或从[手动调试](http://127.0.0.1:4517/sdk/multi/index.html)依次点「离线登录」「查询摄像头」「园区大道」「开始监控」。无需真实账号。原 `5173` 开发站点继续用于锁定版。
2. 确认记录里的请求、接通和首绘依次出现，停止一路，再在原位开一次。试用点呼和会议时，分别点「挂断点呼」和「离开会议」。详细按钮位置见[旧版操作对照](demo-quick-start.md#从旧版按钮找到新位置)，对照表内的开发端口换成 `4517` 即可。
3. 普通演示只用于业务操作。需要查看实际收包、解复用和播放器时，单独打开[监控模拟器](http://127.0.0.1:4517/sdk/multi/mock-monitor.html)，选择「打包产物链」。先停流，再关闭同源标签。想对接上级的开发者可直接查看[上级加载与回退](build-contract.md#上级加载与回退)。
4. 收到试用 ZIP 时，把包内的 `runtime/sdk/multi/js/` 和 `runtime/assets/audio/` 放在同一测试静态基址下，保留相对目录。不要把 `runtime` 目录名拼进上级原本的脚本 URL。对照 `sdk.json` 检查实际返回的文件，尤其是可能被缓存的工作线程与 WASM。

## 谁维护哪部分

- 旧工程继续维护公共接口、业务信令、共享线程和插件路径，保留原有打包方式和旧免插件代码。旧树只读。本阶段不修改 MSP，不移植插件业务。
- `ICP-React` 维护免插件实现并构建整套多窗口 JavaScript SDK。引入旧版的明确源码清单，按用途分成参与构建、仅供对照两类。旧工程升级后先看差异再导入，新的免插件实现不被导入工具覆盖。
- 上级仍按原顺序和路径加载，使用 `new ICPSDK(config)`、`cloudICP.dispatch.*` 和原始 `mode`。插件 `window`、`wssflow` 保留原路由。免插件重点覆盖 `explore_more`。`explore_one` 维持原入口、能力限制与拒绝行为，缺失单窗口配套包时不生成替代品。React 只负责调试和展示。

## 一套 SDK 怎样同时支持两种模式

```text
eSDK_JS 旧工程                          ICP-React 新工程
公共接口、插件、信令、共享线程   ──核准──→  vendor/legacy-source/指定提交
旧免插件源码                   ──比对──→  reference 仅用于差异审查和测试
                                      src/sdk/noplugin/ 免插件源码
                                      vendor/media/ 页端与线程编解码供件
                                                   │
                                      npm run build:integrated
                                                   │
                                      一份 sdk.json 和一套 runtime/
                                                   │
                            上级仍在 new ICPSDK(config) 中选择 mode
                                   ├─ window / wssflow → 旧插件业务
                                   └─ explore_more → 新免插件音视频
```

例如只修插件信令时，在旧工程按原流程维护与提交。用 `npm run diff:legacy-source` 看本次源码差异，通过审阅后按[同步流程](upstream-sync.md#第一阶段源码同步)导入。只修免插件卡顿时，直接改新工程的收包、解码或显示模块。两边最终都从新工程重新生成和验证**同一套多窗口 SDK**。即便旧工程按原方法打包，其中的旧免插件正文也不会自动混入这套运行目录。

`vendor` 存放有来源和版本的输入，业务开发不要直接改快照。名字容易引起误会的 `msp-plugin.js` 是免插件播放器的构建结果。它和上级机器上安装的 MSP 程序各自独立。纯插件页面原先不加载它的，保持原加载方式。混合应用也只使用一份 `ICPSDK_ALL.js` 和配套共享线程，不能先后加载两份同名 SDK。

## 实施顺序与验收

| 步骤 | 交付 | 核验重点 |
| --- | --- | --- |
| 1. 建立源码基线 | 版本、SHA-256、角色、顺序、只读对比和升级入口 | 旧树无改动，普通构建无需旧工程或本机临时缓存。遇到新增、缺失、漂移先报告 |
| 2. 拆出页面与共享线程 | 公共接口、回调转发、插件与独立免插件模块 | 保留全局名、脚本类型、初始化顺序、主从页、回调次数、入参与错误语义。每类媒体只注册一份处理器 |
| 3. 媒体链 | RTP 接收、解码、播放器、音频、WASM 成对管理 | 首句与队列时长、帧归还、旋转与适配、降档恢复、设备切换、未启动挂断、同号重开、异常清理 |
| 4. 组合交付 | 独立构建、清单、校验与本地调试 | 逐件核对 37 个运行文件的路径、内容和依赖关系。保持锁定原版与历史候选作对照，可整套退回 |
| 5. 回归与观察 | 单测、双浏览器、16 窗口、反复监控与点呼、入退会 | 分开记录合成画面、实际编解码、内存与停流指标、设备限制和未测项。禁止将共享画面显示算作独立解码 |

各步在独立目录验收。编译与模拟验证不改变生产环境、默认 Demo、旧上级或服务器配置。任何协议和真实业务差异先保留证据，再逐项核对。回退前停止媒体并关闭所有同源标签页，整套切换页端、共享线程、媒体线程、播放器、胶水和二进制，禁止跨版本混用。

## 维护时从哪里改

对外保留 `MspPlayer`、`VideoCapture` 的旧方法名和调用顺序，查具体逻辑时沿下表进入对应模块。`src/sdk/noplugin` 共 102 个源文件。页端 28 个、RTP 4 个、解码 14 个（其中 `webcodecs.js` 仍独立加载），播放器 37 个，资源管理和时序 19 个。经典脚本共享上下文，[装配顺序](../ICP-React/build/integrated/fragments.ts)须与原调用关系匹配。SDK 内部问题应能在不依赖 React 的空白页面或单测中验证，调试台只负责还原调用与展示结果。

| 要查的问题 | 先读什么 | 最小验证 |
| --- | --- | --- |
| 相同接口多次通知、主从页事件不一致 | [公共转发边界](../ICP-React/build/integrated/sources.ts) 和 [窗口路由](../ICP-React/src/sdk/noplugin/page/window-routing.js) | [空白宿主](../ICP-React/tests/e2e/sdk-runtime.spec.ts) 记录同步返回、`funcId`、原始参数和异步通知 |
| 进入中挂断、启动失败或同号重开 | [登记到挂载](../ICP-React/src/sdk/noplugin/page/connection-setup.js)、[释放入口](../ICP-React/src/sdk/noplugin/page/release.js) 和 [停止确认](../ICP-React/src/sdk/noplugin/lifecycle/worker-stop.ts) | [连接用例](../ICP-React/tests/unit/integrated-connection.test.ts) 核对旧回调只能回收原对象 |
| 断线后按原号无法关闭、并发启动超时 | [监控原号](../ICP-React/src/sdk/noplugin/page/connection-recovery.js)、[同页编译](../ICP-React/src/sdk/noplugin/lifecycle/page-module.ts)和[逐路实例](../ICP-React/src/sdk/noplugin/lifecycle/decoder-module.ts) | [原号与多路并发](build-contract.md#监控故障与并发启动复测)检查 301/305、最后一帧归还和独立降级 |
| 重复开通、换源失败或关闭从窗后主窗中断 | [复用与换源](../ICP-React/src/sdk/noplugin/page/install.js) 和 [共享监控](../ICP-React/src/sdk/noplugin/lifecycle/shared-monitor.ts) | [换源时序](../ICP-React/tests/unit/integrated-session.test.ts) 对照挂载后与登记任务退出后的线程和回执 |
| 解码脚本加载失败、运行错误后无画面 | [页端换线程](../ICP-React/src/sdk/noplugin/page/decoder-fallback.js)、[线程内恢复](../ICP-React/src/sdk/noplugin/decoder/recovery.js) 和 [摄像头参数](../ICP-React/src/sdk/noplugin/decoder/shutdown.js) | [故障注入](../ICP-React/tests/e2e/media-flow.spec.ts) 与 [摄像头回环](../ICP-React/tests/e2e/integrated-worker-recovery.spec.ts) 分别核对上下行 |
| 大关键帧卡顿、降级后黑屏 | [分帧](../ICP-React/src/sdk/noplugin/lifecycle/rtp-buffer.ts)、[解码积压](../ICP-React/src/sdk/noplugin/decoder/backlog.js) 和 [128 交接](../ICP-React/src/sdk/noplugin/page/decoder-fallback.js) | [收包用例](../ICP-React/tests/unit/integrated-transport.test.ts) 对照大帧、缺失帧尾、90 kHz 回绕与关键帧恢复 |
| 长 GOP 误跳、参数集比画面先到 | [解码时钟](../ICP-React/src/sdk/noplugin/decoder/backlog.js)及[预览参考状态](../ICP-React/src/sdk/noplugin/lifecycle/preview-access.ts) | [可控时钟](../ICP-React/tests/unit/integrated-video-clock.test.ts)及[真实分段码流](../ICP-React/tests/e2e/sdk-split-preview.ts) |
| 缩放、旋转、画质或关窗后内存 | [画布绘制](../ICP-React/src/sdk/noplugin/player/render/canvas.js) 和 [显示层资源](../ICP-React/src/sdk/noplugin/player/render/ownership.js) | [逐像素比较](../ICP-React/tests/e2e/integrated-color.spec.ts) 和 [构造失败后重开](../ICP-React/tests/e2e/integrated-player-release.spec.ts) |
| 摄像头切换、预览或上行异常 | [设备接管](../ICP-React/src/sdk/noplugin/player/capture/device-input.js)、[摄像头管道](../ICP-React/src/sdk/noplugin/player/capture/camera-input.js)、[画布回退](../ICP-React/src/sdk/noplugin/player/capture/canvas-input.js) 和 [编码输出](../ICP-React/src/sdk/noplugin/player/capture/video-output.js) | [失败回滚](../ICP-React/tests/e2e/integrated-capture-release.spec.ts) 在错误回调里检查轨道、监听与函数槽 |
| 原生编码器失效、画布拒绝 WebGL | [编码交接](../ICP-React/src/sdk/noplugin/player/capture/encoders.js)、[软件编码](../ICP-React/src/sdk/noplugin/player/capture/software-encoder.js) 和 [二维绘制](../ICP-React/src/sdk/noplugin/player/render/software-output.js) | [编码和绘制回退](../ICP-React/tests/e2e/integrated-codec-fallback.spec.ts) 检查视频帧尾、语音续送、旋转和像素 |
| 切换麦克风或扬声器后没有声音 | [输入交接](../ICP-React/src/sdk/noplugin/player/capture/switch-microphone.js)、[输出交接](../ICP-React/src/sdk/noplugin/player/decoder/speaker.js) 和 [旧回执](../ICP-React/src/sdk/noplugin/page/switch-device.js) | [设备拒绝与重选](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts) 检查波形、排程、预览和挂断时的候选设备 |
| 换麦串音、按键音、半包与录音留存 | [麦克风](../ICP-React/src/sdk/noplugin/player/capture/microphone.js)、[样本换算](../ICP-React/src/sdk/noplugin/player/capture/pcm-samples.js)、[编码入口](../ICP-React/src/sdk/audio/capture-pcm.ts) 和 [录音存储](../ICP-React/src/sdk/noplugin/lifecycle/recording.ts) | [采样对照](../ICP-React/tests/unit/integrated-pcm-samples.test.ts) 与 [真实回调批次](../ICP-React/tests/e2e/capture-race.spec.ts) |
| 语音越听越慢，挂断后仍播放 | [扬声器](../ICP-React/src/sdk/noplugin/player/decoder/PCMPlayer.js)、[通话调度](../ICP-React/src/sdk/noplugin/lifecycle/call-audio.ts) 与 [页端编解码释放](../ICP-React/src/sdk/noplugin/lifecycle/page-codec.ts) | [音频回环](../ICP-React/tests/e2e/audio-loop.spec.ts) 和 [重入与扩容](../ICP-React/tests/e2e/sdk-decoder.spec.ts) |
| 多路纯语音串路、故障换代掉字 | [页端会话](../ICP-React/src/sdk/wasm/page-sessions.h)及[专用端口交接](../ICP-React/src/sdk/noplugin/decoder/handoff.js) | [同号交错送包](../ICP-React/tests/e2e/sdk-voice-owners.ts)、[故障连续送音](../ICP-React/tests/e2e/decoder-continuity.ts)与[播放样本对账](../ICP-React/tests/e2e/sdk-speech-quality.ts) |

## 接入和稳定观察

1. **先确定版本。** 交付给上级的是 `dist/sdk/integrated-摘要/runtime/` 下的文件。先按[构建规范](build-contract.md#第一阶段组合构建)核对清单、静态基址、脚本顺序、MIME 和缓存。保留上一版完整可回退目录和它的摘要。需要转移文件时可用 `npm run pack:integrated` 生成[本地试用 ZIP](build-contract.md#本地试用压缩包)，拷贝后核对整包 SHA-256。
2. **分别核对入口。** 纯插件使用 `window`、`wssflow`，原先不用免插件播放器的宿主仍无需引入它。混合应用继续通过原 `mode` 选路。免插件多窗口使用 `explore_more`，搭配该版本的播放器、两个专用线程、共享线程和 WASM。由原页面和原 SDK 处理主从页，不在上级新增路由器。旧工程的免插件正文单独用于比较。
3. **先本机复查。** 多窗口调试和模拟器见[工程首页](../ICP-React/README.md#调试组合版)。现有业务测试应继续区分请求受理、接通事件、首帧、结束事件和最后一个消费者退出。报告缺失、内存保护、浏览器跳过或有残留时逐项定位，不能按进程正常结束判通过。
4. **观察期内保持同一套文件。** 对比同一设备、同一浏览器、布局和码流。记录窗口关闭前后与 3、10、20、30 秒的变化，避免只看一次内存峰值。更新上游公共或插件源码按[同步流程](upstream-sync.md#第一阶段源码同步)核准新版本，重新建立样本。
5. **需要回退时**先停止监控、挂断和退会，关闭同源全部标签，确认共享线程退出。将静态目录和缓存整套退回上一次已验证组合，重新打开主从页确认登录、事件、首帧、挂断与重开。不要在活动通话里热换脚本、单独替换播放器或用 UMP 资源填补单窗口缺件。

| 观察项 | 需要保留的证据 | 异常时先检查 |
| --- | --- | --- |
| 插件与旧上级 | 原加载顺序、模式、调用和事件顺序、缺省字段及值类型 | 当前页与共享线程版本，是否有同源旧标签，插件命令是否与已核准上游相符 |
| 免插件收看 | 路数、分辨率、码率、首帧、逐路帧率、最长间隔、跳过和关闭数量 | 送帧时钟、分片完整性、关键帧、解码档位、主线程绘制与消费确认分开查 |
| 点呼和会议声音 | 输入批长、首句、暂停恢复排程、弱声和尾音、透传一致性 | 区分采集、收包、队列、排程和实际出声，核对设备切换与时钟恢复 |
| 重复开停 | 主从页关闭顺序、正常与提前挂断次数、线程、轨道、音频上下文、URL、帧和定时器 | 停止回执、最后消费者、同号重开、设备授权迟到和失败回调里的重新进入 |
| 内存与稳定性 | 系统可提交余量、进程私有内存和工作集、堆容量、运行时长与负载 | 区分启动预热、浏览器缓存、可复用堆、录音留存和活跃资源是否逐轮增加 |

只保存脱敏数值和摘要，避免留存真实地址、凭据、号码、录音及视频。协议差异、重复通知、持续占用已挂断设备或浏览器崩溃应中止切换，保留现场记录再回退。

### 试用记录样例

同一台机器的原件和组合版各记一份。填可观察的数字，不具备的读数写「未测」。页面重开、浏览器重启或切换版本后另开一份，避免把重启前后的计数相减。

```text
日期与持续时长    版本摘要、浏览器版本、系统、CPU/GPU、物理内存
入口和场景        mode、标签页数、同时开流数、逐路收包或独立解码或仅显示
输入与窗口        编码、分辨率、目标帧率、码率、音频格式、窗口尺寸
视频              首帧毫秒、最慢一路帧率、最长间隔及起点、跳过和未关闭帧数
音频              起音到排程毫秒、到实际出声毫秒、中断时长、漏听位置、换麦情况
反复开停          总次数、提前挂断次数、第一轮异常位置、同号重开结果
释放后            活动线程、轨道、上下文、未关闭帧、定时器、未撤销对象地址
内存 MiB          启动前、运行峰值、挂断后 3/10/20/30/60 秒私有提交和工作集
结论              与原件差异、未测项、是否回退、复测结果
```

## 怎样复测同一版本

以下在 `ICP-React` 新开的 PowerShell 中运行。已有 `npm ci` 和配套 Chrome、Firefox 后先构建并核验 SDK 与调试站点。默认测量使用本机合成数据，不访问真实设备、MSP 或服务器。`npm run test:integrated` 在浏览器回归独立宿主和播放器，`npm run test:integrated-ui` 检查工作台。本组分档最高 4 路，测试各自独立，逐一串行运行以减少干扰。

```powershell
npm run check
npm run build:integrated
npm run verify:integrated
npm run build
npm run verify:demo
```

确认上方命令全部成功后继续。下例中的批次 `27` 可换成 1 至 99 的新编号。再次运行同名批次会更新本地数据，需要对照时先保存本次 `dist/reports`。浏览器测试的 `skipped` 需逐项排查。

```powershell
$env:ICP_LADDER_MAX = '4'
$env:ICP_LADDER_RUN = '27'
$env:ICP_CALL_ROUNDS = '8'
$env:ICP_CALL_COOL_SECONDS = '30'
foreach ($browser in 'chrome', 'firefox') {
  $env:ICP_BROWSER = $browser
  foreach ($height in 360, 540, 720) {
    $env:ICP_DECODE_HEIGHT = "$height"
    npm run test:integrated-decode16 -- --trace=off
    if ($LASTEXITCODE -ne 0) { throw "独立解码失败 $browser $height" }
  }
  npm run test:integrated-ladder -- --trace=off
  if ($LASTEXITCODE -ne 0) { throw "分档测试失败 $browser" }
  npm run test:integrated-bridge -- --trace=off
  if ($LASTEXITCODE -ne 0) { throw "媒体测试失败 $browser" }
}
npm run report:integrated -- --run 27
```

[观察摘要](../ICP-React/build/integrated/report.ts)重新核对当前 SDK 后再读取两款浏览器的 12 组本地报告。逐路分档取指定批次，原生解码取同高度最近一次成功或中止记录，通话取相同轮数和静置时长的一组。按表内时间、版本核对本次运行，独立显示、画质和长稳报告不混入该表。报告缺失、版本不符、保护中止或释放不全时返回 2。返回 0 仅表示这些记录齐全且释放检查通过，低于 25 帧/秒的实测值同样会列出。逐路表的 `inputFps` 是页面模拟器的实际投递速度，`slowestFps` 是最慢窗口绘制速度，`allVisibleMs` 是末档从开始到全部窗口首次画出的毫秒数。合成源与绘图共用页面线程，输入可能也受阻，不能用标称值代替实测。

`npm run test:wall16 -- --integrated --preflight` 只核对整套文件和系统余量，不启动浏览器。现场另行安排的 16 路三轮测试和八小时长稳使用各自的记录，不能用共享显示或仅 16 个原生解码器替代。上面设置的环境变量仅用于本次 PowerShell，切换专项前请使用新的会话。

### 旧版与新版本机对照

原件和组合版用相同的 16 路独立解码用例，分别保留报告。以下沿用上一步的逐路分档与通话记录。每轮先确认 37 份文件，再在同一台机器、同一浏览器里串行执行，保持电源、后台进程、显示缩放和硬件加速配置不变。单次差值不足以判断趋势，重复时交换先后顺序并保留每次原始报告。这里的原件指运行锁中的 `aa38235`，不是旧工程临时重打的包。

```powershell
npm run build:sdk -- --original
if ($LASTEXITCODE -ne 0) { throw '原件构建失败' }
npm run verify:sdk -- --original
if ($LASTEXITCODE -ne 0) { throw '原件校验失败' }
foreach ($browser in 'chrome', 'firefox') {
  $env:ICP_BROWSER = $browser
  foreach ($height in 360, 540, 720) {
    $env:ICP_DECODE_HEIGHT = "$height"
    npm run test:original-decode16 -- --trace=off
    if ($LASTEXITCODE -ne 0) { throw "原件解码未完成 $browser $height" }
    npm run test:integrated-decode16 -- --trace=off
    if ($LASTEXITCODE -ne 0) { throw "组合解码未完成 $browser $height" }
  }
}
npm run report:integrated -- --run 27 --compare-original
```

对照命令额外读取 6 份原件报告，核对两个版本的清单、浏览器引擎、版本、实际输出格式、亮块和资源回收。`deltaFps` 是组合版每路帧率减去原件每路帧率。最大间隔比平均值更适合查短时卡顿。`gapStartMs` 为最长相邻输出间隔的起点。`steadyMaxMs` 和 `steadyP95Ms` 只纳入前后两个输出都在首秒之后的区间，分别取 16 路的最大间隔和各路第 95 百分位中的最大值。低于目标帧率、受到内存保护或采样条件不同需要分别记录。两组输出的时间见表内 `originalAt` 和 `integratedAt`，并非同一轮同步采样。

`peakQueue` 是所有路的解码输入队列峰值，单位为帧。`outputP95Ms` 先计算每路从投帧到输出回调的第 95 百分位，再取最慢一路，单位为毫秒，包含同一线程上其它回调造成的等待。解码器取走输入之后，帧可能仍在处理，所以队列很浅时也要检查输出延迟。相邻两次出帧的间隔另看 `maxGapMs` 和 `steadyP95Ms`。

解码输入队列超过 25 帧时测试中止，`*-incomplete.json` 的 `queueOverflow` 记录从 1 开始的路号、从投放开始计的毫秒数、队列帧数、已送和已输出。25 帧对应本测试一秒的目标输入量，不能当作实际阻塞时间。早期中止文件可能没有这些数字，需查同轮控制台。分档测试在启动前触发内存保护时，汇总按同一档启动快照列出实际余量、门槛和差额，读数不全时需复核原报告。

主表还列出首秒后原点单像素读回次数 `reads`、累计同步耗时 `readTotalMs` 和最长单次耗时 `readMaxMs`。读回可能等待浏览器完成已有绘制，主线程在此期间无法处理下一次解码回调。这里仅计可见画布的读回，最终验证亮度和运动的两次取样不进入统计。浏览器时钟精度可能使短读回显示为 0 ms，旧报告无此统计则显示 `null`。排查时一起看首秒后最大间隔、最慢一路 P95 和输出格式。单看同步绘制 P95 容易漏掉每几十帧才发生一次的长等待。

### 区分解码输出和绘制

[独立解码对照](../ICP-React/tests/e2e/integrated-decode.spec.ts)的默认组逐帧画到 16 个窗口，最后检查亮度与移动块。单独将 `ICP_DECODE_OUTPUT_ONLY` 设成 `1` 才省略播放器绘制与末帧读图。使用相同的合成规则、画幅、解码器、节奏、资源保护、时标、逐帧归还和关闭检查。结果写入 `dist/reports/output-only-integrated-decode16-*.json`，不覆盖常规报告，也不计入 `report:integrated`。

```powershell
# 在独立 PowerShell 中执行，例子只测 16 路 720p 解码回调，不创建 16 份收包和解码线程
$env:ICP_DECODE_HEIGHT = '720'
$previous = $env:ICP_DECODE_OUTPUT_ONLY
try {
  $env:ICP_DECODE_OUTPUT_ONLY = '1'
  foreach ($browser in 'chrome', 'firefox') {
    $env:ICP_BROWSER = $browser
    npm run test:integrated-decode16 -- --trace=off
    if ($LASTEXITCODE -ne 0) { throw "解码输出诊断未完成 $browser" }
  }
} finally {
  $env:ICP_DECODE_OUTPUT_ONLY = $previous
}
```

诊断组的 `outputOnly` 为真，`drawCount` 为 0，`drawP95Ms` 为 `null`。即使误改文件名，汇总仍拒绝仅输出记录。正常组的 `drawCount` 要等于归还帧数，`drawTotalMs` 是 16 路同步绘制调用耗时之和。两组均可比较最慢一路输出 P95、最长间隔和每路 FPS。浏览器会把部分像素转换、读回和合成延迟到真正使用图像时才执行。省略绘制能帮助定位压力来源，不能把两组之差当成单个函数的纯耗时，也不能把仅输出的帧率写成能看到的帧率。

怀疑刚开监控时卡顿，可在正常组执行 `npm run report:integrated -- --run 27 --extended`，把 27 换成本机已测的逐路批次。扩展表在组合版原生解码摘要后列出[启动时序](video-monitor.md#78-首秒的卡顿怎样和持续绘制分开看)，时间单位为毫秒。历史记录未测的字段留空或为 `null`。

- `startupReads`、`startupReadMs` 来自 `startupReadbacks`，只计首批投递起第 1 秒内**开始**的原点单像素同步读取。即使跨过首秒，也计入完整的一次。
- `drawLane`、`drawStartMs`、`longestDrawMs` 和 `insideReadMs` 来自同一次 `startupDraw`，依次表示首秒内开始的最长绘制所在窗口、相对开始时刻、用时和其中的读回时间。读回已算在绘制时间里。若首秒内没有绘制，原始值为 `null`。
- `gapOverlapMs` 是这次绘制与整场最长同路回调间隔的重合时间。两个事件可能不在同一路。没有重合也不能排除其它绘制、解码或排程的影响。

### 逐路显示慢在什么位置

[逐路分档](../ICP-React/tests/e2e/stream-ladder.ts)能在启用 37 件组合 SDK 的同一页面测原尺寸转换、经中间画布缩小、直接绘制和单像素读取。只对正常显示的打包产物链启用此专项。使用新 PowerShell，每次只测一个浏览器，保持原先的逐档升压和内存保护。常规组不设置 `ICP_LADDER_CANVAS`，仍按上文批次单独记录。

```powershell
# 示例批次 30。可用新编号避免覆盖旧记录。按原顺序测 1、2、4、9 路
$env:ICP_LADDER_RUN = '30'
$env:ICP_LADDER_MAX = '9'
$env:ICP_LADDER_CANVAS = '1'
foreach ($browser in 'firefox','chrome') {
  $env:ICP_BROWSER = $browser
  npm run test:integrated-ladder -- --trace=off
  if ($LASTEXITCODE -ne 0) { throw '检查该组日志和保护状态' }
}
```

查看 `dist/reports/ladder-*-run30-canvas.json`，先确认各档 `status`、`reason`、`returned` 和 `summary`。存在保护性跳过时，即使进程正常退出也不能算已完成。带 `-canvas` 后缀的记录不覆盖常规报告。各档 `drawing` 按与稳定段相同的两次快照相减，记录次数与总毫秒数。

- [测试页计时](../ICP-React/tests/e2e/ladder-drawing.ts)沿用现有帧归属检查。先画到原尺寸表面记 `source`，再画到最终画布记 `scale`，两次属于一张显示帧。无需中间画布时只记 `direct`。后两者的次数相加应与稳定段可见帧相等，不能用整档归还数代替。
- `readback` 只对显示画布既有的原点单像素检查计时，不读取返回内容。四段时间已经包含在渲染调用里，不能再和模拟页 `costs.render` 相加。计时开销和浏览器精度会影响短调用。测完用不带该参数的对照验证。
- 同页重复观察另开会话，示例为批次 29，设置 `ICP_LADDER_MAX=9`、`ICP_LADDER_ROUNDS=3`、`ICP_LADDER_LAST_SECONDS=60`、`ICP_LADDER_COOL_SECONDS=30`。按 1、2、4 路升档后，9 路开停三次，每次稳定段约一分钟，停流后观察半分钟。另查每次末档的 `cooldown`，不能将重复组替代单轮摘要或 16 路验收。

### 点呼延迟和反复开停怎么复测

下面三项分别在新的 PowerShell 中运行，沿用已核验的组合版与调试站点构建结果。先关闭日常通话、其它压测和不需要的页面。测试程序自行管理本机端口，无需手动启动预览。

**带视频的点呼。** 按[专项步骤](build-contract.md#解码恢复后的点呼计时)临时设置 `$env:ICP_CALL_TIMING = 'decoder'`。运行原件和组合版的点呼用例后，执行 `npm run report:call-timing -- --decoder`。打开 `dist/reports/call-decoder.html`，先比较原件和组合版正常通话，再切换到组合版正常和恢复后。两条曲线代表两次独立通话，恢复组从重新出图后开始送音频。点击峰值附近的点，按方向键观察投递、到页面、等待提交和排程各段的时差。

[一两秒延迟的分段排查](media-review.md#点呼出现一两秒延迟时怎么查)列出每个数的起点、终点和不能推断的范围。

**先测合成音频。** 原件和组合版都选 PCMA、六次起音、持续音调，在第二次起音后暂停交付编码包，恢复时成批送达。每次只改中断时长。查看 `dist/reports/audio-loop-*.json` 的 `marks[].scheduledMs`、`voiced.missingMs`、`closed` 和 `contexts`。最后四次起音反映积压恢复，`missingMs` 描述播放副本中没有排入设备时钟的有效音调。两个数要一起看。

```powershell
$env:ICP_LOOP_PAUSE = 'delivery'
$env:ICP_LOOP_SIGNAL = 'tone'
foreach ($browser in 'chrome', 'firefox') {
  $env:ICP_BROWSER = $browser
  foreach ($ms in 120, 1200) {
    $env:ICP_LOOP_PAUSE_MS = "$ms"
    npm run test:audio -- --grep '纯音频回环' --trace=off
    if ($LASTEXITCODE -ne 0) { throw "原件回环失败 $browser $ms" }
    npm run test:integrated-bridge -- --grep '纯音频回环' --trace=off
    if ($LASTEXITCODE -ne 0) { throw "组合回环失败 $browser $ms" }
  }
}
```

复测页面主线程阻塞时，把上方 `$env:ICP_LOOP_PAUSE` 改为 `'main'`，保留 `'tone'`。此时合成源仍由音频线程推进，端口不会主动暂存包。复测持续底噪时，恢复 `'delivery'` 并把 `$env:ICP_LOOP_SIGNAL` 改为 `'noisy'`。该组把第二次起音延长到 9.75 秒，频率改为 200 Hz，叠加峰值约满幅 0.35% 的低电平噪声。三组报告按中断方式和信号命名，可分别对照排程和有效音调缺失量。

**再测交替通话。** 每轮依次启动监控、视频电话、会议，奇数轮出图后关闭，偶数轮在建链中释放。下例每款浏览器执行 24 轮共 72 次，再静置一分钟。报告为 `dist/reports/calls-*-rounds24-cool60.json`，不会覆盖默认的 8 轮摘要。检查各轮 `remaining`，再逐个对照 `cooldown` 内的停止确认、未启动线程、已关闭帧、音频上下文、对象地址及定时器。设备能力不足或没有某项进程读数时，单独记录缺项。

```powershell
$env:ICP_CALL_ROUNDS = '24'
$env:ICP_CALL_COOL_SECONDS = '60'
foreach ($browser in 'chrome', 'firefox') {
  $env:ICP_BROWSER = $browser
  npm run test:integrated-bridge -- --grep '监控、视频电话、会议交替开停' --trace=off
  if ($LASTEXITCODE -ne 0) { throw "反复通话失败 $browser" }
}
```

完成两款浏览器的 24 轮后，运行 `npm run report:integrated -- --run 27 --extended` 同时复核标准和延长两组结果。需要原件对照时可附加 `--compare-original`。摘要要求每次挂断后采集、播放、线程、定时器、帧与地址都已归还，并检查静置期间的 3、10、20、30 秒以及延长组的 60 秒记录。中间任何一次未归还都视为未完成。

声音回环使用本地合成时钟，不能替代两部设备间的通话延迟测量。反复开停只评估单次与累计资源归还，不代表八小时长稳。

### 运行期如何判断是否继续

| 情况 | 操作 |
| --- | --- |
| 返回值、字段、持续事件或顺序变化，挂断仍有活动轨道，页面崩溃 | 停止扩大试用，保存脱敏的调用时序、版本和资源计数，按整套目录回退。用本地回归用例复现后再评估 |
| 高路数或高分辨率掉帧、短时卡顿 | 对比同一机器两版的逐路最慢帧率、最大间隔、首帧和跳过量。补测独立解码、仅显示和逐路收包，确定先查哪一段。不能只看均值，也不自动降低上级请求的分辨率 |
| 通话音频滞后或缺字 | 对齐录音批次、编码首包、队列、排程与实际出声。保留正常、轻抖动和长阻塞三组。透传一致只能证明上级收到的内容，听感和首句仍需另外确认 |
| 挂断后内存没有立刻回落 | 在同样的轮数和静置点核对活动轨道、线程、音频、帧、画布、函数槽及进程私有内存。若活动资源持续增加，记录最早异常轮次，避免只用最终内存值判定泄漏 |
| 同项观察稳定 | 固定当前版本继续运行。现场验收与是否启动第二阶段由用户另行确认，观察脚本不会切换默认版本 |

## 稳定后再讨论第二阶段

上线前由实际环境另行验收上级应用、插件与 MSP、真实网络和设备。用相同码流、布局、时长与浏览器对照首帧、音频首句和端到端时延、卡顿、画面方向和清晰度、内存峰值与停流回落。重点记录 32 GB 机器 16 路独立监控、切页与重连、交替会议和点呼后资源是否持续增长。出现协议差异、重复回调、挂断后仍有活动媒体、页面崩溃或明显回退，先切回整套已验证版本并保留脱敏记录。

**第二阶段处于等待状态。** 第一阶段运行一段时间、稳定性得到确认且用户明确启动后，再决定是否在新工程独立维护插件 JavaScript。MSP 本地程序仍独立维护。
