# 旧工程更新与 React 对照

## 第一阶段源码同步

2026-12-22。当前基线 `f452c4a6a825de2708dd26dd25b78621604b5fa5`。[有序清单](../ICP-React/build/integrated/source-lock.json) SHA-256 为 `4d64235a68ed9a7319e097931c7f069544babe2074924ce82d79918527f7f36b`。从旧 Git 提交和工作副本交叉核验 39 项，当前差异 0 项。此版本与下方 `687af2e` 的 100 项 Demo 文件对照、运行锁 `aa38235` 分属不同来源。`strings_src.properties.xls` 缺新版原件，原有中英文资源保持原样。

| 日常问题 | 维护方式 |
| --- | --- |
| 只改免插件音视频 | 在 `ICP-React/src/sdk/noplugin/` 改源码，按[组合构建](build-contract.md#第一阶段组合构建)出整套 SDK。无需改 `eSDK_JS` 或导入旧免插件实现 |
| 插件模式、公共 API 或共享线程升级 | 在旧工程按原流程维护和提交，原打包方式不变。新工程只引入审阅过的源码快照，重新构建两种模式共同使用的多窗口目录 |
| 旧工程也修了免插件问题 | 16 份 `reference` 仅作查差依据。把适用逻辑和回归用例移植到自有源码，不能覆盖编译结果。混合工具文件还需逐个检查后半段 26 个方法 |
| 仅收到整包 | 单独保留版本、文件清单和哈希，索取匹配的源码版本再比对。不能用聚合的 `worker.js`、`ICPSDK_ALL.js`、`msp-plugin.js` 代替源码，也不将安装版 MSP 写进本工程 |
| 页端或者解码器原生模块升级 | 旧页端胶水和二进制变化会阻止组合构建。根据[两套编解码供件](build-contract.md#两套编解码供件)核对页端 `page64` 与线程 `rtp`，分别检查导出、回环和内存。单线程 RTP 还要核对 `rtp-frame.h`、原生复编记录与 [wasm-pair.ts](../ICP-React/build/wasm-pair.ts)。更换一端后不能沿用旧测试结论 |

### 后续引入旧工程新版本

1. 在 `ICP-React` 下运行 `npm run diff:legacy-source`。默认只读同级 `eSDK_JS` 最近一次修改所在提交。也可显式给出本地目录与 40 位提交号。首次比对发现已知文件内容变化时打印路径、用途、短摘要、整张清单的 SHA-256 并返回 2。输入不符、未分类文件或转发边界漂移时中止。遇到新模块时先补分类和验证。
2. 对照新旧提交逐项审阅真实业务。重点核对脚本顺序、参数类型和省略规则、主从页登录、一次与持续回调、插件命令、免插件收包和停止时序。`JS_SDK/JSSDK_interface/ICPSDK_Noplugin_Util.js` 通过语法树核准 58 个方法归属及顺序。前 32 个公共转发保留 30 个，26、27 号麦克风控制由 [volume.js](../ICP-React/src/sdk/noplugin/page/volume.js) 提供同签名实现。第 33 个 `startMedia` 即使挂在公共工具原型上，也由新媒体实现提供。

   2026-12-31 对照的发布分支只提供了变更说明，详见[核对范围](validation.md#上级联调与旧版同步)。组合构建读取旧快照后仅在内存中适配 1012 放权取号。导入器接受新快照前也会检查原语句。若上游已有 `pttIdleCid` 或消息结构变化，请先核对页端和组呼事件，再决定是否去掉[旧版适配](../ICP-React/build/integrated/ptt-idle.ts)。
3. 只有决定采用本次差异后，才在同一目录与同一版上执行导入。下例中的 `$revision`、`$reviewedDigest` 分别代表已复核的完整提交号、上一步打印的 64 位清单摘要。不要把导入放进日常构建或自动接受任意最新版本。

```powershell
npm run diff:legacy-source -- --from ../eSDK_JS --revision $revision
# 审阅通过后再执行下一行
npm run diff:legacy-source -- --from ../eSDK_JS --revision $revision --accept $reviewedDigest
```

4. [导入器](../ICP-React/build/integrated/import.ts) 对照旧树提交逐字节写入 `vendor/legacy-source/<revision>/`，保留已有版本。核验完成后切换 `source-lock.json`。不写旧工程、`src/`、`runtime-lock.json` 和 `dist/`。快照按原始字节提交，禁止用格式化工具改写。
5. 从新快照构建、验证整套输出，分别复测旧入口、登录、插件模拟、免插件、静态资源路径和结束后的资源回落。任何接口差异需独立确认。回退时选择原已验证清单和对应源码重建，或直接使用留存的整套运行目录。

## 2026-12-21 补齐多窗口兼容基线

按本次限定范围，`755cad1 → f452c4a` 只在 `eSDK_JS/` 更新下表前六个文件。依据为本地 `_baseline-sync/_baseline-sync/README.md` 第 1 节（SHA-256 前 12 位 `8e3257217e8f`）。四份脚本的 38 个差异块都能唯一定位，另核对了一处 WASM 加载函数。差异包没有外仓完整源码，不能由此推定某个外仓提交或正式包已经上线。未执行整树同步、镜像或发布脚本。

| 文件（相对旧工程） | 补前 → 补后 SHA-256 前 12 位 | 合并取舍 |
| --- | --- | --- |
| `JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js` | `bfc464c6b802 → 7e30995f4c50` | 收 132，按通道画图。复用 YUV 顶点，单独绑定帧纹理，围绕纹理中心旋转。多个窗口借用完才关闭同一帧。 |
| `JS_SDK/NoPlugin/install/worker/video.play.worker.js` | `5d0dff6460d2 → 5b85caa550bf` | 初始化成功、重建恢复和降档时通知页面。132 只表示档位，材料未提供 133 或软解限帧实现。 |
| `WEB_PLAYER/jssdk_media_wasm-player/lib/player/video-player.js` | `68e66a855904 → 85141306b33e` | GL 窗口模式、隐藏尺寸保护、重挂与缩放重绘。挂断取消恢复和防抖计时，只移除本播放器节点。首次创建和切扬声器都传递秒单位的 `maxDelay`。 |
| `WEB_PLAYER/jssdk_media_wasm-player/lib/wasm/sdk.js` | `3fba2762aad8 → 7bee385fe33e` | 仅按第 1.4 节修正 `isDataURI`，识别任意 `data:` 前缀。将来更新胶水源码时复核此处。外置 Worker 加载器和二进制保持原样。 |
| `JS_SDK/JSSDK_interface/ICPSDK_ALL.js` | `dc997b83d025 → 5cae62b1f381` | 在握手前接收 [共享线程已有的登录推送](../eSDK_JS/JS_SDK/ICPSDK_Worker.js#L350)。只读四个字段，不输出上下文。动态回调从 1000 开始，初始化标志先于 Demo 注册。 |
| `JS_SDK/NoPlugin/install/msp-plugin.js` | `74b16c3b9670 → dc84fa942e13` | 使用正式 `lib` 和原 Vite 5.4.10 重建，保持原文件名、CRLF 和 ES 模块导出。 |
| `JS_DEV/Multi-Window/html/js/strings_src.properties.xls` | `4920a296f015` 未变 | 新表尚未提供，保留旧表和两份语言脚本。取得原件后另比字段、翻译与生成关系。 |

**保留本地修复。** 未删除临时 iframe 回收、持续事件回调登记、单次回调五分钟兜底和媒体回调例外。第 3 节提到的另外三份本地文件原样保留，包括重连定时器、保持事件判空和释放通话后的清理。第 2 节仅行尾有差异的六份文件未改。

**以下是 12 月 21 日同步时的跟进要求。** 后续第一阶段在独立组合中匹配，默认运行锁与原候选不切换。新增测试在 [ICP-React/tests/baseline](../ICP-React/tests/baseline/verify.ts)。正常 `vendor`、运行锁和独立候选不切换。下一次评估新版本时，分三组检查锁定原件、这次补齐的分散源码和独立候选。

1. 页端和解码 Worker 需配套检查 130、131、132。锁定页面尚未发 131；新渲染逻辑须保留候选的分帧释放、取消与挂断保护。缩放要跨帧保留像素时，不能继续借用可被重写的输入。
2. 候选已有内联 WASM 的等价修复。音频已有排程和自适应追赶，另测起呼首句、暂停与设备切换后再决定如何合并，避免两处同时丢旧音频。
3. 锁定页端与共享线程都没有 `loginContext`。若要迁入，先配套核验共享线程版本、主从页登录和事件次数。外部上级样例的播放器和 Worker 相对路径与本地 Demo 不同，不能据此直接覆盖老应用。

回退时用 `755cad1` 的同组源码和播放器对照，先保留当前未提交工作。此次没有改写旧 Demo 或下游包。见[隔离重建、浏览器验证和限制](validation.md#旧工程补齐验证)。

## 2026-12-21 解码初始化期间的挂断

本轮对照 `dd5dd64`，完整候选的页端和 RTP 专用线程使用同一次停止附带的私有端口协调数据通道关闭。旧命令、101 的数据、服务器消息和解码线程均未改变。同步原件时要复核 RTP 的消息 3、11、101、降级重建与网络关闭分支。新页端与新 RTP 必须按同一构建清单验证，不能直接把两个文件中的一个放入旧版。见[复测入口](build-contract.md#视频建链与登记后失败)。

## 2026-12-21 免插件视频建链失败

同步到 `d29f597` 后本地与远端提交差为 0 / 0，`687af2e..origin/main` 的 `eSDK_JS/` 无新增差异。核对 100 个上游样本，保留下方登记的 5 项差异。此次仅在 .090 隔离候选增加建链失败回收，未复制上游文件、替换运行锁或变更业务字段。对照上一批，同组选项中仅页端 `ICPSDK_ALL.js` 内容改变，未启用 `--flow` 的采集对照目录摘要相同。

## 2026-12-21 软件帧绘制与调试台分区

以 `56eeaed` 为起点执行 `git fetch origin main`，本地与远端左右提交数均为 0。`git diff 687af2e..origin/main -- eSDK_JS` 为空，`npm run verify:upstream` 核对 100 个样本，仍只有下文登记的 5 项差异。旧版 Multi-Window 无新增业务需要匹配。本次修改留在独立工程和文档中，未同步覆盖还原目录、运行锁或插件。

## 2026-12-21 摄像头上行与显示诊断

从 `ae14415` 抓取 `origin` 后与 `origin/main` 同步，`687af2e..origin/main` 的 `eSDK_JS/` 仍无差异。再次核验 100 个上游样本，只有已登记的 5 项差异。无需变更业务映射或复制旧文件。隔离候选仍从同一运行锁装配。当前播放器内联二进制解码后为 12,136,094 字节，SHA-256 与多窗口原件 `worker/wasm/sdk.wasm` 一致，前 12 位 `fbbbb9ed0e3b`。两处 JS 加载器与实例各自独立，替换 Worker 的复编件不改变页端。

## 2026-12-20 等待中挂断

基于 `7274a88` 执行 `git fetch origin main`，本地与远端左右提交数均为 0。`git diff 687af2e..origin/main -- eSDK_JS` 为空，`verify:upstream` 复核 100 项，仅原登记的 5 项不同。无需新增业务或协议映射。修复只进入隔离候选，保留原快照和运行锁。当前仍缺少 `restore-eSDK_JS.txt`，没有将上游抽查当成整树原件验收。

## 2026-12-20 弱音与多窗口回归

在 `d4439ed` 执行 `git fetch origin main`，本地与远端无分叉，`git diff 687af2e..origin/main -- eSDK_JS` 仍为空。`verify:upstream` 的 100 项中仍仅有下方已登记的 5 项不同，没有需要新增匹配的业务或协议。未切换原件或更新运行锁。

## 2026-12-20 页端回收批次

`git fetch --no-tags origin main` 后核对 `66167c1`，本地与远端没有分叉。`git diff 687af2e..origin/main -- eSDK_JS` 为空，`aa38235..HEAD` 对旧 JS 工程仍是原来的 15 处变化，未发现需重新匹配的业务逻辑。保留旧运行快照、插件和 MSP，不导入上游文件。

本次工作区缺少 `restore-eSDK_JS.txt`，`npm run verify:original` 以 `ENOENT` 退出。旧树可见 1392 个文件，文件数本身无法验证全树字节。未重建备份索引。

新增独立的 `npm run verify:upstream`，在 `ICP-React/` 中执行。[脚本](../ICP-React/build/verify-upstream.ts)只读同级旧树，对照运行锁登记的 100 个非 mock 路径，多窗口 54、独立 UMP 22、内嵌 UMP 22、单窗口模板 2。95 项与初始运行锁相同，另外 5 项逐项比较 `git show 687af2e:eSDK_JS/JS_DEV/Multi-Window/html/<路径>` 的长度与完整 SHA-256。

| 已登记变化 | 对本工程的影响 |
| --- | --- |
| `index.html`、`js/script.js`、`js/datasets/video-dataset.js` | 旧页面、操作逻辑与样例，不随新 Demo 复制。业务匹配见下方历史同步记录 |
| `js/strings_zh.properties.js`、`js/strings_en.properties.js` | 同级样本有变化，独立包和 Demo 保留自己的锁定副本，不混合替换 |

因此 81 份实际保存的非 mock 输入与同级旧树仍只有两份语言文件不同。新命令不写资源、不调用旧发布脚本，未登记的旧树文件不在核对范围。运行锁或旧树更新时须逐项复核，不能用工作目录现状批量刷新预期值。

## 2026-12-19 后续同步

拉取后核对 `86dcf3c..62cf906`，变更仅在 MSP 本地证书相关的三份文件。未发现 JS、Worker、播放器、上级入口或业务数据结构变化。无需调整 React 调用、运行锁或引入证书。未读取或复制证书正文。

## 2026-12-19 免插件与播放器更新

已快进至 `687af2e`。`c5df1dc..687af2e` 有 7 个提交，改动 6 处源码或说明，新增 80 行、删除 21 行。下面的路径相对 `eSDK_JS/`。本次没有更新 `JS_DEV` 下实际加载的播放器、Worker 或 WASM，仍保留 [aa38235 的运行快照](../ICP-React/build/runtime-lock.json)。各入口的差异和后续替换条件见[重构评估复核](refactor-review.md)。

| 上游提交 | 源码行为 | React 工程处理与验收 |
| --- | --- | --- |
| `cb6109f` | [translate](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_AI.js) 独立指定 50,000 ms 请求超时 | 超时由对应 Worker 版本决定。工作台沿用 SDK 回调，不在页面新增超时或补发 |
| `627391a` | [3003/3006](../eSDK_JS/JS_SDK/JSSDK_interface/ICPSDK_Noplugin_Util.js) 未注册 `onMediaNotify` 时保护备用入口。窗口参数缺少 `videoResizeMode` 时回退全局配置 | 需要保留局部值 0，区分缺省与显式值。按已登记、未登记、不同窗口配置分别验证，不能让页面伪造回调 |
| `d6ef62e` | [WebGL 源码](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm-player/lib/utils/webgl.js) 暴露 `window.__MSP_GLRenderer`，供降级时重建 | 锁定多窗口播放器中未找到该导出。需要覆盖反复重建、丢失上下文、释放后不重建以及多路隔离 |
| `bb1bd10` | [PCMPlayer](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm-player/lib/decoder/PCMPlayer.js) 默认最大延迟 0.35 秒，统计已排程及待播量，超出时按块舍弃旧样本，增加 2 ms 淡入 | 锁定播放器未含 `maxDelay`。新调度候选用 350 ms 作为对照预算，额外限制 Web Audio 前方排程，按采样帧裁切本地播放副本。须核对原始 PCM 通知、暂停和销毁 |
| `8bb2a37`、`22ddee0` | [WASM 构建说明](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/build.sh) 提醒保留识别所有 `data:` 的手工补丁。合并后未改内存参数 | 锁定播放器内联前缀为 `data:application/wasm;base64,`，检测函数只匹配 `application/octet-stream`。先复核是否登记超长脚本 URL，注释里的内存估算不能视作本机崩溃证据 |
| `687af2e` | [RTP 线程](../eSDK_JS/JS_SDK/NoPlugin/install/worker/rtp.handle.worker.js) 音视频通道解码未就绪时，至少 12 字节且负载类型为 0、8、114 的包直接送解码端口。视频仍按原就绪条件处理 | 这样可减少初始化后集中灌入旧音频，但解码器尚未就绪时可能丢开头。单独对照纯音频 125、音视频 114 和重建期间的首包、积压与通知数量，不能把提前丢包当成已解决延迟 |

本机对还原索引逐项只读复核，1,392 个文件无缺失，15 个内容差异与 `git diff --name-only aa38235..687af2e -- eSDK_JS` 相符。严格的 `verify:original` 仍会在 `JS_DEV/Multi-Window/html/css/main.css` 失败。另以 `runtime-lock.json` 核对已保存的 81 个 vendor 原件与同级树同路径文件，多窗口 39 个中仅中英文语言文件不同，独立、内嵌 UMP 各 21 个均相同。前者包括整个备份，后者只包括登记并实际保存的运行原件。

### 2026-12-19 提前直送音频的隔离复核

复核 `687af2e` 时，只把未就绪时分派负载 0、8、114 的条件移到锁定的多窗口 RTP 线程。仍用原 .090 解码线程和 WASM。上游其它源码、实际下发包及配套版本不在本次结论内。Windows 10.0.26200 x64，i7-7700K，Chromium 159.0.8154.108 和 Firefox 162.0 无头。本机 `npm run test:audio` 各 7 项通过。用[本地首句对照](../ICP-React/tests/e2e/audio-startup.ts)搭起真实的两只 Worker 与消息端口，在内存里替代 WebSocket。

每轮先送 10 包各 20 ms 的合成语音，再启动解码，等原 11 就绪后补 2 包。每个条件分别用 PCMU、PCMA、AMR-NB 模式 7 执行首次启动和同号换解码器。三个边界通过同一端口的批次标记同步。表中是每轮各边界前同步产出的 114 累计条数，两浏览器结果相同。

| 处理条件 | 先到 10 包 | 收到 11 | 补送后 | 含义 |
| --- | ---: | ---: | ---: | --- |
| 锁定 `locked` | 0 | 0 | 12 | 要等下一包才送历史语音，短句结束时有额外等待 |
| 上游等效 `early` | 0 | 0 | 2 | 10 包均送到未初始化的解码端，在 `pushAudioRtpToWasm` 被提前返回 |
| 实验 `ready` | 0 | 10 | 12 | 当前端口就绪时走原先进先出分派，不依赖后续来包 |

每包检查 320 字节、PCM 格式、通话号及原 `pts` 值。G.711 逐采样比对，AMR 检查输入序号与非静音输出。锁定组合里的 `pts` 等于 `cid`。AMR 测试只用旧库的独立编码器生成输入，真实解码走下行 WASM。`amr.base64` 是另一条 PSTN/PLMN 语音广播文件链。两者不能混用结论。

另用[受控线程测试](../ICP-React/tests/unit/audio-startup.test.ts)核对纯音频仍走 125，音视频 102/104 保留首批 120 包门槛和同时间戳整帧交付。重复 11、换端口后旧 11、101 后迟到就绪均未在实验组重新投递旧包。这里使用合成头和受控节拍，未解码真实 H.265。

**决定保留原默认路径。** 直接采用提前直送可能截掉首句。就绪即排空可保留首句，但改变最后一包到上级的时机，还要核对上级透传和静默语义。三条件仅限测试响应，不能通过本机等待边界推定现场语音延迟。

## 2026-12-17 轮巡与共享线程

对照范围为 `89f9494..e106fe6`，共 18 个上游提交。以 Git 快进接收上游文件。开发和验证仍使用 [runtime-lock.json](../ICP-React/build/runtime-lock.json) 指定的组合，未从相邻工程重新导入。以下旧工程路径相对 `eSDK_JS/`。

## 变化清单

| 上游提交 | 核对到的行为 | 新工程对应处理 |
| --- | --- | --- |
| `15ea045`、`cba1f0b` | 多窗口 Demo 的 CSS、HTML 增加轮巡参数、独立宫格、悬浮窗和会议挂断相关处理 | [轮巡面板](../ICP-React/src/pages/workbench/components/poll-panel.tsx)和[监控墙](../ICP-React/src/pages/workbench/components/monitor-wall.tsx)各管自己的容器。真实登录参数留空，不导入任何账号或口令 |
| `9579209` | [script.js](../eSDK_JS/JS_DEV/Multi-Window/html/js/script.js) 组合监控和释放、切换面板，改用事件注册入口 | [VideoPolling](../ICP-React/src/session/video-polling.ts) 负责轮次。原适配器的 [subscribeEvents](../ICP-React/src/runtime/sdk/dispatch.ts) 已按对象注册和去重 |
| `8be255b`、`bf6ef0b`、`d4ec141` | 中英文条目和视频数据集新增 `videoPoll` 导航项 | 现有脱敏目录已有 `video.videoPoll#1`。增加中文工作台入口，保留原样例数和通用调用保护。没有新增 SDK 方法 |
| `336d914` | [SharedWorker 源文件](../eSDK_JS/JS_SDK/ICPSDK_Worker.js) 在已登录时向新端口发 `loginContext`，并去掉端口判空，主页退出改用 `this._localDeamonWs.send` | 锁定的页面与线程文件没有同步升级。保留原握手、主从移交与登录广播，禁止把上下文拷到 React、日志或存储 |
| `bf45b95` | 免插件 `buildWebsocketCon` 在缺少 `userInfo.param/ws` 时增加警告 | 本次差异不改变域名选择和报文。未把警告当作补充会话或重试的指令 |
| `2749d59` | [播放器源码](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm-player/lib/player/video-player.js) 的 `changeVideResolution` 在悬浮窗内改外窗并限制在视口内，画布用 CSS 跟随，尺寸观察延迟 200 ms | React 离线画布原已由 CSS 跟随容器。保留原播放器和普通容器。源码 `#destroyRender` 断开观察器，但未见撤销已排队的防抖任务，`handleResize` 有空画布保护。重建播放器包前仍需验证连续缩放中停止、重开和多实例隔离 |
| `ab19ab6`、`4cc16d6`、`fba5221`、`abfc972`、`7ad63ad`、`7791592`、`3886c5e`、`88b0aee`、`e106fe6` | MSP 三套目录新增 9 个证书相关文件 | 无 React 运行依赖，不复制到站点、测试、日志或本次开发提交。上游出现密钥文件，应由维护方核实用途和轮换需要 |

## 轮巡的调用边界

多窗口 [HTML](../eSDK_JS/JS_DEV/Multi-Window/html/index.html) 实际加载同目录的 `js/huaweiSDK/ICPSDK_ALL.js`、`js/msp-plugin.js` 和 `js/script.js`，SDK 使用 `js/huaweiSDK/worker.js`。本轮只改了 Demo 及部分分散源码，未改这三个运行文件。不能根据源码更新推断已交付的脚本变化。

1. 选择 SDK 的 `explore_more`。默认 16 路、60 秒、1080P。支持 1 至 16 个唯一 ISDN、最短 5 秒、720P 和 D1。切换路数重置间隔。使用 `pollCell1` 至 `pollCell16`，普通四画面仍为 `playerDiv1` 至 `playerDiv4`。
2. 每隔 1 秒调用一次 `video.monitorVideo`，每次创建独立对象。沿用旧面板的 `monitorParam`，其中窗口选项 `mode` 为字符串 `wssflow`，`videoResizeMode` 为数字 0。全局仍是免插件模式。服务器请求由原 Worker 构造，操作 301 未改。
3. **同号保护有意保留。** 旧面板传 `runPolling: true`。锁定 [worker.js](../ICP-React/vendor/sdk/js/huaweiSDK/worker.js#L25149) 早已有此分支，`createNewCopyMonitor` 按主叫和目标查找，未用发起标签过滤。已接通时可先释放他页的同号流并回成功。React 轮巡省略此可选字段，保留普通多窗口重复目标的 `-5`，同页已知冲突在启动前提示。手工 JSON、原 SDK 和上级应用不变。
4. 末路下发后最多等 8 秒回执。每轮播放倒计时结束，按本轮页面操作号取出仍活动的通话，交给 `PageSession.stop`。缺少 `cid` 时等本路进度补发。释放回执不能代替结束事件。最多等 3 秒释放事件，之后每 300 ms 只读检查映射和挂载点，最多 6 秒。离线共享线程在派发释放事件前已删除该通话。
5. 旧面板超过等待上限仍会重开。React 在未确认时暂停重开，显示“复查释放”。原请求在途不会重发，明确拒绝后可重试。用户停止立即撤销未启动项，释放中停止只取消下一轮。切面板保留活动容器。离页、登出清掉调度，原生命周期负责端口和媒体回收。避免反复扫描新页面或其他窗口的通话号。

## 暂不迁入的行为

- 旧悬浮窗在退会回执为 `-5` 且有会议号时尝试 `endConf`。锁定 Worker 的 `exitVideoConf` 确有主席不可直接离会的拒绝分支。结束全会影响所有成员，工作台的单路退会仍只发 `exitVideoConf`，保留显式结束全会的独立调用。需分主席、普通成员、振铃和会议号已变更场景验收。
- `changeMdcAddress` 中的 `CHANGEMDCIP` 传入请求类型、枚举和参数，现有 `dispatch.event.register` 接收事件配置对象。不能据此认定修改地址成功。保持原接口和消息路径，待配套版本验证。
- 新 Worker 源码对缺失端口直接投递，普通函数调用的 `this` 也未必拥有本地守护连接。异常可能中断后续清理，属于静态风险。待有配套打包文件再覆盖失效端口、主窗口退出、晚加入页面的登录态和媒体建链。此次未执行发布脚本。

## 校验与回退

按原始索引只读遍历 1392 个文件，9 个内容差异与 Git 中旧 JS 工程的变化一致，无缺失。严格 `npm run verify:original` 会在 `JS_DEV/Multi-Window/html/css/main.css` 首次不一致时报错。不要改备份、清单、锁或还原树来掩盖差异。开发站点用 `npm run check`、`npm run build` 和 `npm run verify:demo` 独立核对，详见[验证记录](validation.md)。

回退新工作台时使用上一个 React 站点整套文件。上游源码、旧应用、三套不同运行材料和 MSP 目录不随新站点回退。
