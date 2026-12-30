# ICP 构建与交付规范

2026-12-23 · 配套[工程架构决策](architecture.md)和[验证记录](validation.md)

**默认构建只生成独立 React Demo。** 下文 npm 命令、资源输入和输出路径均以 [ICP-React/](../ICP-React/) 为根。旧源码路径相对同级的只读目录 [eSDK_JS/](../eSDK_JS/)。原 SDK、原 Demo 和业务接入文件按入口整套保留。源码恢复、样本复用、重新编译与正式交付分别记录结果。

## 第一阶段组合构建

2026-12-23。第一阶段独立入口以多窗口 `026.100.090` 为目标。开发者在 `ICP-React` 运行 Node 26、npm 11，首次检出执行 `npm ci`。维护边界见[第一阶段计划](stage-one.md)，下方旧命令继续保留作对照。

```powershell
npm run check
npm run build:integrated
npm run verify:integrated
# 需要调试页面时，独立补建并核验 Demo
npm run build
npm run verify:demo
npm run preview:integrated
```

[构建入口](../ICP-React/build/sdk-runtime.ts) 先核对 39 项版本快照，核验内联模块、协议和旧版 314 项签名，再生成 `dist/sdk/integrated-<清单摘要前20位>/`。`sdk.json` 写入 `stage: 1`、`sourceRevision`、原运行锁版本和每个文件的长度、输入与输出 SHA-256。`verify:integrated` 从源码重算并逐项比对完整目录，不能靠改写清单放过缺失、额外资源或字节漂移。没有目标时校验失败，不隐式构建。独立构建不读取 React 页面、相邻旧树或历史复编缓存。

**核对现场测试目录的本机副本。** 正常构建后执行 `npm run verify:integrated -- --js-dir <本机多窗口js目录>`，目录应直接含有 `huaweiSDK/`、`worker/` 和 `msp-plugin.js`。先按源码和磁盘比对 37 件，再按本次构建选择的 8 条相对路径逐件读取副本。缺件、非普通文件或内容差异都按相对路径汇总并以非零码退出。命令不会写入目标目录、登录环境机或访问部署地址。上级其他资源、服务端缓存与浏览器实际响应仍需独立核对。

**从 Git 导出时保留根目录的换行规则。** 在仓库根执行 `git archive --format=tar -o <新的归档路径> HEAD -- ICP-React`，解开后进入其中的 `ICP-React` 执行 `npm ci`。本机开启了 `core.autocrlf`，直接归档 `HEAD:ICP-React` 会让 [仓库根的换行规则](../.gitattributes)失效。本次对照中 `build/wasm-rebuild.py` 仅因 336 个换行符变成 CRLF，就会触发源码校验失败。另一个差异来自构建工具对 `uuid` 与 `toastify-js` 保留的相对路径注释，向上借用依赖会改变播放器摘要。遇到这两种情况，先复原检出方式与项目内安装位置，不能改写源码或供件摘要来跳过检查。

`sdk.json` 的 `changes` 中，`decoder-recovery-133` 表示页端能识别解码器恢复耗尽事件，`decoder-replacement-audio` 表示本套收包和解码线程也配对使用 133 交接在途语音。132 仍只由解码线程向页端报告渲染档位。110 仅在视频首片及通话音频附本地接收时刻。双方在故障时经私有数据端口交换 `pause → paused`，有余包时再走 `return → stored`，页面对同路接续的 3 号绑定才带 `resumeAudio: true`。这些字段不出专用线程链路，不写进 RTP 字节、共享信令、上级事件或 MSP。旧退出字符串和主动停止确认保留。[协议检查](../ICP-React/build/media-protocol.ts)与[故障注入](media-review.md#故障期间的通话)分别核对可达分支和实际包序。下方原件消息表只描述锁定输入。

### 监控故障与并发启动复测

先完成第一阶段组合与 Demo 构建。组合清单的 `monitor-recovery-original-cid` 表示不再暗中另拨，`decoder-module-per-page` 表示同页按需共享编译，`decoder-recovery-audio` 表示解码线程内部自愈时只暂存短语音。三项都不需要上级传入新的参数。不能把新页端、旧线程和本地缓存的另一套胶水混装后据此验收。

```powershell
# 空白宿主调用真实上级接口。合成套接字不连接 BDC，按浏览器和窗口数串行。
$oldBrowser = $env:ICP_BROWSER
$oldStartup = $env:ICP_MONITOR_STARTUP
try {
  foreach ($browser in 'chrome', 'firefox') {
    $env:ICP_BROWSER = $browser
    $env:ICP_MONITOR_STARTUP = $null
    npm run test:integrated -- --grep '监控按原 cid 关闭|监控加载隔离' --trace=off
    if ($LASTEXITCODE -ne 0) { throw "监控故障测试失败 $browser" }
    foreach ($count in '4', '9') {
      $env:ICP_MONITOR_STARTUP = $count
      npm run test:integrated -- --grep '监控并发启动专项|监控并发加载专项|监控并发取消专项' --trace=off
      if ($LASTEXITCODE -ne 0) { throw "并发启动失败 $browser $count" }
    }
  }
} finally {
  $env:ICP_BROWSER = $oldBrowser
  $env:ICP_MONITOR_STARTUP = $oldStartup
}
```

[宿主](../ICP-React/tests/e2e/sdk-monitor.ts)以初始字符串编号发 `video.release`，核对原 301 和 305 的数量、回调和专用线程退出。另模拟构造失败、握手失败、重建耗尽和收包线程在出图后退出。[加载隔离用例](../ICP-React/tests/e2e/sdk-monitor-loading.ts)覆盖 503、中途挂断、一路先退、单路实例化失败、共享下载超时以及单路超时自愈后才收到旧失败。最后两组使用浏览器真实计时，不缩短 5.5 秒和 8 秒的原预算。正常冷启动的 `dist/reports/monitor-startup-浏览器-路数.json` 包含清单指纹、请求数、最晚打开与解码首输出、每路灰度校验和内存下界。带 `-recovered`、`-exhausted` 的独立组先同时出图，再断开中间一路。前者让故障路完成恢复并从原号关闭，后者拒绝重建握手直至原号释放。两者核对剩余窗口帧数、每路原号的 305 次数与最终线程数。冷启动时间不含重建阶段。正常启动和出图后单路断线的 4、9 路测试都要求外置 `worker/wasm/sdk.wasm` 只有一次 GET，关闭后不再有本批专用线程。

并发加载组另写 `dist/reports/monitor-loading-浏览器-路数-故障.json`，每组从独立页面冷启动，保留相同的开跑预检和运行期内存保护。报告中的 `requests` 包含已经发出后撤销的 GET。以下预期只适用于本机禁用 HTTP 缓存的测试宿主。

| 故障名 | 注入条件 | 要核对的结果 |
| --- | --- | --- |
| `cancel-one` | 共享下载中上级先关闭第一路 | 先关的窗口没有解码输出，其它窗口共用这次下载，所有原号都各释放一次 |
| `reject-one` | 只拒绝一个解码线程对共享模块的首次实例化 | 该路走原加载器，共两次请求，各路正常出图 |
| `timeout-shared` | 公共下载保持未完成，等 SDK 自行撤销 | 一次公共请求加每路各一次回退，4 路共 5 次，9 路共 10 次 |
| `timeout-one` | 一路实例化超过 8 秒，恢复后才让旧任务失败 | 健康窗口在等待期内有新帧，旧任务失败后每路再出至少三张，整批只有一次请求 |

并发取消组从正常出图开始，断开中间一路，在恢复中由上级按第一次保存的字符串编号调用 `video.release`。报告写入 `dist/reports/monitor-cancel-浏览器-路数-时机.json`。其中 `retry` 让重建握手失败，确认本路线程都已退出，再在下一次重试前挂断。`picture` 确认配对的两份首包已被对端收到，但不返回画面，此时主动挂断。分别再等 2,350 ms、15,350 ms，跨过原重试间隔和首画上限，检查没有第二次重建或 305，逐格核对健康路的新帧。最后按原号关闭剩余窗口。

以上测试使用 160×96 关键帧，不能代替 16 路高清视频实测。16 路整链仍须另做 `npm run test:wall16 -- --integrated --preflight`，保留预检和运行期保护。详见[监控验证记录](validation.md#监控断线与多路启动)。

### 解码恢复后的点呼计时

该专项独立使用第一阶段组合版和锁定原件。先完成上面的 SDK 与 Demo 构建和校验，在 `ICP-React` 的新 PowerShell 中运行。只使用合成媒体。每个浏览器、每一轮分别生成原件正常、组合版正常、组合版恢复后三份样本。旧原件没有页端替换能力，不给它注入四次故障。

```powershell
# 专项开关仅在这组浏览器用例生效，退出后恢复先前设置。
$oldTiming = $env:ICP_CALL_TIMING
$oldBrowser = $env:ICP_BROWSER
try {
  $env:ICP_CALL_TIMING = 'decoder'
  foreach ($browser in 'chrome', 'firefox') {
    $env:ICP_BROWSER = $browser
    npm run test:calls -- --grep '视频点呼下行分段计时' --trace=off
    if ($LASTEXITCODE -ne 0) { throw "原件点呼计时失败 $browser" }
    npm run test:integrated-bridge -- --grep '视频点呼下行分段计时|连续故障三次自愈|解码故障期间持续送音' --trace=off
    if ($LASTEXITCODE -ne 0) { throw "恢复点呼计时失败 $browser" }
  }
} finally {
  $env:ICP_CALL_TIMING = $oldTiming
  $env:ICP_BROWSER = $oldBrowser
}
npm run report:call-timing -- --decoder
if ($LASTEXITCODE -ne 0) { throw '三组计时未能配对' }
npm run test:timing-report -- --trace=off
```

[浏览器用例](../ICP-React/tests/e2e/media-flow.spec.ts)以 WASM 解码 1080p25 H.264。恢复组在同一条点呼依次注入四次错误。前三次原地恢复，第四次只换解码端，收包线程保持不变。等重新出图再投六秒 PCMA 弱音，校验每包 160 个样本和编号、同期三平面上传以及停止后的资源归还。故障前的预热、故障期间与等待尾音的时间均不算作音频采样窗口。

[报告工具](../ICP-React/build/call-timing-report.ts)仅从 `dist/reports/call-timing-*-wasm-*.json` 中配对。组合版按当前构建的 37 个摘要复核，原件按运行锁复核。同浏览器、同轮次缺少任一组或资源未归还时停止。再次运行会覆盖同名记录，比较版本前先另存原始记录。需要多轮时两条测试命令加相同的 `--repeat-each` 次数。打开 `dist/reports/call-decoder.html`，可断网查看两组对照，按浏览器与轮次切换。线图按名义节拍起算，摘要按实际交付时刻起算。未计真实网络和设备输出，不能从这个图判断故障时是否漏音。

另两组持续送音在视频点呼、会议各送 24 秒 PCMA，发送开始后才在解码线程中依次注入四次错误。[连续性统计](../ICP-React/tests/e2e/decoder-continuity.ts)按包内标记比较发送、到播放器、进入音频节点排程三个阶段，另算排程间隔和视频上传间隔。结果在 `dist/reports/decoder-continuity-浏览器-业务.json` 中单独查看。空缺编号保留为闭区间，不能当作已播放的静音。故障时长取决于线程调度和解码初始化，排程时间不能替代实际听感。

### 上级使用的文件

保留 `runtime/` 下 37 份文件相对位置。其中 18 份脚本和依赖位于 `sdk/multi/js/`，19 段提示音位于 `assets/audio/`。与锁定多窗口运行件相比，以下 8 份变化，其余 29 份按锁逐字节保留。版本目录名只用于区分本地构建，不进入旧脚本引用。

| 路径相对 `sdk/multi/js/` | 形成方式 |
| --- | --- |
| `huaweiSDK/ICPSDK_ALL.js` | 公共接口、公共转发、新免插件页端、Common，按原顺序装配经典脚本 |
| `huaweiSDK/worker.js` | 同版 19 份共享线程源码，包括登录上下文同步。组合构建在内存中仅适配 `explore_more` 组呼 1012 的停麦编号来源，保留原消息号、回调顺序、插件及信令逻辑 |
| `msp-plugin.js` | 免插件播放器 ES 模块，仍导出 `MspPlayer`、`VideoCapture`、`loadWasm`。内联 `vendor/media/sessions-v1/page64` 的非计量页端胶水和二进制，按原方式预热并复用 |
| `worker/rtp.handle.worker.js` | 经典 Worker，建链、RTP 收发、分帧和端口交接 |
| `worker/video.play.worker.js` | 模块 Worker，解复用、解码降级、上行封装与资源归还 |
| `worker/webcodecs.js` | 解码 Worker 直接按相对路径引入的浏览器解码器 |
| `worker/wasm/sdk.js` 与 `worker/wasm/sdk.wasm` | `vendor/media/sessions-v2/worker64` 内已核验的单线程配对，初始线性内存 64 MiB，最大 2 GiB。页端内联组同为 64 MiB，但只在页面共享，两者不得互换 |

### 本地试用压缩包

先按[组合构建](#第一阶段组合构建)生成并核验当前运行目录，再按需要制作本地试用 ZIP。打包机沿用项目的 `python` 命令，实测 Python 3.12，使用标准库，无需额外 pip 包。构建裸 SDK、启动 Demo 和上级运行时均不依赖此步骤。

```powershell
# 用临时合成文件检查打包工具，不读取已有 SDK
npm run test:integrated-archive
# 从已构建的当前组合生成本机试用包
npm run pack:integrated
# 只核验同一版的现有压缩包。缺文件时返回非零，不补建
npm run pack:integrated -- --verify
```

[命令入口](../ICP-React/build/integrated/archive.ts)从源码重算清单，复核整个已构建目录，只把完整清单摘要传给[封装工具](../ICP-React/build/integrated/archive.py)。`dist/evaluation/icp-multi-026.100.090-stage1-摘要前20位.zip` 包含同一版 `sdk.json` 和 `runtime/` 的 37 个文件。压缩前核对原字节，写入临时文件后逐件解压检查名称、顺序、长度、CRC 与 SHA-256。已有同名包只核对，失败时保留原文件供排查。禁止手工追加 Demo、业务配置、日志、账号、原生插件安装程序或另一版 Worker。

跨机器拷贝时，使用 `Get-FileHash -Algorithm SHA256 -LiteralPath '压缩包的实际路径'` 与打包机打印的 **ZIP SHA-256** 对照。版本目录的短摘要来自 **sdk.json**，与压缩包的摘要不同。三个命令均不部署、不上传，也不调用旧工程的批处理。保留可直接回退的完整上一套文件，再把 `runtime/` 内的文件映射到原有静态基址。压缩包本身不包含调试页面。

### 两套编解码供件

[会话编解码核验](../ICP-React/build/session-codec.ts) 锁定 9 项构建输入及页端和线程各四对产物的摘要。日常 `build:integrated` 从 `vendor/media/sessions-v1/page64` 与 `vendor/media/sessions-v2/worker64` 选两对非计量的 `sdk.js` 和 `sdk.wasm`。`page64` 服务本页的上行编码和独立播放，`worker64` 供每个解码线程独立实例化。初始均为 1,024 页，每页 64 KiB，上限 32,768 页。两者的导出不同，不能互换。旧 `vendor/media/page64` 和 `vendor/media/rtp` 只供历史对照。静态路径与文件数不变。

- 第一阶段用[虚拟模块](../ICP-React/build/integrated/compile.ts)向 Vite 提供校验过的胶水和唯一一份 Base64 字节。[加载器](../ICP-React/src/sdk/noplugin/lifecycle/instantiate-page.ts) 直接调用 `WebAssembly.instantiate`，不发起内联地址请求。模块解析失败沿用原加载失败与重试语义。宿主预置的实例继续原样使用。 缺少会话导出的旧预热实例继续使用原方法，同步回调仍按送包者分配，但不能保证它内部的 AMR 解码历史已按路拆分。
- [复编脚本](../ICP-React/build/wasm-sessions.py)复用既有锁定工具链和 FFmpeg 库，在 `.cache/` 临时目录装配[按需上下文](../ICP-React/src/sdk/wasm/lazy-codec.h)及[页端独立会话](../ICP-React/src/sdk/wasm/page-sessions.h)。仅修改本次解包的副本。新供件须成对更新并重新审查输入与产物摘要，计量件不入包。
- 专用 Worker 的[起播检查](../ICP-React/src/sdk/wasm/worker-start.h)由复编脚本在 `RTPVideoStatistics.update` 后插入，音频早于此处完成分流。线程 64 MiB 运行对的胶水仍为 98,215 字节，WASM 从 12,121,729 变为 12,122,095 字节，导入导出表不变。页端复编结果与 v1 相同。旧 `sessions-v1/worker64` 只保留作对照。禁止单换 WASM 或混用其它目录的胶水。
- [本机回放预览](../ICP-React/build/recording-preview.ts)在内存中为 `sdk/recording/` 建立独立文档、收包替身、计数和对照开关。`npm run preview:recording` 默认只在 `127.0.0.1:4518` 提供这些资源。[临时线程](../ICP-React/build/preview-resources.ts)先核对 37 件组合和源码，交付响应字节后退出。该站不提供工作台、UMP、录像或其它磁盘文件。`preview:integrated` 在完整站点通过核验后才增加双向导航。文件选择在浏览器进行，服务端不枚举素材。多窗口运行路径、站点回执和 37 件独立清单不包含这些诊断脚本。
- 旧工程的 `page-glue`、`page-wasm` 仍在 39 项来源清单中，作为兼容参照。两者的摘要如果变化，组合构建会中止，须先评审并补齐上游差异。锁定站点、原件和历史默认候选保留对应版本的模块。

#### 复现会话编解码供件

在 `ICP-React` 中，普通核验直接执行前两条。另需复编时，使用 Windows x64、Python 3.12 和[旧实验所需的本机工具链](#页端原生编解码实验)，从第三条开始执行。每轮输出一个新目录，复制该次输出的实际 `pairs` 路径，不从缓存按日期选件。

```powershell
npm run verify:wasm-sessions
npm run test:wasm-sessions

npm run build:wasm-sessions
$pairs = '.cache/session-pairs-本次编号/pairs'
npm run verify:wasm-sessions -- --staging $pairs
npm run test:wasm-sessions -- --staging $pairs
```

`--staging` 一次检查 8 对。页端和线程分别组合 64/512 MiB、计量/非计量，按同角色确认胶水一致且内存对照仅改变初值。回环比对 RTP、PCM、I420 和时标，检查大帧、重复开停、同号和嵌套。需要确认分配器读数时仅在本机测试会话设置 `$env:ICP_NATIVE_METRICS='1'` 和 `$env:ICP_SESSION_PAIRS=$pairs`，执行 `npm run test:integrated -- --grep '多路语音独立送包|页端解码|上行编码器复编' --trace=off`，随后关闭本次终端。实际对照值和推断范围见[原生内存与语音隔离](media-review.md#原生内存与语音隔离)。

### 上级加载与回退

上级已有页面保持原基址。核对[空白宿主](../ICP-React/tests/e2e/sdk-runtime.spec.ts)时，从 `sdk/multi/` 依次加载 `js/OpenSource/jquery.min.js`、`js/amrnb.min.js`、`js/yuv-render/msp-yuv-player.umd.js`、`js/yuv-render/demo.js`、中英文语言表和 `js/huaweiSDK/ICPSDK_ALL.js`。按原入口引入 `js/msp-plugin.js` 并提供已有全局和语言配置。保持 `new ICPSDK(config)`、`cloudICP.dispatch.*`、原 `mode`、具体回调和事件。静态服务对 JS 返回 JavaScript MIME，对 WASM 返回 `application/wasm`，缺文件返回 404。无需给上级安装 React 或更改包管理器。

`npm run preview:integrated` 默认监听 `127.0.0.1:4517`，先核验 Demo 和独立组合，启动后从相同清单响应整套 SDK。原 UMP 资源不变。`npm run dev`、`npm run preview` 与 `build:sdk` 默认选择均不变。上一版正式交付物仍由原流程管理。切换前停止媒体、关闭同源标签和共享线程，整套回退到已验证版本，再重开核对脚本和首帧。禁止覆盖单件、混用工作线程或直接运行旧发布脚本来验证本地输出。

## 视频建链与登记后失败

多窗口 .090 的独立候选和带 `--flow` 的组合增加 `video-worker-construction` 与 `registered-video-rollback`。构建器 [withVideoSetup](../ICP-React/build/video-setup.ts) 核对建链、等待结束、初始化 1 和 2、挂载与停止的装配位置。锚点缺失、重复或顺序不符会中止构建。插件、单窗口、UMP 和不带 `--flow` 的采集对照组不启用。

**启动期间挂断。** 新增 `starting-video-port-close`，同时装配页端和 RTP 线程。页端仍先向 RTP、再向解码端投递 101。仅当 RTP 尚未收到解码就绪消息 11 且具备数据通道和本次确认端口时，推迟最后的数据端口关闭。网络、队列和接收回调立即清理。旧页端不会在私有端口反向放行，禁止混用两批文件。详见[实测](validation.md#挂载后立即挂断)和[停止顺序](video-monitor.md#56-已经收到了两个停止确认为什么还要看线程列表)。

先按[独立 SDK 与工作台组合](#独立-sdk-与工作台组合)准备 RTP 复编缓存和依赖。进入 `ICP-React/`，用新 PowerShell 窗口串行运行以下命令。两个测试页面均只使用本机数据。

```powershell
npm run build
npm run verify:demo
npm run build:sdk
npm run verify:sdk
$options = @('--capture','--transfer','--wasm=rtp','--surface','--speech','--flow')
npm run build:bridge -- @options
npm run verify:bridge -- @options
npm test -- tests/unit/frame-flow.test.ts tests/unit/worker-stop.test.ts
$failures = '建链失败保留旧通知|登记后初始化或挂载失败|初始化出错后不等退出确认|成功挂载后立即挂断'
foreach ($browser in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $browser
  npm run test:sdk -- --grep '建链返回前|十六路监控|解码启动中先关闭网络'
  npm run test:sdk-bridge -- --grep $failures
  npm run test:bridge -- @options --grep $failures
}
Remove-Item Env:ICP_BROWSER
```

1. [空白宿主](../ICP-React/tests/e2e/sdk-build-failure.ts)用替身记录两只线程的构造、管道创建、两端握手和首次建连。成功送出的命令与抛错时尝试的最后一条命令均计入 `sent`。未返回连接前不能依赖外层挂断查表。
2. [打包链](../ICP-React/tests/e2e/failed-video.ts)在原打开事件中注入指定异常。先等 800 毫秒，在主动关闭前记录资源，再同号重开并送达旧错误和关闭事件。检查 `dist/reports/video-registered-浏览器-组合-页端摘要前12位.json` 中每行的 `remaining`、`failed`、`reopened` 和 `closed`。若浏览器一直列出线程，另查带 `-failure-时间戳` 的记录。测试不把计数器里的 terminate 当成实际退出。
3. 立即重开用例在首次异常的拒绝回调中启动下一代。检查两只新线程已经创建时，旧路已投递两次停止且还没有线程退出。收到两次旧确认再重放旧错误，确保新路仍可独立关闭。
4. 原生 `DataCloneError` 组使用浏览器自己的两只 Worker 和消息端口。在零、一、两个端点成功转移后，分别让下一条消息包含不能克隆的函数，核对原异常、两次 terminate 和浏览器线程列表。建连命令不能送达。
5. [十六格混合故障](../ICP-React/tests/e2e/sdk-opening-wall.ts)经原 3003 处理器访问真实 DOM 和消息端口，使用线程替身与空画布。四路解码初始化失败，四路挂载后失败。只重开这八路，回放迟到事件，核对其余八个画布对象与所有宿主按钮均未替换。结束后逐个核对线程和播放器的释放次数。此组不执行十六路解码。
6. [立即挂断](../ICP-React/tests/e2e/call-probe.ts)保留真实播放器的成功挂载。分别在挂载返回前、微任务和下一次定时任务调用同一关闭入口。打开 `dist/reports/video-mounted-浏览器-组合-页端摘要前12位.json`，逐行核对两次下发、两次确认、两次终止以及 800 毫秒后的 `remaining`。同一组合重跑会更新该文件。
7. [网络关闭顺序](../ICP-React/tests/e2e/sdk-runtime.spec.ts)使用实际候选的 RTP 线程和本地 WebSocket 替身。人为保留解码端的放行信号，在模拟网络主动关闭后再等 60 毫秒，确保还没有最终端口确认，随后放行并检查确认。这段时间只用于测试，SDK 不增加固定等待。

**回退**时停止本机组合预览，切回锁定站点或整套上一轮候选。不要将单个改件放进原交付目录。原始失败、输入范围和上一批组合见[建链验证记录](validation.md#视频建链与登记后失败)。

## 软件帧上传与同批绘制异常

独立候选和带 `--flow` 的工作台组合增加 `yuv-webgl-input` 和 `yuv-reader-recovery`。先按[独立 SDK 与工作台组合](#独立-sdk-与工作台组合)准备 Demo、RTP 组与默认独立候选。以下操作在本机使用合成输入，不请求真实设备。逐个运行浏览器，避免同时写入报告或争用图形资源。

```powershell
npm test -- tests/unit/yuv-draw.test.ts tests/unit/yuv-upload.test.ts tests/unit/yuv-timing.test.ts
foreach ($browser in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $browser
  npm run test:sdk -- --grep '软件帧首窗绘制异常|112 原 WebGL 上传'
  npm run test:sdk-bridge -- --grep 'WASM 独占 I420|首张软件帧待绘'
}
Remove-Item Env:ICP_BROWSER
```

[独立播放器对照](../ICP-React/tests/e2e/yuv-upload.spec.ts)在同一页面加载两份播放器，用独立 WebGL 画布逐张读回。检查 `dist/reports/yuv-upload-浏览器-播放器摘要前12位.json` 的 `different`、`invalid`、`loans`。打包链的 `wasm-浏览器-分组.json` 中，`frames.yuvUpload` 记录上传的平面总数和引用线程输入的平面数。另查 112 接收与 130 确认。测量脚本只用弱引用识别缓冲，不写入播放器，不保留像素。没有可用 WebGL 的环境不能用此测试证明上传结果。

**同一连接交错测量。** 单独执行以下命令。单路 1080p25 H.264、4 Mbps、无音频，走实际打包的 .090 页端、RTP 线程和 WASM 解码线程。每款浏览器、每个时基分别打开一条连接，在连接内对照六对，交替先后。每段切换后等待 500 ms，再按页面时钟采样 5 秒。

```powershell
$env:ICP_YUV_COMPARE = '1'
try {
  foreach ($browser in @('chrome', 'firefox')) {
    $env:ICP_BROWSER = $browser
    foreach ($clock in @('original', 'aligned')) {
      $env:ICP_YUV_CLOCK = $clock
      npm run test:sdk-bridge -- --grep '同一连接软解上传交错对照'
      if ($LASTEXITCODE) { throw "软解对照失败 $browser $clock" }
    }
  }
} finally {
  Remove-Item Env:ICP_BROWSER, Env:ICP_YUV_COMPARE, Env:ICP_YUV_CLOCK -ErrorAction SilentlyContinue
}
```

在 `dist/reports/yuv-compare-浏览器-分组-时基.json` 按 `rows[].pair` 配对。`copy=true` 利用模块加载后替换上传方法的副本保护，`false` 恢复模块加载时的方法。两边都经一层相同的计数代理调用同一个 WebGL 方法，SDK 不读取测试开关。先核对每次绘制上传三个平面、`fromWorker` 分别为 0 和全部，再比较每段 `meanRenderMs` 与 `receiveFps`。`uploadGapMs` 统计稳定段内相邻两次 V 平面上传返回的间隔，P95 按从小到大排列的第 `ceil(间隔数 × 0.95)` 个值取样。该间隔还受喂流、解码和页面调度影响。

`original` 用锁定模拟器，`aligned` 只对该页的模拟器响应应用 [withFeedClock](../ICP-React/build/monitor-clock.ts)。两种时基用同一份 SDK。看 [continuous](../ICP-React/tests/e2e/yuv-timing.ts) 核对整段相邻间隔、累计送帧时差和线程原有的 RTP 跳帧告警。解码线程从首帧后才开始观察。长间隔覆盖预热和切换，报告按源首帧对齐起止时刻，`sent` 统计该区间内的 112 发送数，`ack` 统计页面发出的 130 数。两端用 `performance.timeOrigin` 对齐，浏览器计时精度可能带来少量跨线程负差。

报告同名覆盖，跨版本先另存。回退用[上一批整组清单](validation.md#共享缩放画布重置与恢复)或锁定原件。工作台移除 `--flow` 还会一并退回其它流量和停止保护，不适合作为单项性能对照。

## 共享缩放画布重置与恢复

按[独立 SDK 与工作台组合](#独立-sdk-与工作台组合)准备好默认候选和 Demo 后，在同一台电脑依次运行以下命令。浏览器试验用合成帧，比对像素和帧句柄，不启动 16 路独立解码。

```powershell
npm test -- tests/unit/video-surface.test.ts
foreach ($browser in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $browser
  npm run test:sdk-bridge -- video-surface.spec.ts
}
Remove-Item Env:ICP_BROWSER
```

检查 `dist/reports/surface-chromium.json` 和 `surface-firefox.json`，同名报告会覆盖。对照的播放器从已核验的原件另行加载。先看 `quality.supported`，然后对比 `quality.reset`、`quality.original` 和 `quality.resumed`。同时确认 `different` 与 `remaining` 为 0。这里的主动同宽重置不能代替显卡失效或[独立显示压力测试](#十六路独立显示的资源保护)。回退用独立 SDK 的 `--no-surface` 或工作台去掉 `--surface`，其余选项保持一致。

## 上行首包内停止和保活重开

独立 SDK 候选和显式 `--capture` 组合的清单包含 `capture-reentry`。它只改变多窗口 .090 播放器的采集与保活。按[独立构建](#独立-sdk-与工作台组合)准备 RTP 组后执行以下命令。一次只运行一个浏览器。原件按[旧反例](validation.md#上行首包内停止和保活重开)验收。

```powershell
npm run build
npm run verify:demo
npm run build:sdk
npm run verify:sdk
foreach ($browser in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $browser
  npm run test:audio -- --grep '上行首包内挂断'
  npm run test:sdk-bridge -- --grep '上行首包内挂断|停麦后再次开启|合成麦克风完整录音|采集挂断后轨道'
}
Remove-Item Env:ICP_BROWSER
```

在 `dist/reports/capture-reentry-浏览器-分组.json` 里看 `mic`、`silent`、`video` 与 `encoded`。前三项使用真实采集器配合合成输入和编码替身，最后一项将 320 × 180 黑帧交给所选播放器的内联 WASM。报告不存声音正文或帧内容。原件组名为 `original`，完整候选以 `sdk-default-` 开头。相同分组会覆盖，历史版本先另存。复编组需在 `build:sdk`、`verify:sdk` 和 `test:sdk-bridge` 分别指定同一[页端选项](#页端原生编解码实验)。

回退可整组换回前一批清单，或切至锁定原件。工作台去掉 `--capture` 时也要去掉依赖它的绘制和语音选项，不能把多项变化归为一次单变量对照。常规开发站点、插件和正式交付不需要调整。

## 摄像头上行与同一采集器重开

常速候选的 `--flow` 包含 `camera-stream-release`，独立 SDK 与逐路版均开启。原件、只加 `--capture` 和没有 `--flow` 的组合仍可单独对照。以下命令读取真实播放器，拦截设备申请并提供页面合成轨道。没有摄像头权限提示、登录、真实网络或对外发包。先按[独立构建](#独立-sdk-与工作台组合)准备各版。项目默认两轮，每次只运行一个浏览器。

```powershell
npm run test:sdk -- --original camera-input.spec.ts
npm run test:sdk -- camera-input.spec.ts
npm run test:sdk -- --no-surface camera-input.spec.ts
$env:ICP_BROWSER = 'firefox'
npm run test:sdk -- --original camera-input.spec.ts
npm run test:sdk -- camera-input.spec.ts
Remove-Item Env:ICP_BROWSER
```

`ICP_CAMERA_ROUNDS` 可选 1 到 8，轮次越多，原内联模块初始化的次数越多。独立和组合使用相同播放器时共用一份 `dist/reports/camera-浏览器-播放器摘要前12位-r轮次.json`。要保留历史批次应在复跑前复制。查看 `rows[].atStop` 的即时关闭数、`slots` 剩余编号、`late` 迟到包和 `reopened` 的同实例重开。用例结束后的兜底清理不进入计数。浏览器没有页面级轨道处理器时只实测画布降级，`reachable: null` 表示未强制回收计数。原件按[旧反例](validation.md#摄像头上行与同一采集器重开)验收，原件测试通过不表示已修复。

## 页端原生编解码实验

只有显式选择下表选项才更换播放器内联模块。不进入工作台、默认 SDK、逐路回退、原件、插件、UMP 或正式接入。先按[离线编译条件](#单线程解码-worker-离线复编)准备同一工具链和只读输入，按[RTP 组帧候选](#rtp-组帧候选)准备独立 SDK 的 Worker。一次只选一个实验。以下浏览器用例使用空白页面和合成输入，禁止联网，读数含义见[验证记录](validation.md#页端原生编解码实验)。

| 选项 | 本地缓存和分组 | 进入播放器 |
| --- | --- | --- |
| `--camera` | `.cache/camera-encoder-v1/`，`before` 旧逻辑计量、`after` 新上行计量、`camera` 新上行无计量 | 仅 `camera`，保留原解码资源行为 |
| `--page-codec` | `.cache/page-codec-v1/`，`measured` 编解码计量、`page` 编解码无计量 | 仅 `page`，浏览器对照另需上一行的 `before` |
| `--page-codec-64` | `.cache/page-codec-64-v1/`，`measured64`、`page64` 均从 64 MiB 开始 | 仅 `page64`。先准备上两行缓存，完整校验需要与 512 MiB 的对应组逐字节比较 |

```powershell
npm run build:wasm -- --camera
npm run verify:camera
npm run build:wasm -- --page-codec
npm run verify:page-codec
npm run build:wasm -- --page-codec-64
npm run verify:page-codec-64

foreach ($variant in @('--camera', '--page-codec', '--page-codec-64')) {
  npm run build:sdk -- $variant
  npm run verify:sdk -- $variant
  foreach ($browser in @('chrome', 'firefox')) {
    $env:ICP_BROWSER = $browser
    npm run test:sdk -- $variant camera-encoder.spec.ts camera-input.spec.ts sdk-decoder.spec.ts
  }
}
Remove-Item Env:ICP_BROWSER
```

已按[配对表](../ICP-React/build/camera-pair.ts)验证的缓存可直接核对复用。离线脚本只改临时副本，重新编译会同时检查新旧目录，摘要不符直接退出，不自动覆盖。播放器使用配套的 JS 和内联二进制，仍在原 `loadWasm` 工厂启动时加载。实验播放器的取样通过页面中实际实例的导出进行，计量对照另外在专用短命 Worker 中逐组加载，不会把计量接口写进播放器或站点。对照报告 `dist/reports/camera-encoder-浏览器-摘要前12位.json` 中 `results` 记录上行，`loop` 记录编解码回环，`decoder` 记录下行计量。实际播放器对应同一摘要的 `camera-*-r2.json` 与 `decoder-*.json`。退回时直接使用无上述参数的独立 SDK 整套目录，不混换胶水和二进制。

### 页端预热、增长与真实打包链的本地回放

预热只在 Windows Chrome 记录进程组。将同一组命令交错执行三次，每次先另存同名报告。用实际播放器摘要和 `instanceBytes` 确认加载版本。异常退出或进程样本不齐的读数不参与统计。核对[分段与回调数据](validation.md#页端预热与内存增长)。

```powershell
# auto 使用模块原来的空闲预热。hold 只暂扣预热回调，显式加载后再交还浏览器。
$env:ICP_MEMORY_IDLE_SECONDS = '5'
foreach ($preload in @('auto', 'hold')) {
  $env:ICP_MEMORY_PRELOAD = $preload
  npm run test:memory -- --page-codec
  npm run test:memory -- --page-codec-64
}
Remove-Item Env:ICP_MEMORY_PRELOAD, Env:ICP_MEMORY_IDLE_SECONDS

# 打包媒体模拟器需要通过原站点回执校验。以下命令均不请求真实设备或远端服务。
npm run build
npm run verify:demo
$env:ICP_CALL_ROUNDS = '8'
$env:ICP_CALL_COOL_SECONDS = '30'
foreach ($browser in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $browser
  npm run test:sdk -- --page-codec-64 --grep-invert '16 个播放器'
  npm run test:sdk-bridge -- --page-codec-64
}
Remove-Item Env:ICP_BROWSER, Env:ICP_CALL_ROUNDS, Env:ICP_CALL_COOL_SECONDS
```

`test:sdk` 的独立宿主只允许读取 37 项 SDK 清单。`test:sdk-bridge` 先核验站点，再按独立 SDK 清单优先提供这 37 项，其余本机模拟器、页面和独立 UMP 仍来自原站点。无需常驻新端口，不能与 `--original`、`--no-surface`、`--wasm` 或弱音变速混用。用 `--page-codec` 复测 512 MiB 对照，省略复编参数回到默认独立候选。交替开停报告使用 `calls-*-sdk-page64-*-rounds8-cool30.json`。分档压力测试仍限定工作台组合的四或六个改件，开始前独立检查。

## 十六路独立显示的资源保护

`npm run test:sdk -- sdk-wall.spec.ts` 缺省仍为 16 个 1080p 已解码画面的 10 秒试验，不连接 RTP。可在命令前设置 `$env:ICP_SDK_WALL_HEIGHT = '540'` 选用 960 × 540。另可选 `360`、`720`、`1080`。执行后用 `Remove-Item Env:ICP_SDK_WALL_HEIGHT` 恢复缺省。同样适用于 `--original`、`--no-surface` 和显式页端复编实验。360p 缩至 320 × 180 正好两倍，走直接绘制，不测试中间画布。需要把其它 SDK 项目与高压组分开时用 `npm run test:sdk -- --grep-invert "16 个播放器"`。

如需减少校验与浏览器同时运行时的测试开销，执行 `npm run test:display`。显式对照可用 `-- --original` 或 `-- --no-surface`。同样通过 `ICP_BROWSER` 和 `ICP_SDK_WALL_HEIGHT` 指定浏览器与高度。独立线程先核对 37 项文件和上级签名，退出后仅将已核验的播放器交给隔离页面。该页只拦截本机虚拟路径，不借用运行中的站点，报告另存 `dist/reports/display-*/`，保护未完成的退出码为 2。两种入口的绘制负载、断言、时长和余量门槛相同，单项入口不检验完整站点路径。

- Windows 持续读取系统计数器。可用物理内存须保持至少 1792 MiB、可提交余量至少 3072 MiB。按[实际启动检查](../ICP-React/tests/e2e/sdk-wall-memory.ts)另留固定 1280 MiB，再按画面面积加 `ceil(2304 × (高度 / 1080)²)` MiB。360p、540p、720p 和 1080p 的启动提交余量下限分别为 4608、4928、5376 和 6656 MiB。计数器丢失或低于底线会停止本次用例，Playwright 记为跳过。其它系统只能检查可用物理内存。
- 在 `dist/reports/` 查找 `sdk-wall-浏览器-分组[-高度].json`，1080p 保留旧名。检查 `at`、`hash`、`resolution`，以及 `memory.samples`、`tail`、`tick` 和 `sample`。启动受阻或中途终止另存 `-incomplete.json`。旧同名完整报告可能早于当前批次，需按时间戳核对。像素断言失败仍保留本轮完整取样数据。
- 页面渲染机会由 `requestAnimationFrame` 记录，末批读回另以 `performance.now()` 计时。两者均不能代替屏幕实拍。含 16 路真实 RTP 解析和解码的本机合成测试仍按原 `test:wall16` 入口和单独的完整内存保护执行。

## 独立 SDK 与工作台组合

当前候选继续由 `--flow` 装配页端解码回调复用、退出保护和容器清理，由 `--speech` 装配积压后的长周期匹配。两项均包含在独立候选内，不增加对外开关或运行文件。`--no-surface` 仅退回每路缩放，中间像素仍在退出时显式归还。组合实验去掉 `--flow` 也会退回旧的待绘和断链策略，去掉 `--speech` 则退回有界排程。复测先看[页端回收记录](validation.md#页端解码器释放与长周期语音)。

独立构建直接读取本工程运行锁。`npm run build:sdk -- --original` 仅装配锁定多窗口 .090。候选先按下文[单线程复编](#rtp-组帧候选)准备依赖并运行 `npm run verify:wasm -- --rtp`，再执行 `npm run build:sdk`。对应的 `verify:sdk` 和 `test:sdk` 接受同一个 `-- --original` 参数，默认选择候选。可用 `$env:ICP_BROWSER = 'firefox'` 切换浏览器，结束后清除该变量。两组都无需先构建调试页面。

- `dist/sdk/{original,candidate}-摘要/runtime/` 含 `sdk/multi/js/` 下的 18 个脚本、模块和配套文件，以及 `assets/audio/` 下的 19 段提示音。保留 `yuv-render/demo.js` 中的 `CREATE_PLAYER_DEMO`。不含站点 HTML、React、业务配置、模拟接口、压力脚本或发布工具。`sdk.json` 在运行树外。摘要来自重新装配的文件清单，已有同名目录只核验，不覆盖。
- 六处文件变化分别位于 `huaweiSDK/ICPSDK_ALL.js`、`msp-plugin.js`、`worker/rtp.handle.worker.js`、`worker/video.play.worker.js` 和单线程 `sdk.js`、`sdk.wasm`。保持模块、经典脚本、Worker 类型和相对引用。独立测试只服务重算摘要通过的 37 项，找不到的路径返回 404。原上级应用若要试用应先在隔离宿主中核对实际部署树和加载清单。
- [最小宿主](../ICP-React/tests/e2e/sdk-runtime.spec.ts)演示引入顺序。宿主 HTML、模拟共享端口和软件帧探针仅在本地测试过程中使用。没有真实登录、MSP 或网络对端。退回时先释放媒体并关闭候选页，切换至整份原件目录，不能跨组拆配 Worker 和胶水。
- 创建或验证独立目录时，[verifyDispatchContract](../ICP-React/build/api-coverage.ts) 从锁定 .090 和装配后的页端解析 262 个 `ICP_Dispatch_*` 方法与 52 个 `ICPSDK_Dispatch_NoPlugin` 方法。逐项比较域、方法名、形参文本与顺序、函数类型及重复声明。行号允许变化，异步标记、默认值或重复次数变化会中止。静态检查之外，空白宿主对 12 项调用核对消息与异步回执。完整业务语义仍按目标上级、MSP 与服务器分别验证。

调试台组合另需 `npm run build`。候选测试按以下 PowerShell 命令使用相同的六个改件，默认预览 4378。`--surface` 复用中间画布，`--speech` 启用周期重叠和静音追赶，`--flow` 限制软件复制、更新待绘帧并保护断链清理。每项都要求 `--capture --transfer --wasm=rtp`，可单项移除后重新构建、验证和启动。端口从 4238 分别增加 20、40、80，`--aligned` 再加 10。去掉三项回到原 RTP 组，`npm run preview` 回到 4173 锁定版。

```powershell
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
npm run build:bridge -- @options
npm run verify:bridge -- @options
npm run test:bridge -- @options
npm run test:bridge-ui -- @options
npm run preview:bridge -- @options
```

独立候选清单的 `speech-tail`、`speech-quiet-bound` 和 `speech-gap-recovery` 随 `--speech` 启用，分别处理短尾、弱信号计算和设备断档后的数字静音。`yuv-draw-release` 与 `video-draw-release` 随 `--flow` 启用，在原页面取消尚未绘制的 112 和 115。回退单项使用工作台组合移除对应选项并重新构建，清单摘要会变化。常规 Demo、原 RTP 对照组和 `--original` 不装配这些改动。

定向重放使用 `npm run test:sdk -- --grep '语音提示|十六路|逆序回执'` 或 `npm run test:bridge -- @options --grep '首张软件帧待绘'`。标题过滤与入口标签取交集，工作台仍排除媒体套件。对比原件转移时用 `npm run test:compare -- --grep 'WASM 独占'`，避免把已转移的候选误作原始输入。

**单独退回逐路画布。** 若在目标浏览器观察到共享中间画布导致绘制变慢，可在 `build:sdk`、`verify:sdk`、`test:sdk` 后分别加 `-- --no-surface`。该组保留音频、限流与异常释放改动，缩放沿用原版每播放器一张中间画布的方式，额外像素和回收行为也随之恢复。不得同时选 `--original`。组合构建与校验从上面的参数中去掉 `--surface`，完整链使用 `npm run test:wall16 -- --sdk --no-surface`。独立对照报告使用 `per-player` 后缀，完整链仍逐个校验改件。

`npm run test:audio -- --grep '排程分项'` 使用已校验的锁定站点，只为当前 Playwright 响应装配带弱引用的播放调度器，核对包内提示音的静音省略、周期重叠、排程失败与硬上限丢弃。结果写入 `dist/reports/audio-speech-probe-*.json`，不作为独立包的摘要或运行证据。完整独立构建原样回放使用 `npm run test:sdk -- --grep '语音提示'`。

复用浮点工作区和节点释放属于已有的 `pcm-output`，适用于接管播放的基础候选及其派生组合。设备状态变化时清空静音抵扣资格属于 `--speech` 的自适应路径。单独移除 `--speech` 仍保留基础排程器及其工作区，完全回退须切回整套锁定原件。旧上级不新增选项。独立包的 `npm run test:sdk -- --grep '设备无收包'` 观察浏览器暂停、恢复、自然结束与挂断，报告为 `dist/reports/sdk-audio-lifecycle-*.json`。

`--flow` 的清单另记 `pcm-delivery` 和 `yuv-player-ownership`，前者在 114 透传后检查连接与播放器，后者固定 112 同步绘制时的接收者。115 的多窗口保护位于原有帧归还函数，使用该函数的对照也包含它。无需添加脚本、方法、回调或协议字段。独立候选用 `npm run test:sdk -- --grep '透传中挂断'` 检查合成回调。组合候选用上方六项参数执行 `npm run test:bridge -- @options --grep '点呼第一包'`，用实际双 Worker 在首包同步挂断，再以同一号码入会。查看[交付与归还](video-monitor.md#44-上级在音频通知里挂断下一行还能继续播放吗)。

### 等待中挂断与同号重开

多窗口 .090 完整组合由 `--flow` 启用 `cancel-video-opening`，随独立 SDK 候选装配。只在 `explore_more` 的 3003 / 3006 本地建链等待点生效，依赖采集候选对迟到轨道的回收。未增加上级参数。复测先按上文构建独立候选及完整组合，分别在 Chrome 和 Firefox 串行运行。

```powershell
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
$browserBefore = $env:ICP_BROWSER
$roundsBefore = $env:ICP_CALL_ROUNDS
$coolBefore = $env:ICP_CALL_COOL_SECONDS
try {
  $env:ICP_CALL_ROUNDS = '20'
  $env:ICP_CALL_COOL_SECONDS = '60'
  foreach ($browser in @('chrome', 'firefox')) {
    $env:ICP_BROWSER = $browser
    npm run test:sdk -- --grep '十六路监控等待' --repeat-each=4
    if ($LASTEXITCODE -ne 0) { throw '独立页端等待与换页失败' }
    npm run test:bridge -- @options --grep '主动挂断不等容器|建链失败保留旧通知|交替开停|建链探测时断开'
    if ($LASTEXITCODE -ne 0) { throw '组合挂断与重开失败' }
  }
} finally {
  $env:ICP_BROWSER = $browserBefore
  $env:ICP_CALL_ROUNDS = $roundsBefore
  $env:ICP_CALL_COOL_SECONDS = $coolBefore
}
```

- 独立页端只用本地线程替身和原生端口。16 个监控窗口一半等容器，一半等解码探测。主动关闭后在同一个任务中按原号重开，旧结果归还后检查第二代仍在，再用合成 `pagehide` 撤销。不能用这组结果验收 16 路吞吐或内存。
- 组合测试使用实际专用线程。`dist/reports/video-cancel-*.json` 内每行记录挂断前、同步返回、800 ms 后、重开后和最终释放的差值。设备组只在测试文档内生成合成流。`video-failure-*.json` 检查原容器轮询、异常对象与回收。`calls-*-rounds20-cool60.json` 记录 60 次开停以及同页静置，需同时查看线程、停止端口、采集、帧和音频计数。
- 握手尚未进入已确认等待点、播放器已开始构造以及纯语音沿用各自原策略。需要回退本次改动时，使用上一批完整候选或整份锁定原件。移除 `--flow` 会同时退掉待绘、解码器和断链等保护，不可将其当成单变量对照。参见[本轮验证](validation.md#等待中挂断与同号重开)。

### 视频点呼下行计时

在 `npm run build` 和上方完整组合构建、验证通过后运行。选择 `steady` 正常送包、`stall` 主线程阻塞且全程弱音、`quiet` 主线程阻塞且有静音、`delivery` 延迟送包且有静音，或 `all` 依次执行四项。普通套件不设置这个变量。第二轮报告加 `-run2`，重新执行同名组会覆盖对应轮次。两种 SDK 都从本机站点提供整组运行文件，测试只在当前文档观测播放入口和节点。

```powershell
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
$env:ICP_CALL_TIMING = 'all'
try {
  npm run test:calls -- --grep '视频点呼下行分段计时' --repeat-each=2
  if ($LASTEXITCODE -ne 0) { throw '原件下行计时失败' }
  npm run test:bridge -- @options --grep '视频点呼下行分段计时' --repeat-each=2
  if ($LASTEXITCODE -ne 0) { throw '组合下行计时失败' }
} finally {
  Remove-Item Env:ICP_CALL_TIMING
}
```

默认使用 Chrome，Firefox 在运行前设置 `$env:ICP_BROWSER = 'firefox'`。测试完成后用 `Remove-Item Env:ICP_BROWSER` 清除此选项。查看 `dist/reports/call-timing-*.json` 的输入、标记、静音和[逐包时间段](video-monitor.md#45-点呼的声音晚了一秒怎么区分是哪里在等)。跨版本比较应采用已核验的原件与完整组合。移除 `--speech` 的基础候选会执行更短的队列上限，必须单独核对未排入播放的包数。

运行 `npm run report:call-timing` 调用[离线报告工具](../ICP-React/build/call-timing-report.ts)。同一份 `dist/reports` 至少要有一个浏览器、一个信号、同一轮次下的原件与完整候选。支持单对及多对。候选以六项装配选项共同生成的 `bridge-transfer-capture-worker-rtp-surface-speech-flow` 后缀匹配。不同浏览器、系统、轮次、输入清单、阻塞条件不能相互补缺。发现单边文件、标记缺失或多个候选摘要混在一起时中止，先将不同批次分开存放或补跑缺少的同轮对照。

工具只读取本地报告并生成 `dist/reports/call-timing.html`，再次执行会更新同名图。可断网在浏览器中打开。用户可在测试条件、浏览器与轮次间切换，点图或拖动滑块，查看同一编号在两条曲线中的组成。页面仅内嵌计时数值、版本、信号名与计数，不带原始媒体、会话数据和网络请求。构建站点、预览服务、正式交付及原脚本均不依赖该命令。

### 连续弱音的恢复实验

仅用于多窗口 .090 的本机静音对照。先按上文构建并校验完整组合。普通独立 SDK、站点、插件和 `preview:bridge` 不启用提速。命令行的 `--weak-pace` 不能省略其它六个装配选项，不接受 URL 或上级业务参数开启。只选同一浏览器的同一信号对照时，`long` 可改为 `recover` 或 `noise`。

```powershell
# 只改变播放器。普通组和实验组分别校验六个文件，浏览器按顺序运行
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
npm run build:bridge -- @options --weak-pace
if ($LASTEXITCODE -ne 0) { throw '弱音实验构建失败' }
npm run verify:bridge -- @options --weak-pace
if ($LASTEXITCODE -ne 0) { throw '弱音实验产物不一致' }
$before = $env:ICP_CALL_TIMING
try {
  $env:ICP_CALL_TIMING = 'long'
  npm run test:bridge -- @options --grep '视频点呼下行分段计时' --repeat-each=2
  if ($LASTEXITCODE -ne 0) { throw '普通组合长组失败' }
  npm run test:bridge -- @options --weak-pace --grep '视频点呼下行分段计时' --repeat-each=2
  if ($LASTEXITCODE -ne 0) { throw '实验长组失败' }
  $env:ICP_CALL_TIMING = 'all'
  npm run test:bridge -- @options --weak-pace --grep '视频点呼下行分段计时'
  if ($LASTEXITCODE -ne 0) { throw '实验短组失败' }
} finally {
  $env:ICP_CALL_TIMING = $before
}
# 测量 200 Hz 正弦实际离线渲染频率，随后切到弱噪声并在播放中挂断
npm run test:bridge -- @options --grep '连续弱音实际离线渲染'
if ($LASTEXITCODE -ne 0) { throw '常速渲染失败' }
npm run test:bridge -- @options --weak-pace --grep '连续弱音实际离线渲染'
if ($LASTEXITCODE -ne 0) { throw '实验渲染失败' }
npm run report:call-timing -- --weak-pace
if ($LASTEXITCODE -ne 0) { throw '恢复记录不能配对' }
npm run test:timing-report
```

默认 Chrome，设置 `$env:ICP_BROWSER = 'firefox'` 后可在 Firefox 复测。按需交换普通与实验的先后次序。运行前先保留同名的历史记录，尤其是不同播放器版本的数据。只读 `dist/reports/call-timing-*-recover-*.json` 和 `*-noise-*.json` 中的指定组合，生成独立的 `dist/reports/call-recovery.html`。每组须同轮、同环境、同阻塞条件、同六个改件路径且只允许播放器摘要不同。另验 1200 个标记、块内起点、倍率、排程重叠和停止提速时间。缺一侧、混入其它摘要或缺少完整实验记录时中止，六秒原图不受影响。

`npm run test:timing-report` 用所选浏览器检查已生成的离线页面，包括普通计时、弱音恢复及[第一阶段解码恢复](#解码恢复后的点呼计时)。无任何报告时会提示先生成。还原普通构建只需去掉实验选项并复核 `verify:bridge`，无需清理原文件、重启本地联调页或更改上级配置。见[实测和反例](validation.md#连续弱音的恢复实验)。

### 候选的重复开停与稳态测试

在下方组合参数设置完毕后，`ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30` 配合 `npm run test:bridge -- @options --grep '交替开停'` 覆盖 24 次监控、视频电话、会议交替，含 12 次提前挂断。仅重复单路监控使用 `ICP_MEDIA_CYCLES` 与 `test:bridge-cycles`。两者报告分别以 `calls-` 和 `cycles-` 开头，不共用轮数。

`test:bridge-cycles` 的 Chromium 报告增加 `logCalibration`。在全部原始样本采完后，单独清理本机模拟器日志，依次观察空容器、等量纯文本行、带 class 的同一批行及再次清空。按本机校准结果解释 `nonLogNodes`，该字段只扣除了 TreeWalker 看得到的节点。Firefox 没有相同的调试协议，保留原始计数能力，不虚填校准数据。

在新 PowerShell 进程中进入 `ICP-React/`，准备上文的 Demo 和组合候选。建议分开跑计时测试，避免另一个浏览器同时占用 CPU、显存和提交余量。

```powershell
$options = @('--capture', '--transfer', '--wasm=rtp', '--surface', '--speech', '--flow')
$env:ICP_BROWSER = 'chrome'  # Firefox 用 firefox
$env:ICP_MEDIA_CYCLES = '20'
npm run test:bridge-cycles -- @options
$env:ICP_STABLE_SECONDS = '30'
$env:ICP_COOL_SECONDS = '10'
$env:ICP_STABLE_MODE = 'webcodecs'  # 软件对照用 wasm
npm run test:bridge-stability -- @options
```

不传组合参数会选择基础四文件，须先构建对应版本。`ICP_STABLE_STREAMS` 支持 1、2、4 路，`ICP_STABLE_ROUNDS` 支持 1～12 轮。两个新命令只撤去模拟器在有 SDK 连接时的二次强制终止，由测试页另行回收模拟壳线程的 Blob URL。不开启改写 SDK 或 Worker 的单项实验，`ICP_CONTROL` 只允许 `baseline`，候选稳态保持 `ICP_STABLE_STOP=sdk`、`ICP_STABLE_CLOCK=off`、`ICP_STABLE_DRAW=off`、`ICP_WASM_DELIVERY=original` 这组默认值。最后一项表示不额外改写候选传输逻辑，实际改件以清单为准。

`dist/reports/` 内按 `cycles-bridge-*.json`、`stability-*-sdk-*-bridge-*.json` 查找，Firefox 另有后缀。`files` 是锁定基线，`overrides` 是本次组合改件摘要，`variant` 标记组合。不同源码但相同选项会覆盖同名报告，保留证据时先另存。开停逐轮核对两只线程的 101 和私有端口确认，Chromium 另记录强制回收后的堆。稳态不主动回收，也不向候选线程注入读取线性内存的函数。Firefox 无 CDP 进程或堆读数，相应位置保留空值。原件仍用 `test:cycles` 和 `test:stability`。

## 一、先分清构建输入

本次可核对的基线为 `ICP-D` 分支备份，记录的提交为 `3196ed7d3a7c9513cdca04694dcd906c58c39f7e`。还原树包含 1,392 个文件和 123 个空目录。备份未包含 `JS_DEV/JS_DEV.zip` 和 Git 历史，无法据此证明线上归档的目录层级、文件内容或压缩参数。

| 入口名称 | 现有样本入口 | 当前判断 | 用法 |
| --- | --- | --- | --- |
| `sdk-multi` | [JS_DEV/Multi-Window/html/](../eSDK_JS/JS_DEV/Multi-Window/html/index.html) | 页端 SDK `026.100.090`，含独立的 `ump/` 子目录 | 新多窗口 Demo 首选对照组，子目录按另一清单管理 |
| `ump-standalone` | [JS_DEV/ump/](../eSDK_JS/JS_DEV/ump/index.html) | 页端 SDK `026.100.090`，和多窗口页存在内容差异 | 新 UMP Demo 首选对照组 |
| `ump-nested` | [JS_DEV/Multi-Window/html/ump/](../eSDK_JS/JS_DEV/Multi-Window/html/ump/index.html) | 页端 SDK `026.100.070`，Worker、播放器等也有差异 | 保留原嵌入路径和配套文件，单独回归 |
| `sdk-single` | [JS_DEV/src/](../eSDK_JS/JS_DEV/src/index.html) | 引用的 SDK、AMR、播放器和媒体 Worker 等配套文件不齐 | 保留原页面和 `video.html`，待找齐配套包后独立验证 |
| `ump-template` | [JS_UMP_SDK/ump-demo/html/](../eSDK_JS/JS_UMP_SDK/ump-demo/html/index.html) | UMP 模板及资源，还缺装配后的运行依赖 | 后续验证源文件装配使用，不能直接充当交付包 |

### 抽样指纹

下表为本机文件 SHA-256 的前 12 位，路径相对各入口下的 `js/`。前缀只供人工识别。实际校验覆盖清单中全部文件，使用完整 64 位十六进制摘要。

| 文件 | sdk-multi | ump-standalone | ump-nested |
| --- | --- | --- | --- |
| `huaweiSDK/ICPSDK_ALL.js` | `6f8cada74af2` | `abddde092b78` | `cd0c940c4a61` |
| `huaweiSDK/worker.js` | `e5a60dea8e54` | `e5a60dea8e54` | `1c152422c6d8` |
| `msp-plugin.js` | `b792168345c3` | `b792168345c3` | `5fd595400848` |
| `worker/rtp.handle.worker.js` | `03016dba42af` | `03016dba42af` | `c54230906b86` |
| `worker/video.play.worker.js` | `e031ddeb72eb` | `b1f2c5448b2e` | `fa8e3e985c81` |
| `worker/webcodecs.js` | `59214c86bdf3` | `10a55d46ca37` | `10a55d46ca37` |
| `worker/wasm/sdk.wasm` | `fbbbb9ed0e3b` | `fbbbb9ed0e3b` | `9ce653fe1619` |
| `huaweiSDK/UMP_JS_SDK.js` | 无 | `3b0ef6add4e6` | `3eb814fafbd4` |

例如两份 `.090` 的共享线程相同，但页端 SDK、解码线程与 WebCodecs 封装均不同。`JS_SDK/Interface_ICPSDK_ALL.js` 的摘要前缀又是 `d2933f818492`。不能以版本号一致或文件更新日期较新为由互相覆盖。

**来源管理**采用每个入口一份清单，至少记录来源标识、实际入口、原相对路径、输出路径、文件大小、完整 SHA-256、脚本类型、加载先后、适用模式与是否交付。区分“原包完整清单”和“新 Demo 所需运行文件子集”。摘要从确认过的输入生成并独立保管，校验时禁止拿待测输出更新期望值。

[运行时锁](../ICP-React/build/runtime-lock.json) 按 `sdk`、`ump`、`nested`、`single`、`mock` 分组记录文件大小和完整 SHA-256。前四组共 100 项对应旧工程入口，另有 10 项脱敏样例。[装配规则](../ICP-React/build/runtime.ts) 选出 81 项原运行材料进入 `vendor/`，其中 60 项用于新站点，21 项内嵌 UMP 文件只留作版本对照。旧 HTML、业务配置及模板等其余 19 项只读核对。脚本顺序由 [loader.ts](../ICP-React/src/runtime/sdk/loader.ts) 管理。禁止静默换用 `NoPlugin/install` 或其他入口的同名文件。

### 免插件消息基线

本仓初次登记为 `aa38235`。执行 `npm run check` 包含 `npm run verify:protocol`，也可单独执行后者。[检查器](../ICP-React/build/media-protocol.ts)先按运行锁核对目标字节，再读取三套页面、SharedWorker 和 UMP 外壳版本，用语法树检查五类声明与关键 `type`、`case` 引用。[新代码的内部字典](../ICP-React/src/sdk/protocol/media-messages.ts)保存已核对的并集，不注入旧页面。保留原拼写 `WEBSOCKET_TO_BDC_GET_ONPEN` 和非连续编号。

| 入口 | 页面 | RTP 线程 | 解码线程 | 常量模块 | 播放器 |
| --- | --- | --- | --- | --- | --- |
| 多窗口 .090 | 128～130 | 127、130 | 126～131 | 130 | 无扩展 |
| 独立 UMP .090 | 128～130 | 127、130 | 126～130 | 130 | 无扩展 |
| 内嵌 UMP .070 | 128、129 | 127 | 126～129 | 无扩展 | 无扩展 |

表中只列 125 以外的扩展。共同部分是 1～11、100～102、110～125 及加载和停止字符串。内嵌 UMP 外壳为 .090，SDK 和共享线程为 .070。126 由解码器构造诊断，页面没有对应分支。127 从 RTP 端口到解码器。128/129 为解码降级请求和诊断。130 的确认仅在两套 .090 页面与解码端配对，RTP 声明它并不表示参与传输。131 仅多窗口解码器保留接收能力。变化时应核实两端实际版本、消息构造方式及所有权，再明确更新清单。静态引用不能证明路径被实际执行。

### 生成、验证与回退独立免插件候选

常规 `npm run build` 和 `npm run verify:demo` 通过后，可执行 `npm run build:media`。由 [media-candidate.ts](../ICP-React/build/media-candidate.ts) 生成 `dist/experiments/media-<摘要>/media.json` 与同目录的 `sdk/multi/js/msp-plugin.js`，只面向已核对的多窗口 .090。内容未变时只复验，内容变化时新建目录。清单包含原件摘要、变更项、长度和输出摘要。独立 `npm run verify:media` 根据当前源码重算，不根据磁盘待测文件重新登记期望值。

`npm run test:audio` 使用原版站点和受控测试响应分别比较单项改动。`npm run test:candidate` 使用独立构建的无诊断钩子版本。两者均可用 `$env:ICP_BROWSER='firefox'` 复测。套件串行，结束后 `Remove-Item Env:ICP_BROWSER`。`npm run preview:media` 在本机 4174 端口仅替换清单指定的模块响应，调试页位于 `/sdk/multi/mock-monitor.html`，选择打包链。未变资源来自已验证的常规站点，不单独复制整站。停止预览后改用 `npm run preview` 的 4173 端口即可回退。没有给旧上级增加查询参数、脚本或服务器头，也没有引入上传流程。

#### 组合验证本地建链与停流

用 `npm run build:bridge`、`npm run verify:bridge` 生成并重验第二组清单。它包含相同的播放器优化，另在 [bridge-source.ts](../ICP-React/build/bridge-source.ts) 中为多窗口 `js/huaweiSDK/ICPSDK_ALL.js`、`js/worker/rtp.handle.worker.js` 和 `js/worker/video.play.worker.js` 装配本地建链与停止保护。四个输入都有固定摘要，重新检查输出的消息表和关键收发分支。响应中没有注入测试探针。页端、RTP 与解码线程按组切换，不能单独抽走其中一份。原网页、登录与信令共享线程、插件运行材料、WASM 二进制、两套 UMP 和旧发布流程不变。

| 目的 | 本机命令 | 观察范围 |
| --- | --- | --- |
| 只测原件内停止分支能否执行 | `npm run test:stop` | 测试响应附加原子计数。跨源隔离只用于该组进度观察，不要求上级增加响应头 |
| 组合候选的媒体回归 | `npm run test:bridge` | 从清单中的 HTTP 子路径取文件，核对首帧、暂停、音频、挂断、同号复用和清理确认。无真实信令与摄像头 |
| 组合候选的上级页面与插件兼容回归 | `npm run test:bridge-ui` | 原工作台用例，包含原登录端口、主从标签、插件和 UMP。使用 `ICP_BROWSER=firefox` 另跑一遍 |
| 本机查看组合 | `npm run preview:bridge` | 回环地址 4175，入口路径与普通预览一致。只选离线或模拟媒体，真实登录前需核对旧 Worker 日志去向 |

退回 4174 仅对照播放器，退回 4173 对照原版。使用不同端口隔离站点来源和 SharedWorker，不能靠改脚本查询参数热切正在运行的通话。候选不参加常规站点复制与正式发布。

#### 只在组合内转移解码输出

在上面五条组合命令后加 `-- --transfer`，分别重建、重验、回归或打开 4176。该清单的 `changes` 多一项 `decoder-transfer`，可变文件仍为相同四个。[装配器](../ICP-React/build/decoder-output.ts)只允许 .090 中已经从线性堆复制出来的一个 112 和两个 114 发送点，页端无需配合新字段。传输前检查缓冲区所有权和长度，成功后只由页面持有。测试复核 Worker 的真实列表、发送后是否脱离、同一包两个监听者读取、请求透传前后字段及 130。单独取走 Worker 或编解码二进制属于未经验证的组合。

模拟器另有 `--aligned` 参数，给普通、播放器、组合或转移预览的默认端口加 10。比如 `npm run preview:bridge -- --transfer --aligned` 使用 4186。它只在本地内存中替换已核对的 `mock-monitor.js` 送包时钟，标题标注合成源校时，不写候选清单和原压缩码流。实际收发不使用这个计时器。退回原版时退出相关通话和预览，打开 4173。

#### 采集保护与设备切换

`npm run build:bridge -- --capture` 以多窗口 .090 的播放器和页面经典脚本为装配点，保留原地址、Worker 和 WASM。加 `--transfer` 可同时启用解码输出转移。两组选项需分别构建、校验和回归，不能交叉使用回执。默认端口 4177 和 4178，合成时钟模式分别为 4187 和 4188。去掉 `--capture` 后原播放器的采集器、声卡查询和切换恢复锁定行为。旧站点和插件包没有替换。

```powershell
npm run build:bridge -- --capture
npm run verify:bridge -- --capture
npm run test:audio -- capture-race.spec.ts
npm run test:bridge -- --capture capture-race.spec.ts
npm run test:bridge -- --capture
npm run test:bridge-ui -- --capture
npm run preview:bridge -- --capture
```

[播放器装配](../ICP-React/build/capture-lifecycle.ts)管理设备权限、轨道监听、模块和广播文件的异步完成。正常采集使用原采样率、压缩器、按键音、编码和静默回退。[声卡装配](../ICP-React/build/device-switch.ts)仅在已核对的两个免插件方法内共享最近一次设备摘要。原本回执会删掉 `cid`，100 ms 后再写连接表会生成一个键为 `undefined` 的非连接条目。保留历史单条设备查询、`number` 缺省和全局 `devInfo`，分别判断连接、播放器、采集器是否仍属枚举前的通话。挂断或换权后跳过过期的本地切换，不延迟或追加原回调。

测试中 `ICP_BROWSER=firefox` 使用 Firefox，其余按项目浏览器约定执行。合成麦克风测试只向内存中的编码入口写数据。外部授权对话框、USB 热拔插、蓝牙路由和真实回声消除需另测。

#### 语音换权与上行 PCM

`--capture` 同时装配 [语音归属检查](../ICP-React/src/sdk/bridge/voice-session.ts) 与 [录音时长、分包](../ICP-React/src/sdk/audio/capture-pcm.ts)。1006 本端讲话只创建采集器，返回空播放器仍要保留连接。1011 切换讲话人时，上一代正在申请的采集器不能覆盖新讲话人。2003/2007 仍先接收下行，2045 沿用原采集器。只把原消息发给当前登记的采集器所属连接，字段、格式、SSRC 和请求顺序继续使用原实现。停止与重新进入另验，不能只测登录后第一通。

`ICP_LOOP_PULSES=12` 时用 `npm run test:audio -- audio-loop.spec.ts` 运行带真实编码与解码的本地短回环。使用 `npm run test:bridge -- --capture audio-loop.spec.ts` 复测候选，另加 `--transfer` 可测组合。合成源使用本机私有消息端口，输出增益固定为零，报告仅保留样本数量、包长、时间与错误摘要。完整录音查询保留全部历史，时间统计的加速不能当作录音内存已有上限。

#### 单线程解码 Worker 离线复编

只在 `ICP-React` 下执行。日常检查、工作台、构建和预览均无 Emscripten 依赖。此处只用单线程多窗口的 `js/worker/wasm/sdk.js` 和同目录的 `sdk.wasm`。页面内联模块、`multi_thread_wasm`、原播放器、独立 UMP 与内嵌 UMP 均不参与替换。复编使用既有编译单元和归档库，未证明归档库的原始生产构建过程或发布许可。不能将缓存带进正式包。

1. Windows x64、Python 3.12、工程已核对的 Node 26。将[官方工具归档](https://storage.googleapis.com/webassembly/emscripten-releases-builds/win/6fa6145af41e835f3d13edf7d308c08e4573357a/wasm-binaries.zip)放在 `.cache/emscripten-3.1.70/wasm-binaries.zip`。SHA-256 为 `f0118d71fd67583ddcfd39af2ed8bec3d18152fb6aadee085ebec5bcaf4ac4f5`。本机已有缓存时直接复用。命令本身不下载、不改系统工具和环境变量。
2. `npm run build:wasm` 用[离线脚本](../ICP-React/build/wasm-rebuild.py)核验相邻只读 `WEB_PLAYER/jssdk_media_wasm` 的四个 C++ 文件、三个头和 `lib.zip`。归档 SHA-256 为 `1075e7cae92ea141e451100307e5914b23f3c77341b990a42fcf1d25ec3c4a3f`。只解压到本次创建的独立临时目录。用 Emscripten 3.1.70-git `b53978ee3f540dc74761eba127aa7f1b8761a125`，Clang 20.0.0git `f52b89561f2d929c0c6f37fd818229fbcad3b26c`。保留原构建的 `-O2`、ES 模块、`ENVIRONMENT=web`、增长及导出项。模块 Worker 的加载与调用由浏览器另验。使用固定的编译时间和单路工具并行度，避免时间字符串和链接顺序混入差异。日志中的编译时间不代表实际构建日期。
3. `npm run verify:wasm` 用[独立摘要和内存段核验](../ICP-React/build/wasm-pair.ts)检查旧件和两套复编文件。生成目录为 `.cache/wasm-pair/512` 和 `.cache/wasm-pair/64`，已有目录只复核，不覆盖。旧胶水与新二进制的底层运行库符号不同，禁止跨组混用。新两组的胶水必须逐字节相同，二进制仅允许最低页数有差异。
4. `npm run test:wasm -- --wasm=64` 核对 HTTP 路径、MIME、编码包和解码数据、内存增长、同号重建和旧缓存时序。将 `64` 换为 `512` 验证同工具链对照，换为 `original` 验证锁定组。测试只在本地临时站点生效，不接受页面参数控制更换。普通 `test:stability` 保持默认路径，指定 `-- --wasm=64` 时另设 `ICP_STABLE_STOP=confirmed`，选择 `ICP_STABLE_MODE=webcodecs` 和 `ICP_STABLE_CLOCK=aligned`，或选 `wasm` 和 `off`。结果中的 `files` 为锁定参考，`workerFiles` 为本次实际加载的两项摘要，`rows[].linear` 为每路当时的容量和解码档位。执行完关闭测试服务即可撤回。

#### RTP 组帧候选

在已有工具、旧库和原 64/512 对照的基础上，执行 `npm run build:wasm -- --rtp`，再用 `npm run verify:wasm -- --rtp` 核验。只在本次临时编译目录里将旧裸指针队列换为 [RtpFrame](../ICP-React/src/sdk/wasm/rtp-frame.h)。构建前核对旧翻译单元摘要，装配时要求起止片段唯一。原 JS 入口、统计、音频、视频分流和编解码器保持原实现。原两组仅改变初始页数的复编对照继续单独保存。

新组初始 64 MiB，上限 2 GiB。只在 `.cache/wasm-rtp-23bf8c10/rtp` 读取通过 [workerSignatures](../ICP-React/build/wasm-pair.ts) 校验的 `sdk.js` 和 `sdk.wasm`。旧 64 与新 RTP 组的 WASM 导入导出表相同，但胶水中 FFmpeg 静态表地址已变化，必须成对使用。用 `npm run test:wasm -- --wasm=rtp` 做同编译器的对照。然后将下方六文件命令中的 `--wasm=64` 换成 `--wasm=rtp`，同时带采集与转移的预览端口为 4238，校时为 4248。退回 `--wasm=64` 可单独撤销组帧变更。

#### 十六路组合压测

**独立 SDK 的完整链测量**先构建并验证上文的独立候选与六文件工作台组合，再执行 `npm run test:wall16 -- --sdk`。启动器逐个比较六份文件内容。空白宿主中的 `test:sdk` 只测 16 路显示，此处则使用模拟器逐档启动独立的 RTP 与解码线程。目标机标称 32 GB，启动前仍需至少 10240 MiB 系统提交余量，同时检查物理可用量。严禁用提前退出或短测报告记为通过。

**单组长稳**使用 `npm run test:wall16 -- --sdk --soak=chromium-1080`。可选 `chromium-720`、`firefox-720` 或 `firefox-1080`。低档预热后只对所选浏览器和分辨率的 16 路运行一次 28800 秒，停后观察 60 秒，测试期限 9 小时。关闭 Playwright 轨迹，每秒读取状态，末档播放时内存中滚动保留最后心跳，约每分钟保存一次截面，异常时尽力落盘。报告审核同时检查时长、采样、每路绘制、帧归还和线程退出。断电可能丢失最后一次写盘后的记录。

目标工作站标称 32 GB。以下为 Windows 本地合成测试，不连接正式设备。先按上节准备完整组合。两浏览器与分辨率串行，保证不叠加压力。测试只改变模拟器的分辨率、送包时钟和二次终止兜底，不向候选媒体文件注入替换代码。

**固定测试**先在 `ICP-React` 完成 `npm run build` 与复编缓存校验，按下面命令构建和校验六文件组合。之后只需 `npm run test:wall16`。需要对照时先构建 `npm run build:bridge -- --capture --transfer --wasm=64`，执行 `npm run test:wall16 -- --wasm=64`。两组按相同机器与负载交错运行。

[整组入口](../ICP-React/build/wall16.ts)检查整机余量，串行执行 Chromium 和 Firefox 的 720p、1080p，分别按 1、2、4、9、16 路递增。前四档各播放 10 秒，16 路重复三轮，每轮 60 秒并停后观察 30 秒。固定组忽略手工分档参数，每次写入新建的 `dist/reports/wall16-随机编号/`。其中 `summary.json` 记录物理内存、预检、六文件摘要及逐轮结果。退出码 0 表示四组都完成了测量，仍须查看最慢一路、最长间隔、停顿和回落。2 表示余量不足或采样不完整，1 表示校验、运行或断言出错。测试不修改物理内存、页面文件或浏览器配置。

**手工分档**需要调整末档时长或对照编号时使用以下命令。该入口不做整组预检，各档启动前和运行中仍有资源保护。

```powershell
npm run build:bridge -- --capture --transfer --wasm=rtp
npm run verify:bridge -- --capture --transfer --wasm=rtp
$env:ICP_LADDER_MAX = '16'
$env:ICP_LADDER_LAST_SECONDS = '60'
$env:ICP_LADDER_ROUNDS = '3'
$env:ICP_LADDER_COOL_SECONDS = '30'
$env:ICP_LADDER_RUN = '16'
foreach ($engine in @('chrome', 'firefox')) {
  $env:ICP_BROWSER = $engine
  npm run test:bridge-ladder -- --capture --transfer --wasm=rtp --output="dist/reports/wall16-$engine/playwright"
  if ($LASTEXITCODE -ne 0) { break }
}
Remove-Item Env:ICP_BROWSER, Env:ICP_LADDER_MAX, Env:ICP_LADDER_LAST_SECONDS, Env:ICP_LADDER_ROUNDS
Remove-Item Env:ICP_LADDER_COOL_SECONDS, Env:ICP_LADDER_RUN
```

默认分档 1、2、4、9、16，最高档重复次数 1 至 10，末档单轮最多 300 秒。查看 `dist/reports/ladder-*-bridge-*.json` 的 `summary`、`rows[].status`、`reason`、每路 `rates.streams`、`returned`、`targets` 与 `samples`。必须有预定轮数的完整 16 路，保护性中止会标记跳过，不能仅依赖返回码。Chromium 还记录此浏览器进程的私有提交和工作集，Firefox 不填不可得的进程值。按不同组选择独立的实验编号，避免覆盖同一条件的报告。对照 `--wasm=64` 要先构建对应组合。

16 路同时建链时，解码 Worker 初始线性内存合计从 8 GiB 变成 1 GiB，未含页面模块和浏览器其他分配。按 [memoryBlock](../ICP-React/tests/e2e/ladder-memory.ts) 保留 3072 MiB 运行底线、1024 MiB 合成源预算和每路 320 MiB 额外空间，64 MiB 档启动前至少要有 10240 MiB **可提交余量**及 5376 MiB **可用物理内存**。这两者与标称内存不同。停流后保持观察，不用强制 GC 或刷新页面掩盖残留。

#### 六文件组合与回退

组合内的 [WebCodecs 软件输出](../ICP-React/build/software-frame.ts)继续使用原 112、115 和 130。两种表面格式与持有者见[软件解码恢复](video-monitor.md#26-解码器仍在出帧为什么画面会定住)。组合若只带 `--capture` 或 `--transfer`，仍然保留原单线程 WASM，`--capture` 还在明确停麦时清除不足 160 个样本的旧尾部。未开启采集项时，原件保留旧的尾包行为。

通过 `verify:wasm` 后，可显式选择一对复编文件加入多窗口候选。以下五项必须传相同参数。当前程序集只在 `dist/experiments/media-*/` 写出 6 份变更文件和 `media.json`，其余路径由已校验的常规站点提供。预览仅监听本机，不能把此目录单独当作交付包。

```powershell
npm run build:bridge -- --capture --transfer --wasm=64
npm run verify:bridge -- --capture --transfer --wasm=64
npm run test:bridge -- --capture --transfer --wasm=64
npm run test:bridge-ui -- --capture --transfer --wasm=64
npm run preview:bridge -- --capture --transfer --wasm=64
```

在同样参数下，`--wasm=512` 为同源复编对照。带两项保护时，复编 64、复编 512 和不带复编的端口依次为 4218、4198 和 4178，选 `--aligned` 再加 10。缺产物时拒绝启动。去掉 `--wasm=64` 并重新构建、核验、重开页面，回到使用原件编解码器的四文件组。关闭组合预览，使用 `npm run preview` 回到整套锁定站点。以上均不改上级路径、正式包、MSP、插件与两套 UMP。

`npm run test:retire` 为停止诊断，`ICP_IDLE_STOP` 可选 `direct`（组合当前行为）、`confirm` 或 `close`。默认复测 `direct`，后两项用于复现 Firefox 在早挂断后仍可见不可响应线程的情况。试验仅在本地重写测试响应，不在交付路径注入。每组用 `ICP_IDLE_ROUNDS` 指定 8 到 500 次，默认 80。断言失败要保留报告和轨迹，不得通过延长超时、关闭页面或删除退出检查掩盖问题。

## 二、输出目录和不可变规则

```text
dist/
├─ demo-react/                       可独立部署的新调试站点
│  ├─ index.html                      入口选择
│  ├─ ui/                             仅新页面的 JS、CSS 等，可使用内容 hash
│  ├─ assets/audio/                   新调试站点的提示音，保持原相对层级
│  ├─ mock/data/                      离线样例和接口目录，只提供脱敏 JSON
│  ├─ sdk/multi/
│  │  ├─ index.html                   React 多窗口调试页
│  │  ├─ mock-monitor.html            旧样本自带的本地媒体对照入口
│  │  └─ js/                          sdk-multi 运行子集，原名原内容
│  └─ ump/standalone/
│     ├─ index.html                   React UMP 调试页
│     ├─ css/                         对应 UMP 样式
│     └─ js/                          ump-standalone 运行子集，原名原内容
├─ legacy/                            仅在独立清单和原包核验成功后暂存
├─ experiments/                       独立免插件候选与专用清单，禁止当作旧交付包
└─ reports/                           文件差异、测试、版本与性能记录
```

- `demo-react/` 作为一个站点部署。按实施阶段开放入口。只构建 React 代码与新资源，旧运行文件由清单逐字节复制，不经过 Vite 转译、依赖预构建、压缩、换行转换或文件名改写。开发服务器也按清单直接提供原字节。
- `legacy/` 只作为本地暂存目录，绝不加进压缩包路径。保留旧交付物原本的文件名、大小写、层级、空目录要求、入口、脚本类型、顺序、样式和相对引用。旧 Demo 的 `index.html`、`mock-monitor.html`、`stress.html`、`ump/` 等保持原位，具体交付集合以真实样本为准。
- 原脚本出现的 `JS_DEV.zip` 作为待核对归档名。未取得实际包之前不推断 ZIP 顶层是否含 `JS_DEV/`、是否包含单窗口或嵌套 UMP。若上级校验整包哈希，直接保留原归档。重新压缩即使文件相同也可能改变 ZIP 字节。
- 新页面、React 运行库、诊断入口、报告、开发用 source map、测试数据、临时 ZIP、编译工具、日志及本机配置不追加到旧包。按允许清单组装，避免递归打包整个 `JS_DEV/`。若原包自带某个同名文件，以核准清单为准。
- 任何构建只操作本次专属输出区，失败时保留上一份可用结果。Vite 清空范围限定在自身临时输出目录。禁止修改 `JS_DEV/`、原样本及备份。各组合全量校验通过后再整体切换，固定文件名采用一致的缓存更新策略，防止页面与旧 Worker 混载。

## 三、资源解析与加载

### 运行文件的相对关系

| 相对于当前页面或模块的位置 | 加载要求 |
| --- | --- |
| `./js/huaweiSDK/ICPSDK_ALL.js` | 经典脚本，保留原全局对象、构造函数和方法 |
| `./js/huaweiSDK/worker.js` | 多窗口页面用[经典 SharedWorker](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L740)创建。保持文档相对 URL 稳定 |
| `./js/msp-plugin.js`、`./js/amrnb.min.js` | 播放器是 ES 模块，AMR 按原入口加载。UMP 从自身脚本目录[动态导入 ../msp-plugin.js](../eSDK_JS/JS_DEV/ump/js/huaweiSDK/UMP_JS_SDK.js#L1084) |
| `./js/worker/rtp.handle.worker.js`、`./js/worker/video.play.worker.js` | 前者为经典 Worker，后者为模块 Worker。[创建位置](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L5324)按文档地址解析 |
| `js/worker/constants.js`、`js/worker/webcodecs.js`、`js/worker/wasm/{sdk.js,sdk.wasm}` | 保持配套文件及模块相对路径。解码 Worker 从所在目录导入模块，胶水脚本以自身 URL 定位 `sdk.wasm` |
| `js/worker/multi_thread_wasm/{sdk.js,sdk.wasm}` | 原样保留已有多线程资源与随附说明。是否启用按原逻辑或独立实验确定，不能自动替换单线程路径 |
| `../../assets/audio/` | [赋给 audioElement.src 的路径](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L6466)按文档基准 URL 解析。验证 `cn/`、`en/`、`In.wav`、`ringback.wav` 与 `note.wav` |

新站点特意将两个页面放在根目录下两级。例如 `/icp-demo/sdk/multi/index.html` 访问 `./js/huaweiSDK/worker.js` 时应落到 `/icp-demo/sdk/multi/js/huaweiSDK/worker.js`，访问 `../../assets/audio/In.wav` 应落到 `/icp-demo/assets/audio/In.wav`。页内用标签切换，不设置改变解析基准的 `<base>`。现有独立 UMP 样本中未见同级音频目录，新站点用多窗口提示音作为额外站点资源，已校验相对路径，仍需核对 UMP 语言和实际播放效果，不能回写旧包。

### 分入口装配

1. **多窗口 SDK。** 以[原 HTML](../eSDK_JS/JS_DEV/Multi-Window/html/index.html#L317)为加载顺序依据。核对 jQuery、语言配置、AMR、`yuv-render/msp-yuv-player.umd.js`、`yuv-render/demo.js` 和 SDK 的依赖。原模块提供 `MspPlayer`、`VideoCapture`、`loadWasm`，按原路径检查 `MSP_GLOBAL_WASM_INSTANCE` 就绪，不能只凭脚本标签顺序判断异步模块已完成。
2. **原 Demo 的隐式依赖。** 当启用 `isDemo` 或 `isOpenEventHandle` 时，逐项核对 `registerEvent`、`Config.i18n`、`#log-area`、`#logined-user`、`yuv-player-00…`、`CREATE_PLAYER_DEMO` 等。新页只启用可配套的选项，缺失依赖明确提示，避免同时运行两套页面启动逻辑。旧页面的模板、数据集、参数、事件和检查脚本保持原样。
3. **独立 UMP。** 按[独立 UMP 页](../eSDK_JS/JS_DEV/ump/index.html#L1059)保留样式与经典脚本相对次序，涉及 `css/ump-demo.css`、`js/huaweiSDK/UMP_JS_SDK.css`、`ICPSDK_ALL.js`、`yuv-player.js`、`UMP_JS_SDK.js`、`jquery.min.js`、`sha256.min.js`、`lang.js`、`i18n-handler.js`。准备 `#ump-demo-version`、`#langSelect` 和业务容器。保留 `pendingLoginData` 时序、`UMPSDK`、`ICPUISDK` 及 `ump.metting` 原拼写。
4. **DOM 和样式。** SDK/UMP 所需静态节点可放在 React 根节点外，播放区只让 React 管外层稳定空容器。SDK 创建的子节点和弹层由其自行管理。验证全屏、焦点、语言切换、遮挡及销毁后重新进入，禁止全局样式覆盖旧组件。
5. **静态服务。** 同时验证站点根路径与带子路径部署。缺失脚本返回明确的 HTTP 错误，不能回退成首页 HTML。检查 JS 模块 MIME、`application/wasm`、同源 Worker、HTTPS 或可信本地上下文、权限拒绝及设备不可用。多线程实验单独验证 `crossOriginIsolated`、COOP/COEP 与上级嵌入影响，不改现有站点全局响应头。

## 四、命令与构建流程

下表对应 [package.json](../ICP-React/package.json)。日常开发、测试和构建默认不接入业务服务器或 MSP，不下载发布配置，不上传产物。真机页由调试者主动操作，原 Worker 的 `serverLogger` 会尝试把包含登录参数的内容发往内置日志服务，使用前应核实环境和日志去向。新工作台的脱敏范围仅限自身记录。

| 命令 | 范围 | 验收结果 |
| --- | --- | --- |
| `npm run dev` | 启动 Vite 多页 Demo，默认模拟调试，真实环境单独选择 | 不修改旧目录。新页面重载后可重新进入 |
| `npm run check` | 新代码类型、ESLint、格式检查及 Vitest | 失败返回非零状态，不自动改文件 |
| `npm run verify:runtime` | 逐入口核对 81 个原运行文件和 10 份脱敏数据 | 文件缺失、字节或摘要不同即失败 |
| `npm run verify:original` | 只读还原索引和同级 `eSDK_JS/`，另复核 100 项样本 | 检出缺失、多出、改动及空目录变化，须具有本机的完整备份 |
| `npm run prepare:runtime` | 从同级还原目录按清单补充缺失的配套运行文件 | 先比较原件，遇到已存在且内容不同的副本时报错保留 |
| `npm run build` | 默认等同 `npm run build:demo`，只构建已选的新页面，复制对应原运行文件并复核 | 生成 `dist/demo-react/`，不产生旧包 |
| `npm run verify:demo` | 对照 `dist/reports/demo-files.json` 整站复核，再独立比对锁定资源 | UI 文件增删或字节改变也会失败。回执用于复核本次构建，不用于证明线上来源 |
| `npm run preview` | 本地只读预览，默认 `127.0.0.1:4173` | 设置 `ICP_BASE=/icp-demo/` 可复核子路径部署 |
| `npm run test:dev`、`npm run test:e2e` | 分别测试 Vite 根路径和静态站点子路径、模拟事件和多标签 | 浏览器断言通过，失败截图和轨迹在 `dist/reports/playwright/`。真实设备和 MSP 另列结果 |
| `npm run stage:legacy` | 仅根据已确认的交付清单，在隔离目录还原原包结构 | 缺正式样本或来源不全时明确失败，禁止以调试样本代替 |
| `npm run verify:legacy` | 与独立基线比较目录、名称、类型和完整摘要 | 首处差异以非零状态退出，加载关系及契约另做接入回归 |
| `npm run test:media` | 运行固定输入的模拟监控对照，记录环境、路数和采样时长 | 按入口、版本和实验条件分别输出统计，缺少实测项保留为空 |
| `npm run test:calls` | 原版与临时实验对照首帧前挂断、待绘帧释放、反复开停和同号复用 | `pending-*.json`、`calls-*.json` 区分首次本地释放与测试兜底。实验在页面实例和指定脚本响应内生效 |
| `npm run test:ladder` | 按 1、2、4、9、16、24、36 路逐档测合成视频。默认上限 9 | `ladder-*.json` 分浏览器、尺寸、路径与时钟保存。启动预算不足的档标为 blocked，已启动但异常的档标为 failed。临时响应须先匹配运行锁和注入位置，不进入构建清单 |
| `npm run test:compare` | 分开比较双路禁绘和单路 WASM 独占像素副本转移 | 实验只存在于临时测试文档与专用 Worker，分别生成 `render.json`、`transfer.json` |
| `npm run test:flow`、`npm run test:cycles`、`npm run test:stability` | 慢消费、重复启停、连续播放和回落 | 实验与日常检查分开，JSON 报告仅保存在本机 |
| `npm run test:all` | 顺序运行检查、构建、整站校验、打包浏览器用例、媒体冒烟 | 不运行真机联调、长时间实验或旧包暂存 |

### 原件暂存的输入

在独立位置准备已确认的原交付目录和清单。清单是 UTF-8 JSON，`kind` 固定为 `icp-legacy-v1`，`baseline` 是实际版本标识，`files` 数组列出每一个目录和文件。每行 `name` 相对包根，使用 `/` 分隔且保留大小写。目录的 `sha256` 填 `null`，文件填 64 位小写十六进制完整摘要。原 ZIP 需要整包保留时，将 ZIP 作为唯一文件登记，不做解压再压缩。

```powershell
# 两个变量均需指向实际核验过的文件或目录，根目录本身不写入清单。
npm run stage:legacy -- --source "$env:ICP_LEGACY_SOURCE" --manifest "$env:ICP_LEGACY_MANIFEST"
npm run verify:legacy -- --manifest "$env:ICP_LEGACY_MANIFEST"
```

命令只检查字节和目录一致性，无法判定清单由谁核准。既有 `dist/legacy/` 只重验，不覆盖。当前测试使用合成文件，未生成真实旧包。

首期复用现成运行文件。以后需要从源码重建时，分别提供 SDK 页端、共享线程、UMP、播放器与 WASM 的独立构建目标。每个目标明确输入及顺序、工具链版本、编译参数、产物路径和验证样例，单独输出后再装配。单窗口 `ICPSDK.js` 的组合与多窗口 `JSSDK_interface`、`ICPSDK_Worker.js` 和 `ICPSDK_UMP.js` 的组合分开验证。不得用通配符将临时产物再次拼入源码。

[build.bat](../eSDK_JS/JS_SDK/build.bat#L38) 含删除、打包和上传，[build_ump.bat](../eSDK_JS/JS_SDK/build_ump.bat) 会重新装配已有 Demo 目录。两份 Shell 脚本也存在拼接和复制差异。禁止把这些发布脚本挂到 `install`、`dev`、`check` 或 `build`。播放器临时构建环境与 WASM 外部依赖需要单独复原，包含 Emscripten、FFmpeg 等的版本、编译参数和许可核对。首期不重新编译。

## 五、验收与回退

### 根据变更范围选择验收

| 变更类型 | 必须满足 | 失败怎么处理 |
| --- | --- | --- |
| 新 React Demo | 原文件全量摘要不变，新站点运行子集与来源逐字节相同。入口可用，旧上级无须改动 | 撤下新站点，原 Demo 继续使用 |
| 旧包原样交付 | 真实样本已确认。文件名、路径、加载顺序、内容、归档结构及上级要求全部满足 | 保留原包，不用推断出的包上线 |
| 获准的 SDK 或媒体内部更新 | 明确允许改变内容的文件与原因。其余摘要相同，对外协议、行为、路径、错误和回调仍需回归 | 回退整套匹配的页面、SDK、Worker、播放器和 WASM，避免混用 |
| 性能实验 | 固定输入与设备，单变量比较，功能和稳定性通过，在目标指标上能复测收益 | 保留基线和实验报告，不进入旧交付清单 |

### 最小回归清单

- **上级接入。** 用原 HTML 及脱敏后的上级最小示例加载全局对象。逐项对照构造方式、`window.cloudICP`、方法参数、同步返回、回调次数与时机、事件路由、DOM 容器、样式和 UMP 历史名称。上级不导入 React。
- **服务器与 MSP 双向数据。** 对照原 HTTP 方法、URL、请求头、字段类型与省略规则、WebSocket 命令、二进制格式、顺序、超时、重试、失败码和返回事件。保留 `type`、`operateId`、`tabPageId`、`value`、`funcId` 的含义与对应关系。动态 ID 按映射校验，不能删掉字段后只比较剩余内容。
- **四种模式。** 单窗口按 `window`、`wssflow`、`explore_one`，多窗口按 `window`、`wssflow`、`explore_more` 分别验证。独立 UMP 优先核对原页面提供的 `wssflow` 和 `explore_more`。每种模式记录可用环境、已测路径和未覆盖项，不向其他入口推定支持范围。
- **多标签。** 验证主页面登录、次页面继承、非主页面操作限制、目标事件分发、关闭主页面后的移交、重进与最后一个窗口退出。确认一个组件取消订阅不会导致另一个组件失去事件。
- **监控。** 成功、同步拒绝、重复目标、重复容器、断流、重连、切换、未出首帧即关闭、释放后重开、双路互不干扰。至少能区分回执、接通、媒体和绘制，无法直接观察的阶段保留未知。
- **日志与诊断。** 新 Demo 的日志按条数和总大小双重限制，高频媒体只留摘要。账号、设备标识、地址和鉴权数据在展示与导出前按字段处理。原运行时可能自行写控制台，导出不得收集未审核的原始控制台、媒体、配置或网络记录。
- **升级与回退。** 模拟老标签未关闭、浏览器缓存命中和新旧版本并存。验证新页面使用同一套文件，记录仍在运行的 SharedWorker 何时退出。回退时按原会话生命周期结束并重新打开相关页面，不能只替换某一个 `worker.js`。

每份报告附样本标识、完整文件摘要、工具和浏览器版本、操作与预期、实际记录、差异及未测原因。静态检查、模拟复现、浏览器测试、真机联调与正式包验证分栏记录。媒体指标和采样方法见[视频与内存优化顺序](architecture.md#五视频与内存优化顺序)。
