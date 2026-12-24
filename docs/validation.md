# ICP React 验证记录

2026-12-24 · 本地还原样本 · [交接与计划](handoff.md) · [使用说明](../ICP-React/README.md) · [构建与交付规范](build-contract.md) · [视频学习笔记](video-monitor.md)

**已在本机复现多处停流时序问题，尚未定位现场崩溃根因。** 已验证离线登录、查询、监控、视频电话、入会、提前释放和重开。原版页端、Worker 传输与媒体分开验证。多窗口候选仅在隔离站点和本地空白宿主使用，轻量组帧等单项对照只在独立 Playwright 响应中生效，未接生产服务器、真实 MSP、摄像头或上级应用，未发布旧包。

## 本轮音视频验收

### 设备枚举与监控控制回归

2026-12-24 · 多窗口 SDK `026.100.090` · [第四批处理范围](stage-one-review.md#第四批设备枚举与监控控制) · [通话与播放器](video-monitor.md#82-为什么有通话号却不能暂停)

**第四批本地候选 `integrated-a09db33244f335abf231`。** 在前三批源码 `41379f0` 推送并核实远端后开始处理 P2-2、P2-3。本机 Windows 10.0.26200 x64，i7-7700K，16,347 MiB，Node v26.8.1、npm 11.19.0、Playwright 1.66.0。只用本地空白上级页、合成媒体、设备替身和离线业务端口。

**问题与复现**

| 入口 | 修复前的可观察结果 | 本次验证 |
| --- | --- | --- |
| 901 查询和 39 号事件 | 外部提供者拒绝时无结果事件。第三批 Chrome 空白页中，内置设备枚举被拒绝后仍收到 `'0'`。 | [设备查询](../ICP-React/tests/e2e/sdk-device-query.ts)从 1001 注册消息取得事件键。三次独立受理均为 `'0'`，三次结果依次为 `'-1'`、`'0'`、`'0'`，对应拒绝枚举、真实空列表、合成麦克风。仅拒绝录音授权仍可继续枚举。 |
| 登录内部刷新与旧通知 | 枚举或能力拒绝可中断刷新。连续失败时旧权限查询可把新状态从拒绝改成已授权，旧拒绝还会再次申请录音。缺少旧通知方法时出现未处理的拒绝。 | [设备和权限单测](../ICP-React/tests/unit/integrated-devices.test.ts)检查旧请求成功、拒绝、探测晚到、监听替换和倒序结果。临时音轨照常归还。浏览器中第一次失败只申请并归还一条合成音轨，下一轮恢复后取得 960×540、25 帧/秒能力上限。旧 131077 有接收方法时只调用一次，无接收方法时只记诊断。 |
| 暂停和恢复 | 页端分片有媒体项但无播放器时两个操作均无回调。实际多窗口组合在调用 `LogInputParam` 时还会同步抛错。 | [真实监控夹具](../ICP-React/tests/e2e/sdk-monitor.ts)等待合成 H.264 解码输出，再按原号 `'42'` 暂停两次、恢复两次，结果依次为 `'0'`、`'-2'`、`'0'`、`'-2'`。只发一次 301 和一次 305，专用线程清零。释放后再控制均返回一次 `'-7'`。 |
| 1006 只有上行 | 有采集器时上级仍可能查不到下行播放器。 | [组呼夹具](../ICP-React/tests/e2e/sdk-media-failure.ts)在合成拒绝后检查暂停、恢复各得一次 `'-7'`。连接仍在，后续 2045 可以再尝试采集，原号关闭后收包替身只退出一次。 |

独立页只在宿主没有 `checkCid` 时按原 `ICPSDK_Util` 的字符串规则判断。数字 `42`、字符串 `'0042'` 和超上限的 `'2147483648'` 在该入口返回 `'-2'`，合法字符串 `'0'`、`'2147483647'` 在无媒体项时才返回 `'-7'`。测试直接调用页面方法和同页 `dispatch.util` 转发，不将函数穿过 JSON 端口。2 号刷新没有业务回调，131077 的原共享线程转换不变。未对旧包装自行吞掉的枚举错误推断失败。

**检查和复测**

`npm run check` 通过类型、ESLint、格式、84 份测试中的 706 项单测、91 份输入和 3 套 15 份协议表。定向 103 项已包含在内。Demo 构建和核对通过 3 页与 70 个锁定文件。独立 SDK 构建与校验通过。页端与线程的 WASM 回环各通过音频 48、视频 15、尾包 49,152，页端同号开停计数 795。

在 `ICP-React/` 执行以下命令。浏览器先设 `$env:ICP_BROWSER = 'chrome'`，再设为 `'firefox'`，每次只启动一个工作进程。追加的重跑单独计数。

```powershell
# 定向用例包含设备、监控恢复、页端生命周期和重复登录。
npm test -- tests/unit/integrated-devices.test.ts tests/unit/integrated-page.test.ts tests/unit/integrated-monitor-retry.test.ts tests/unit/integrated-session.test.ts
npm run check
npm run build
npm run verify:demo
npm run build:integrated
npm run verify:integrated
npm run verify:wasm-sessions
npm run test:wasm-sessions
npm run verify:upstream

# 各浏览器分别执行。媒体专项用同一份构建，避免旧清单与本地源码混用。
npm run test:integrated -- --trace=off --workers=1
npm run test:integrated-bridge -- capture-race.spec.ts --trace=off --workers=1
npm run test:integrated-bridge -- integrated-worker-recovery.spec.ts --trace=off --workers=1
npm run test:integrated-ui -- --trace=off --workers=1
npm run test:integrated-bridge -- media-flow.spec.ts --grep '纯语音组呼|建链失败保留旧通知|等待容器|登记后初始化或挂载失败|主动挂断不等容器' --trace=off --workers=1
npm run test:integrated -- sdk-runtime.spec.ts --grep 'P2-2|P2-3' --trace=off --workers=1 --repeat-each=3
```

**两种浏览器的结果**

| 套件 | Chrome 159.0.8154.113 | Firefox 162.0 |
| --- | ---: | ---: |
| 独立 SDK | 61 通过，1 跳过 | 61 通过，1 跳过 |
| 采集与换麦 | 8 通过 | 8 通过 |
| 工作线程恢复 | 2 通过 | 2 通过 |
| 组合页面 | 40 通过 | 40 通过 |
| 语音和建链专项 | 5 通过 | 5 通过 |
| 合计 | 116 通过，1 跳过 | 116 通过，1 跳过 |

另将 4 项 P2-2、P2-3 浏览器用例各重复 3 轮，每端 12 项通过，不重复计入上表。中间版本运行期间修订了权限处理，专项校验发现源码与既有构建不符，没有启动。重新构建后从头执行，上表仅统计 `integrated-a09db33244f335abf231`。

16 路 1080p 独立显示在启动前触发 6,656 MiB 的提交余量保护。Chrome 和 Firefox 的可提交余量分别为 4812 和 4649 MiB，物理可用分别为 7021 和 6979 MiB。未绕过保护。没有真机 16 路、32 GB 测机或八小时长稳结果。实际平台、MSP、实体外设、生产上级和缺完整原件的单窗口仍待联调。

`npm run verify:upstream` 通过 100 项，含上游 `687af2e` 的 5 项已登记差异。工作区根目录缺少 `restore-eSDK_JS.txt`，`npm run verify:original` 无法完成还原索引校验。

**第四批清单与回退**

逐一核对观察版、分片版及第一至第四批的目录名和 `sdk.json`，每套都有 37 个文件，路径、长度与 SHA-256 均与各自清单一致。第四批清单摘要为 `a09db33244f335abf231e1c39c93c6bc29d872513951c6681785dac919f5fb77`，相对原运行锁 8 件变化，相对第三批只改动下列两件。共享线程、收包和解码线程、WASM 及其他 35 件的字节均未变。

| 相对 `runtime/` 的文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `sdk/multi/js/huaweiSDK/ICPSDK_ALL.js` | 354187 | `7687c188e1a91afa649d22725b9e51219cf83ff17721ec405f27691c5e162421` |
| `sdk/multi/js/msp-plugin.js` | 16628502 | `58a98093a3032968b066cdb4c1c1d54549b3f9371927fd7ed977c4239e787e53` |

回退采用第三批 `integrated-1bbbe711062a9ffcba31` 的整套 `runtime/` 和对应清单，源码基线为 `41379f0`。设备失败标记需要同一版本的页面与播放器相互配合，不单独替换其中一件。原观察 ZIP 仍为 19,286,319 字节，SHA-256 为 `5a03aa27506d9d6fb57582bdf27dc19fc84c659d1ba82edab3dbdd00f0df3551`。本次未打包、发布或改动默认 Demo 的运行锁。

### 语音和解码失败通知与全量静音

2026-12-24 · 多窗口 SDK `026.100.090` · [本批范围](stage-one-review.md#第三批失败处理) · [首画与线程归属](video-monitor.md#81-为什么解码失败时收包线程还在)

**第三批本地候选 `integrated-1bbbe711062a9ffcba31`。** 基于第二批 `integrated-4f958d3abb3cddd291b4`。Windows 10.0.26200 x64、i7-7700K、16,347 MiB，Node v26.8.1、npm 11.19.0、Playwright 1.66.0。仅在本机隔离页面使用合成数据、受控设备错误和协议替身。

**修复前后**

| 入口 | 复现 | 处理和验证 |
| --- | --- | --- |
| P1-3 语音 | 1006、1011、2003/2007 和 2045 在明确失败时仍调用 `start`，拒绝也可能只有本地日志。 | [语音测试](../ICP-React/tests/unit/integrated-voice-failure.test.ts)检查权限、拒绝、旧包装无返回值、同号换代、停止及同步挂断。两次独立拒绝各收到一次失败，启动次数为 0，未替上级结束通话。 |
| P1-4 解码 | 两代解码器均退出，收包仍在，上级未收到失败。 | [真实线程测试](../ICP-React/tests/e2e/sdk-media-failure.ts)从本地 301 启动并确认出图，向页面依次注入两次内部 133，第一次原位替换，第二次收到一次失败。上级按原号 `'0001'` 发起 305 后专用线程清零。线程内三次自愈预算、旧退出标记及端口交接异常另用单测验证。 |
| P2-1 全量扬声器 | 静音和解除静音在第二路状态未变时都只处理前两路。 | [设备测试](../ICP-React/tests/unit/integrated-devices.test.ts)同时注入状态不变、同步异常和无输出，确认仍处理最后一路。操作回执数字 `-1` 在前，结果事件字符串 `'-1'` 在后。单路和成功返回保持原约定。异步声卡完成不在同步汇总内。 |
| P3-3 图片 | 停止后仍有 1 个三秒定时器，完成后图片事件未解绑。 | [可控时钟](../ICP-React/tests/unit/integrated-camera-input.test.ts)确认停止后立即清零。旧回调、同代换图和两路并行不串用。三秒超时、加载和绘制失败只回退一次黑帧。 |

另在 Chrome 与 Firefox 用打包版播放器加载两张本地延迟图片。停止时第一张立即解绑，手动触发之前保存的错误回调仍无输出。第二张等待 3 秒后只产生一次超时和一份 4×4、24 字节的黑帧。测试在交付编码循环前观察数据，未使用真实摄像头。

首轮在四份测试中复现 18 项失败，随后补测监控首画后的状态查询、同号重开和公开登记。中间版 `3922be93ede70ea13184` 只按数字编号或旧事件表查找，Chrome 空白上级页通过 `dispatch.event.register` 注册后两项实际通知均为空。现同时识别 `MSPNotifyonMediaNotify` 字符串登记，保持旧数字编号优先，回调抛错不再转发。未新增协议消息、业务错误码或自动重拨。仅订阅了 `onMediaNotify` 的上级可以接收，按 `rsp` 区分媒体数据和失败说明。

**复测**

在 `ICP-React/` 下执行 `npm run check`，84 份测试文件、679 项单测、类型、ESLint、格式、91 份输入以及 3 套 15 份消息表通过。下列 159 项定向测试已包含在总数中。Demo 构建及校验通过 3 页、70 份锁定文件、80 份整站条目。独立构建、WASM 供件校验和页端、线程回环通过，两个回环各音频 48、视频 15、尾包 49,152。页端同号开停计数 795。既有 51,000 包堆分配对照为 51,000 次和 1 次，输出 2,999 次、60,480,833 字节、校验值 2,391,697,660，未据此推导性能变化。

```powershell
# 在业务工程中复测本批所有定向单测，随后验证隔离输出及两端编解码供件。
npm test -- tests/unit/integrated-voice-failure.test.ts tests/unit/integrated-decoder-recovery.test.ts tests/unit/integrated-devices.test.ts tests/unit/integrated-camera-input.test.ts tests/unit/integrated-monitor-retry.test.ts tests/unit/opening-release.test.ts tests/unit/voice-session.test.ts tests/unit/integrated-session.test.ts
npm run check
npm run build
npm run verify:demo
npm run build:integrated
npm run verify:integrated
npm run verify:wasm-sessions
npm run test:wasm-sessions
```

**浏览器回归**

先后设置 `$env:ICP_BROWSER = 'chrome'` 和 `$env:ICP_BROWSER = 'firefox'`，使用 `--trace=off --workers=1` 串行执行。公开订阅的两项用例另在各浏览器使用 `--repeat-each=3` 重复，分别 6 项通过，不重复计入常规回归。Firefox 会在立即终止线程时中断测试工具返回，故在测试线程下一任务中投递 133。仍以实际线程、通知和业务回执作为断言依据。

两端各通过 112 项，另各跳过 1 项。

| 套件 | Chrome 159.0.8154.113 | Firefox 162.0 |
| --- | --- | --- |
| `npm run test:integrated` | 57 通过，1 跳过 | 57 通过，1 跳过 |
| `npm run test:integrated-bridge -- capture-race.spec.ts` | 8 通过 | 8 通过 |
| `npm run test:integrated-bridge -- integrated-worker-recovery.spec.ts` | 2 通过 | 2 通过 |
| `npm run test:integrated-ui` | 40 通过 | 40 通过 |
| `media-flow.spec.ts` 语音换权、挂载、容器及主动关闭专项 | 5 通过 | 5 通过 |

```powershell
# 使用当前 ICP_BROWSER 复跑公开订阅及与本批相关的媒体生命周期回归。
npm run test:integrated -- sdk-runtime.spec.ts --grep 'P1-3|P1-4' --trace=off --workers=1 --repeat-each=3
npm run test:integrated-bridge -- media-flow.spec.ts --grep '纯语音组呼|建链失败保留旧通知|等待容器|登记后初始化或挂载失败|主动挂断不等容器' --trace=off --workers=1
```

16 路独立 1080p 显示因可提交余量低于 6,656 MiB 跳过。Chrome / Firefox 启动前可提交余量为 4697 / 4485 MiB，物理可用为 7035 / 6834 MiB，未绕过保护。

`npm run verify:original` 因工作区根目录缺少 `restore-eSDK_JS.txt` 报 `ENOENT`。未完成整个还原工程的索引比对。另按该脚本末尾相同的 `resources`、`samples` 和 `verifyResource` 对照只读 `eSDK_JS/`，非 mock 的入口及相关文件通过 95 / 100。差异文件为 `index.html`、`js/strings_zh.properties.js`、`js/strings_en.properties.js`、`js/script.js`、`js/datasets/video-dataset.js`。另以项目的 `npm run verify:upstream` 核对当前上游对照记录，结果通过。保留原运行锁及上游文件，未将差异写入默认 Demo。未连接真实服务器、MSP、实体设备或实际上级。没有 32 GB 环境，也未执行完整 16 路真机监控和八小时长稳。单窗口配套原件不完整。

**清单与回退**

逐份核对观察版、分片版和三批候选的目录名、清单摘要、37 份文件路径、字节数与 SHA-256。当前 `sdk.json` 摘要为 `1bbbe711062a9ffcba31ec25e4c35497231843f569e8f03ed36f0bc133d50802`。相对原运行锁 8 项变化，和第二批比较仅下列两件不同。独立解码线程、收包线程和 WASM 供件保持第二批字节。

| 相对 runtime 路径 | 字节 | SHA-256 |
| --- | ---: | --- |
| `sdk/multi/js/huaweiSDK/ICPSDK_ALL.js` | 351347 | `955002093d35ba2ebbf332e57fff88e76ae5826dececc95352694b7ba45fd9f0` |
| `sdk/multi/js/msp-plugin.js` | 16628241 | `f27a47af75b8483b1068f1c7106e6050661f4a2e729b74312bbb1547ea8b7526` |

原观察版 ZIP 仍为 19,286,319 字节，SHA-256 为 `5a03aa27506d9d6fb57582bdf27dc19fc84c659d1ba82edab3dbdd00f0df3551`，本批未重打包或发布。回退时先关闭同源页面与媒体线程，切回第二批完整的 `runtime/` 和 `sdk.json`，清理缓存并用新会话复验。不要单独替换脚本。退回第二批会失去本批四项修复，更早版本另有静音换麦风险。

### 静音换麦与采集失败恢复

2026-12-24 · 多窗口 SDK `026.100.090` · [逐项状态](stage-one-review.md) · [暂停和画布接管原理](video-monitor.md#80-静音换麦与逐帧故障怎样交接)

**第二批候选 `integrated-4f958d3abb3cddd291b4`。** 基于首批 `integrated-169910c204a9fb81479b` 继续修复。试用 ZIP、锁定 Demo、只读旧树与正式应用均未切换。Windows 10.0.26200 x64、i7-7700K、16,347 MiB，Node v26.8.1、npm 11.19.0，Chrome 159.0.8154.113、Firefox 162.0。仅使用本机、合成输入和受控故障。

**复现与修复后对照**

| 项目 | 修复前或中间结果 | 本批结果 |
| --- | --- | --- |
| P3-4 主动静音后换麦 | 改动前复跑工程专项，包装组暂停至恢复前 Chrome / Firefox 分别为 57 / 59 个非静音包，内置组通过。 | 两端的内置和包装组均保持暂停。独立固定窗口 1.2 秒，Chrome 两组均为 0 / 61，Firefox 均为 0 / 59，分子为非静音包。显式恢复后均再次收到有效信号。 |
| P2-8 停止后读写音量 | 两端都同步抛出 `TypeError`。只在下层改成返回错误对象时，旧页面仍会回报成功并产生 `NaN`。 | 两端均返回 `Error`，页面沿用单路缺失的历史失败出口。全量操作跳过无效路，保留默认项和其他可用路。 |
| P1-1 录音器打开失败 | 出错后已停止补音，无法接续。 | 注入音频上下文创建失败，关闭故障节点，允许保活时发零样本。恢复浏览器构造器后显式重试，原轨恢复信号，全程只申请一次设备。 |
| P1-2 逐帧读取失败 | 初始版本只记日志。第一次尝试画布接管虽恢复出图，两端的序号与交付类型联合断言仍失败。 | 模拟向原生写端交付一帧后拒绝管道，再用真实画布和 WASM 出图。只申请一次，PT 102、SSRC 89、独占 `ArrayBuffer`、包序连续，前四个帧尾时标为 3000、6000、9000、12000。挂断后无迟到包。 |
| Worker 命令 2 | 注入 -1 后仍标为就绪，后续同规格初始化被跳过。 | 单测覆盖非零、抛错、无效槽、停止、新规格和成功重试。116/117 正常路径另用组合件回环。 |
| P3-3 音频分配 | 空地址后残留 `paused` 保活原因。 | 失败撤销本次发送资格，主动暂停意图独立保留。同步停止并重开时只释放旧代地址。图片等待计时器另列。 |

浏览器用例见[设备交接](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)。原 P3-4 和 P2-8 已纳入常规回归，无需设置 `ICP_REVIEW_DEVICES`。固定窗口从录音器就绪起算，工程专项从暂停开始判断是否出现非静音包。合成轨使用常量 0.25，PCMU 每包检查 160 个样本，正负零均算静音。没有向真实对端发包，也没有采集实体麦克风。

**验证范围与复测**

在 `ICP-React/` 运行 `npm run check`，类型、ESLint、格式、83 个文件 645 项单测、91 份运行输入、3 套 15 份消息表通过。五份定向单测共 117 项，包含在全量中。`npm run build`、`npm run verify:demo`、`npm run build:integrated`、`npm run verify:integrated`、`npm run verify:wasm-sessions`、`npm run test:wasm-sessions` 均通过。Demo 核对 3 页、70 个锁定文件、80 个整站条目。页端和线程的 WASM 真实回环均通过，未更改二进制供件。

先后设置 `$env:ICP_BROWSER = 'chrome'` 和 `$env:ICP_BROWSER = 'firefox'`，以下命令串行执行。两端各 105 项通过，另各有 1 项内存保护跳过。单独重跑的 7 项设备用例已包含在第一行。

| 命令 | Chrome | Firefox |
| --- | --- | --- |
| `npm run test:integrated -- --trace=off --workers=1` | 55 通过，1 跳过 | 55 通过，1 跳过 |
| `npm run test:integrated-bridge -- capture-race.spec.ts --trace=off --workers=1` | 8 通过 | 8 通过 |
| `npm run test:integrated-bridge -- integrated-worker-recovery.spec.ts --trace=off --workers=1` | 2 通过 | 2 通过 |
| `npm run test:integrated-ui -- --trace=off --workers=1` | 40 通过 | 40 通过 |

16 路独立 1080p 显示预检中，可提交余量分别为 3,726 / 3,971 MiB，低于 6,656 MiB 门槛。物理可用为 6,890 / 6,987 MiB，不能替代可提交余量。未绕过保护。未执行完整 16 路真实监控、32 GB 设备、真实服务器、MSP、物理音视频设备、现场上级或八小时长稳。

```powershell
# 从 ICP-React 目录复跑本批定向单测。后续设备用例使用当前 ICP_BROWSER 选择的浏览器。
npm test -- tests/unit/integrated-audio-switch.test.ts tests/unit/integrated-devices.test.ts tests/unit/integrated-decoder-recovery.test.ts tests/unit/integrated-camera-input.test.ts tests/unit/integrated-camera-fallback.test.ts
npm run test:integrated -- integrated-device-handoff.spec.ts --trace=off --workers=1
```

**清单与回退**

当前 `dist/sdk/integrated-4f958d3abb3cddd291b4/sdk.json` 的 SHA-256 为 `4f958d3abb3cddd291b48fa32c5340bde878c522d4acfe3838d95d801ed64cc7`。核对观察版、上一轮分片修复版、首批修复版和本批的 37 个运行文件，名称、字节数和 SHA-256 均符合各自回执。本批相对原锁仍为 8 个改件，相对首批仅下列 3 个脚本变化。

| 文件，相对 `runtime/` | 字节 | SHA-256 |
| --- | ---: | --- |
| `sdk/multi/js/huaweiSDK/ICPSDK_ALL.js` | 347,253 | `c6960e3b71c6d81d489ae81f617f6c0f8345a006c59fb2669ae60c8e2b528aa3` |
| `sdk/multi/js/msp-plugin.js` | 16,627,089 | `99e61afccf2f73a84e5a5553e815242bb729db994b9cbd1d085cd558a8d86050` |
| `sdk/multi/js/worker/video.play.worker.js` | 101,927 | `3aeb84404c63b8245c24686dc8addfb1b8eacbf6e4d0bebe4cc2b359a5457eb9` |

观察版 ZIP 长度与摘要仍与下节一致。回退前先停止媒体并关闭同源页面和线程，按旧版完整 `runtime/`、对应清单和新会话验证。回退至首批或更早的已复现版本时，宿主包装转调的接入方应避免在静音期间换麦。

### 第一阶段问题复核与首批修复

2026-12-24 · 本机基线 `8091012` · 多窗口 SDK `026.100.090` · [逐项结果](stage-one-review.md) · [保活输入交接](video-monitor.md#79-静态画面什么时候接管摄像头)

**以下为首批历史记录。** **本批修复 P3-1、P1-5、P2-5。** 常规回归与独立故障复测分开统计。宿主包装后静音换麦和停止后音量调用仍能复现，不能据此版放行这两种用法。Windows 10.0.26200 x64、i7-7700K、物理内存 16,347 MiB，Node v26.8.1、npm 11.19.0，Chrome 159.0.8154.113、Firefox 162.0。复测从 `ICP-React/` 开始，浏览器串行，网络限于本机，所有设备输入均为合成样本或替身。

**修改前后对照**

- 修改前，`integrated-camera-input.test.ts`、`integrated-audio-switch.test.ts`、`integrated-decoder-recovery.test.ts` 共 58 项，49 通过、9 失败。Chrome 使用 `ba84505971e9629f6e40` 执行两份设备测试，3 项中 2 失败。初始化返回 -1 仍被当作成功，换麦后重开又申请原设备。修改后三份单测 58 项全通过，再增加 3 项同步停止和重开的检查。
- [保活测试](../ICP-React/tests/unit/integrated-camera-input.test.ts)覆盖返回值 -1 后 0、1 后无返回值，核对 40 ms 原画布、公共回调、24 字节 I420 缓冲、停止和重试。同步停流、重开后返回错误或抛错时检查后来输入的活动资格和保活归属。[普通初始化](../ICP-React/tests/e2e/integrated-capture-release.spec.ts)共 6 次失败、3 次成功。当前代失败在通知前撤销轨道、预览和回调槽，允许立即重开。仅能识别明确返回的非零数值及抛错，原生内部只写日志的错误不在此保证内。
- [换麦测试](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)检查浏览器实际收到的设备约束。设备 ID 顺序为 `previous, denied, next, next, override, next`，只有首次申请视频。拒绝、超时、挂断、宿主处理拒绝及被取代均不把失败选择写回实例首选。页面设备快照、100 ms 硬件延迟与回执结构未改。
- [降级测试](../ICP-React/tests/unit/integrated-decoder-recovery.test.ts)推进模拟时钟 5,001 ms，覆盖首帧超时与出帧停滞、队列非零、队列为零和无查询接口。两处 129 健康诊断均带 `cid`。在相应分支核对 132 先于唯一一次 128，原原因和阈值不变。

**常规验收**

在本地执行 `npm run check`，类型、ESLint、格式和 83 个文件的 608 项单测通过，核对 91 份运行输入及 3 套共 15 份协议消息表。上述三份单测加 `integrated-devices.test.ts`、`integrated-monitor-retry.test.ts` 共 98 项另行复跑通过，已计入 608 项。`npm run build`、`npm run verify:demo` 通过，3 页、70 个锁定文件、80 项整站回执。`npm run build:integrated` 和 `npm run verify:integrated` 通过，37 项中 8 项相对原运行锁有差异。

`npm run verify:wasm-sessions` 和 `npm run test:wasm-sessions` 通过。页端与线程各输出 48 个音频、15 个视频，尾包计数各 49,152，页端同号开停音频计数 795。51,000 包对照中输入区申请次数为 51,000 和 1，内容计数 2,999、60,480,833 字节、校验值 2,391,697,660。复核的是已有的输入区复用行为，未作新的性能归因。

首次完整回归分别设置 `$env:ICP_BROWSER` 为 `chrome`、`firefox`，三条命令均加 `--trace=off --workers=1`。各套件按自身结果计数。

| 本地命令 | Chrome | Firefox |
| --- | --- | --- |
| `npm run test:integrated --` | 50 通过，1 跳过 | 50 通过，1 跳过 |
| `npm run test:integrated-bridge -- capture-race.spec.ts` | 8 通过 | 8 通过 |
| `npm run test:integrated-bridge -- integrated-worker-recovery.spec.ts` | 2 通过 | 2 通过 |

两次跳过均为 16 路独立 1080p 显示。首轮启动前可提交余量分别为 5,575 / 5,748 MiB，物理可用 7,498 / 7,522 MiB，未达到 6,656 MiB 的可提交门槛。未绕过保护。采集专项覆盖合成轨道、Worklet 和回退、录音分块、换麦尾包、首包挂断及内联 WASM 保活重开。Worker 专项覆盖 116/117 上行恢复、真实 RTP 回环、原生探测超时和迟到支持。未完成完整 16 路监控、32 GB 机器、真实平台、实体音视频设备、MSP 或八小时长稳。

最后一轮重新构建后，候选摘要不变，两端常规及专项计数相同。Chrome / Firefox 独立显示预检的可提交余量为 3947 / 3872 MiB，物理可用为 6553 / 6513 MiB。两端仍按原门槛跳过该项。重复运行不增加用例总数。

**设备回执与独立故障复测**

P2-7 沿用 [integrated-devices.test.ts](../ICP-React/tests/unit/integrated-devices.test.ts) 的缺采集器用例，补查两路回执的先后及 100 ms 后扬声器切换次数，5 项通过。P2-8 额外在虚拟机对照方法抛错、返回错误对象、正常及无实例四组页面行为，详见[音量接口的页面回执](stage-one-review.md#音量接口的页面回执)。

[设备专项](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)在首批代码中只在显式开启复核开关时注册这三例。两端各 1 通过、2 失败，退出码均为 1。内置处理器对照通过，宿主转调后录音器为 `recording`，从暂停到恢复分别有 59 / 58 个非静音包。播放器停止后读写音量均同步抛错。保留“暂停后输入信号为零、停止后调用不抛错”的正向断言。第二批已修复并纳入常规回归。下方命令保留首批复现方式。

```powershell
# 在 ICP-React 下使用子作用域并还原原有环境变量，后续常规回归不带复核开关。
& {
  $previousReview = $env:ICP_REVIEW_DEVICES
  $previousBrowser = $env:ICP_BROWSER
  try {
    $env:ICP_REVIEW_DEVICES = '1'
    foreach ($engine in 'chrome', 'firefox') {
      $env:ICP_BROWSER = $engine
      npm run test:integrated -- integrated-device-handoff.spec.ts --grep 'P3-4|P2-8' --trace=off --workers=1
      Write-Output "$engine exit=$LASTEXITCODE"
    }
  } finally {
    $env:ICP_REVIEW_DEVICES = $previousReview
    $env:ICP_BROWSER = $previousBrowser
  }
}
```

**其他临时注入。** 独立对照使用上一版与本批实际 `msp-plugin.js`，阻止非本机请求和 WebSocket。用 Web Audio 常量 0.25 接合成轨，只观察本地回调。PT 0、SSRC 123，固定 12 字节头和 160 字节 PCMU，任一样本去掉符号位不等于 127 即计为非静音。两组均先确认输入有信号，再暂停、换麦、等待录音器就绪并观察 1.2 秒，最后恢复并核实信号重新出现。[两版对照表](stage-one-review.md#静音期间换麦)只统计就绪后的固定窗口。工程专项从暂停开始计数，计时窗口和调度均有差异。

其他故障按[逐项表](stage-one-review.md)在浏览器或 Node 虚拟机中注入。设备、音量与录音器用源码替身，115 投递与摄像头初始化用组合 Worker 的隔离上下文。比较两份 `createRtp` 时，序号、时标和 SSRC 分别取 `0, 1, 255, 256, 0x7fff, 0x8000, 0xffff, 0x10000, 0x12345678, 0x7fffffff, 0x80000000, 0xffffffff, 0x100000000, -1`。全部 14³ 组与按 `0x80`、PT 96、16 位序号和两个 32 位大端字段独立生成的 12 字节首包一致。上述临时注入不计入自动化通过数。

**运行件与回退。** 原运行锁 `aa38235`，公共与插件供件 `f452c4a6a825de2708dd26dd25b78621604b5fa5`。逐项复核三套 `sdk.json` 所列文件的长度和 SHA-256，每套均为 37 项。相对上批及观察版，本批只改变以下两个脚本，另 35 项一致。整套沿用既有重建 WASM。

| `dist/sdk/` 下的目录 | `sdk.json` SHA-256 |
| --- | --- |
| `integrated-4955704626d69d41bef3` | `4955704626d69d41bef3cde5c938e2872337fa6ac97cb07d95cdbb8b10658081` |
| `integrated-ba84505971e9629f6e40` | `ba84505971e9629f6e4015a862e2cbca11f79a8c14a283464addce3fac6d66ed` |
| `integrated-169910c204a9fb81479b` | `169910c204a9fb81479b5c6e6cdf3dcdb7aebdb6e82f13fb579a7b5c14fc0b4d` |

| 本批 `runtime/` 内文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `sdk/multi/js/msp-plugin.js` | 16,622,787 | `903e3c5d3b74b23ed8233218538fdee02959a89a3c171922fb140c4cd986cd55` |
| `sdk/multi/js/worker/video.play.worker.js` | 101,021 | `8f03e9fc10b564c8c6cf3e40a4eb7f0b35ab40c9d5f203fad8013f7d5da53555` |

原试用 ZIP `dist/evaluation/icp-multi-026.100.090-stage1-4955704626d69d41bef3.zip` 仍为 19,286,319 字节，SHA-256 为 `5a03aa27506d9d6fb57582bdf27dc19fc84c659d1ba82edab3dbdd00f0df3551`。未重打包、发布或替换默认 Demo。回退时先停止媒体、关闭同源页面和线程，整套切回观察版 `runtime/`，清理对应缓存并用新会话核对清单。不可单件混装。回退不代表静音问题已消除。

### 预测帧分片跨过五秒

2026-12-24 本机，基线 `2ec1a39`。在 `ICP-React/` 运行 `npm test -- tests/unit/integrated-video-clock.test.ts tests/unit/integrated-transport.test.ts`。新增两例在修改前均失败，PT 102 和 104 送入原生函数替身的包标签均为 `[1, 4, 5]`，4 是缺首片的尾片。修改后均为 `[1, 5]`，跳过 3 包，PCMA 标签 253 交付一次。两文件 36 项通过。这里用可控时钟复现输入边界，未用真实设备制造丢片。

- `npm run check` 通过，含 83 文件 596 项单测、91 份输入和 3 套 15 份历史消息表。`npm run build`、`npm run verify:demo` 核对 3 个页面、70 个锁定文件和 80 项整站回执。
- `npm run build:integrated`、`npm run verify:integrated` 得到 `integrated-ba84505971e9629f6e40`。相对原锁仍为 37 项中的 8 项不同。对比观察版 `4955704626d69d41bef3` 的两份 sdk.json，只有 `sdk/multi/js/worker/video.play.worker.js` 不同。回退时整套切回观察版。
- `npm run verify:wasm-sessions` 与 `npm run test:wasm-sessions` 通过。页端、线程每组 48 个音频和 15 个视频输出。51,000 包对照中输入区申请次数为 51,000 和 1，属于已有优化。
- Chrome 159.0.8154.113、Firefox 162.0 串行，各启用 `$env:ICP_HEVC_LONG_GOP = '1'` 并设置 `$env:ICP_BROWSER` 为 `chrome` 或 `firefox`，执行 `npm run test:integrated -- --grep 'H.265 长关键帧间隔|多路语音独立送包|降级'`，各通过 7 项。含两种上行回退、三种语音负载和两组 [H.265 软解](media-review.md#h265-长关键帧间隔的软解对照)。每组 25 fps、536 张、539 包，90 kHz 步进 3600 或 3000，耗时 21,441～21,450 ms，均收到 535 张，灰度异常 0，停止确认完成。最后一张没有后继时标。这些用例未注入上述跨时限尾片。
- Chrome 另在独立进程设置 `$env:ICP_BROWSER = 'chrome'` 后执行常规 `npm run test:integrated -- --trace=off`，50 项通过、16 路 1080p 独立显示因可提交余量 5,485 MiB 低于 6,656 MiB 跳过。专项与常规有重叠。机器物理内存 16,347 MiB，`npm run test:wall16 -- --integrated --preflight` 报可提交余量 5,679 MiB，低于 10,240 MiB，退出码 2。未运行完整 16 路、真实平台、设备或八小时长稳。

### 第一阶段观察版

**组合版 `integrated-4955704626d69d41bef3`。** [音视频评审与验证](media-review.md)集中列出 14 项处理结果、原生编解码复编、语音归属、积压误判、换代交接、窗口绘制、逐路复测与限制。监控恢复和并发启动的设计对照见下节。旧版记录保留当时的清单与环境，各次试验不跨版本拼接为一次验收。

## 监控断线与多路启动

2026-12-23 · [旧上级调用与构建](build-contract.md#监控故障与并发启动复测) · [代码决策](stage-one-defects.md#监控编号与并发启动) · [媒体原理](video-monitor.md#69-监控断线后哪个编号还有效)。以下分开记录每次实验使用的组合清单。默认 Demo 和旧 SDK 均未替换。

### 监控编号和取消时机

1. [真实页端与受控时钟](../ICP-React/tests/unit/integrated-monitor-retry.test.ts)最初 22 项在 `b2ce8014ae7b6dcd6c29` 上失败 17 项。复现了三次重建失败后释放成功再发监控、初次握手失败不再恢复、不同通话共用摄像头计数、状态查询未撤销、重试间隔主动关闭无效，以及共享窗口清空列表后错按独占重开。修复后连同错误先到、停止抛错、原节点再次分配等共 26 项通过。16 个窗口中仅断一路，3 次重建失败后只请求一次原号释放，15 路继续显示。此组使用的是线程和显示替身。
2. [独立宿主](../ICP-React/tests/e2e/sdk-monitor.ts)另以清单 `1d240012b5195bd3650c`、`d7d8881b962ce12c9e6e` 观察实际页端、专用线程与原接口。Chrome、Firefox 均完成已出图后断线、开通前握手失败、重建耗尽三个场景。原上级 `monitorVideo` 的 301 只有一次，通话号为字符串 `0001`。恢复后按首次编号发 305，回调一次。耗尽时只有 SDK 发出的一次 305，收到成功回执后也没有第二个 301。每组专用线程全部退出。共享端口仅模拟原来的 13、6、通话表和回执，未发真实监控请求，未替服务器分配新号。
3. 该实验只证明前端的原号、关闭与清理。实际 BDC 是否接受原 SSRC 的第二次媒体握手、平台释放事件和断链后摄像头是否还在发送，需要在后续获准的真实环境核对。拿不到另一台电脑上的排队版本，未将这些结果归因于那份实现。

本轮追加的[线程与实例化故障对照](media-review.md#同页共享和单路超时如何区分)直接在两款浏览器复现收包线程崩溃后没有新连接、旧实例化失败额外下载。新增[下载与实例化用例](../ICP-React/tests/e2e/sdk-monitor-loading.ts)，按工厂实际接收实例、请求次数和健康路的新增输出分别核对。受控时钟的[恢复与取消](../ICP-React/tests/unit/integrated-monitor-retry.test.ts)现有 32 项，[编译复用](../ICP-React/tests/unit/decoder-module.test.ts)14 项。前文项目数为初次核验时的记录。

### 同页并发冷启动

本机 Windows 10.0.26200 x64、i7-7700K、16,347 MiB，Chrome 159.0.8154.113 与 Firefox 162.0 串行。独立宿主每路使用不同 SSRC 和亮度的 160×96 H.264，40 ms 一张合成关键帧，强制 WASM。每路核对真实解码后的尺寸、亮度与至少 3 张输出，随后逐路按原号释放。端口模拟共享线程，WebSocket 为线程内替身，RTP、解码、播放器和 WebAssembly 来自各自的 SDK 清单。测试路由禁用 HTTP 缓存，统计浏览器请求次数。时间从同一批发起 301 开始，分别取最后收到 open 和首张解码输出的毫秒数。时间含线程创建、调度与所有本地处理，不等同于下载时间或首帧上屏。

| 浏览器 | 路数 | 逐路加载请求数 | 逐路加载末路打开 / 输出 ms | 共享编译请求数 | 共享编译末路打开 / 输出 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 4 | 4 | 249 / 438 | 1 | 233 / 322 |
| Firefox | 4 | 4 | 221 / 623 | 1 | 194 / 325 |
| Chrome | 9 | 9 | 724 / 845 | 1 | 436 / 552 |
| Firefox | 9 | 9 | 425 / 1,357 | 1 | 389 / 518 |

- 逐路加载为 `1d240012b5195bd3650c`，共享编译为 `d7d8881b962ce12c9e6e`。每种条件各一组，取自不同时间段。所有路均能进入真实解码并正常退出，两组都没有复现现场连接超时。请求数不等于实际网络传输次数，首帧差值不能全部归给 WASM。该组与完整 16 路压力或 1080p 持续播放没有可互换的容量结论。
- **排除一个浏览器差异。** 中间版本 `2f1d18ac95ea68d81fae` 中，页端发送模块后立即关闭端口，Firefox 4 路请求 5 次，9 路请求 10 次。单独传递小型测试模块与实际 12,140,368 字节的 WASM 均复现接收端 `messageerror`。等线程确认接收后再关闭端口，失败时有界清理，才得到表中的共享读数。无加载故障的并发用例要求恰好 1 个 GET，不能只判断画面有没有出来。注入下载和实例化故障时按[分路回退规则](build-contract.md#监控故障与并发启动复测)单独计数。
- [加载隔离](../ICP-React/tests/e2e/sdk-monitor-loading.ts)初次在两个浏览器各 4 项通过。首次页面请求 503 时本路用原工厂加载。下载期间挂断，在放行下载前检查两只专用线程退出。两路共享下载而先关一路时另一画面照常出图，仍只请求一次。单路拒绝从模块实例化，仅故障路独立加载，总共 2 个 GET。均无额外 301 或 305。
- [独立堆检查](../ICP-React/tests/unit/decoder-module.test.ts)使用 16 个真实 MessageChannel 和导出一页内存的测试 WASM。16 份内存分别写入不同值，不会相互改写。自愈取得新堆，所有者全退后同地址重新编译。另覆盖超时撤销、MIME 不标准、无效字节、跨站、端口丢失和不支持克隆。此组未分配 16 个生产堆。

## 第一阶段缺陷复测

2026-12-23，本机多窗口 `026.100.090` 组合版 `integrated-b2ce8014ae7b6dcd6c29`。按[缺陷编号](stage-one-defects.md)查看各项决定、源码、复测命令和兼容取舍。使用独立运行目录、空白宿主和模拟器，未替换普通 Demo、上级应用或正式包。下方[首版验证](#第一阶段组合验证)保留当时的版本和读数。

### 本次试用包和静态核对

- 旧源码仍锁定 `f452c4a`，常规原件锁为 `aa38235`。核对旧源码 39 项，变化 0 项。另核对上游样本 `687af2e` 的 100 项，沿用已登记差异 5 项。未取得新版 `strings_src.properties.xls`，保留原语言资源。缺初始还原索引 `restore-eSDK_JS.txt`，未运行 `verify:original`。
- `npm run check` 通过类型、ESLint、Prettier、76 份文件共 490 项单测、91 个原始输入及 3 套组合的 15 份协议表。新增 133 仅表示解码线程已无法在内部恢复，包括取得通话号前的自行退出。保留旧退出字符串，服务器、MSP 和上级未增加该消息。
- `build:integrated` 与 `verify:integrated` 按源码核对 37 项共 50,231,003 字节、314 个原有方法签名。清单 `sdk.json` 的 SHA-256 为 `b2ce8014ae7b6dcd6c299716a991c3ae869d668e2d490371aff9de537cffc473`。相对原件保留 29 项，改变 8 项。相对上次观察版 `7c94f3bf8a8ee9c41f20` 只改变下列 4 项。共享线程、收包线程、独立 WASM 及加载路径均未变。

| 路径，相对 `runtime/sdk/multi/js/` | 字节 | SHA-256 |
| --- | ---: | --- |
| `huaweiSDK/ICPSDK_ALL.js` | 335214 | `0cd54df63772e4410327603eb6499f12695a33a08f88c54451b27acb25b77812` |
| `msp-plugin.js` | 16637644 | `c2e3a48e269625a2a615a52c21e773ce8eb326c0858d8ecb7903820fcc50449c` |
| `worker/video.play.worker.js` | 83168 | `1ada07c118e2377c0c4035370406289c9c0d714156720fa4abfbf00e18f1a9e3` |
| `worker/webcodecs.js` | 12940 | `5f391fcaf24abbc66b246e177a7315bea92f36423535292453e304f5ed314e53` |

- 试用包为 `dist/evaluation/icp-multi-026.100.090-stage1-b2ce8014ae7b6dcd6c29.zip`，19,289,013 字节，SHA-256 为 `283bc9aa90b02e0a184b9aba6d95c424ff3c36c89f5bc889fa56cc516750b90a`。归档测试 5 项通过。生成后另用 `npm run pack:integrated -- --verify` 核对包内 37 个运行件与清单。仅本机试用，未发布。

- `npm run build` 和 `npm run verify:demo` 核对 3 个入口、70 个锁定文件、整站 80 个文件。另用 [createPreview](../ICP-React/build/preview.ts) 在回环地址的临时端口检查。根目录与 `/icp-demo/` 子目录分别核对 37 份 SDK、3 个入口和模拟器，独立模式只提供 37 份 SDK。GET 内容摘要、GET 与 HEAD 的长度与类型均匹配，HEAD 无正文。缺失 WASM、清单与快照请求均为 404，独立模式访问 Demo 四页同样为 404。各端口已关闭。

### 故障注入和旧行为对照

Windows 10.0.26200 x64，Intel Core i7-7700K，物理内存 16,347 MiB。Node 26.8.1、npm 11.19.0，Chrome 159.0.8154.113 与 Playwright 配套 Firefox 162.0 串行执行。故障由测试页或隔离线程注入，所有通话号、画面、音频与设备均为本机合成。线程、音频图和帧是否释放按对象和计数核对。测试脚本兜底关闭页面不能作为业务挂断成功的证据。

- [旧源码与组合版基线](../ICP-React/tests/baseline/verify.ts)分别在两个浏览器执行。四组均验证后加入标签的登录上下文、初始化次序、单次与持续回调、旋转、窗口重挂和上下文恢复。每组 3 批共 48 个 WebGL 上下文都绘制并释放。输入是共享画面。
- 每端 `test:integrated` 独立 SDK 36 项、`test:integrated-bridge` 媒体集成 43 项、`test:integrated-ui` 工作台 40 项通过，无跳过。工作台覆盖旧式按钮操作、键盘、多标签、满屏重开和电话与会议切换。各套件存在重叠检查。[空白宿主](../ICP-React/tests/e2e/sdk-runtime.spec.ts)覆盖 `window`、`wssflow` 和 `explore_more` 的原脚本入口、共享事件和多窗口退出。插件侧只使用模拟端口，单窗口缺配套运行件，未做真机或单窗口联调。
- [打包链首帧](../ICP-React/tests/e2e/media.spec.ts)按单路原生、单路 WASM、双路原生的顺序，Chrome 为 418、461、430 / 523 ms，Firefox 为 693、743、701 / 777 ms。合成源就绪后、加载打包链前开始计时，到播放器收到首个解码输出为止。各组停止后无残留专用线程，页端未另建视频解码器。
- [图像对照](../ICP-React/tests/e2e/integrated-color.spec.ts)同一浏览器中比较 540p、720p、1080p 的 BGRX、RGBX、I420 及原生 H.264 解码输出。每端 48 组与锁定原件最终像素差异均为 0，停后中间画布保留数为 0。[软件帧上传](../ICP-React/tests/e2e/yuv-upload.spec.ts)各 20 组逐平面对照差异为 0。仅覆盖给定画面与颜色空间。
- [同页语音重开](../ICP-React/tests/e2e/sdk-decoder.spec.ts)每端累计 99 个播放器全部关闭，WASM 复用 3 个函数槽，预热前挂断的 200 个排队包清零。两端线性内存容量始末均为 64 MiB，不能据此判断实际堆内存或进程占用。[合成摄像头](../ICP-React/tests/e2e/camera-input.spec.ts)两轮分别执行 Chrome 22 例、Firefox 8 例，均无未处理错误。后者缺少同一轨道处理器，不能直接比较用例数。
- **原生初始化失败时的有意差异。** 首次执行现有基线时，组合版实际收到 `[132, 37, 2]`，旧断言期望没有消息。核对旧树发现原生初始化失败后仍向 `_InitDecoder` 传 1，仅保留解复用与音频。现在[双版本断言](../ICP-React/tests/baseline/messages.ts)要求旧树继续保持原样，组合版在同一线程先发一次档位 2，再向 `_InitDecoder` 传 0。已开播后的逐级降档仍按 132 档位 1、132 档位 2、128 的次序。两种行为各自独立断言。
- [真实线程回环](../ICP-React/tests/e2e/integrated-worker-recovery.spec.ts)用 320×180 的 I420 灰度块，40 ms 一帧。摄像头只初始化一次，首次及三次内部恢复后分别交付 117 和 116 两种输入。每端 48 个完整 RTP 帧尾，8 组各至少 3 张 112 图像通过尺寸和亮度检查。另让原生探测保持未决，超过 3000 ms 后原线程转 WASM，首张图之前只发一次 132 档位 2。放行迟到的支持结果，前后各至少解出 3 张图，共 12 个完整帧尾，无 128、133，私有端口收到正常停止确认。
- [上行编码](../ICP-React/tests/e2e/integrated-codec-fallback.spec.ts)分别注入浏览器拒绝能力查询、两档明确不支持。两端均把 1280×720 等比缩为 640×360，收到真实 WASM 的 H.264 参数集与关键帧，至少 3 个完整帧尾。降档前、中、停视频后的三包语音，序号各加 1、采样时钟各加 160。输入帧全部关闭，视频轨道结束。未测真实硬件转换时间与主观画质。
- [二维绘制](../ICP-React/tests/e2e/integrated-codec-fallback.spec.ts)在 WebGL 暂时不可用时核对旋转前后的明暗像素，50 张临时帧全部关闭。另在[独立媒体链](../ICP-React/tests/e2e/media-flow.spec.ts)中读回缩略图，确认 WebGL 上传为 0 时画面仍在变化。恢复后两只线程未更换，观察到至少 30 次平面上传。130、131 仅作消费确认，未用于统计出图。
- [设备切换](../ICP-React/tests/e2e/integrated-device-handoff.spec.ts)每端另跑 3 轮各 2 项，全部通过。换麦失败继续传旧波形，静音换麦保留视频轨和预览，解除静音再传新波形。扬声器切换失败后老节点仍能排程，切换成功继承音量与暂停。Firefox 的 `AudioContext.close()` 可能异步完成，测试分别核对发起关闭和最终状态。
- [开通与换源](../ICP-React/tests/e2e/media-flow.spec.ts)分别在等待容器和刚完成挂载时制造故障。前者让真实解码线程自行退出，看到 133 和历史退出标志，放行容器后只换一次解码线程。后者使同号新源的端口申请失败，已创建的两只新线程退出，重复原请求仍取回旧连接。两种情况下均重新观察到至少 30 个 Y、U、V 平面上传，原收包线程保留，挂断后无线程残留。另用[受控时钟](../ICP-React/tests/unit/integrated-session.test.ts)复现停止回调同步开启第三路、只关从窗、独立应答和主动挂断后重开失败。
- **满屏时只换一路。** [16 窗口会话用例](../ICP-React/tests/unit/integrated-session.test.ts)在受控时钟下保留 15 路监控，第 16 窗按监控、视频点呼、会议交替开通 24 轮，每次重复下发一次相同参数。每轮其余 15 路仍接收画面，旧帧只向原发送者回 130。最终 87 个播放器、48 个采集器、174 只专用线程均只停止一次，通话表、建链中记录、硬件偏好名额和计时器归零。此处执行真实页端分片，线程、设备、画面消费者为替身，不能换算每路资源占用。
- **满屏同时恢复。** [解码线程交接用例](../ICP-React/tests/unit/integrated-decoder-recovery.test.ts)在同一受控时刻倒序交付 16 路 133，第 8 路拒收新端口。其余 15 路保持原收包线程并分别收到新图，旧线程最后的 115 仅关闭和回 131，不进入新播放器。失败路可单独挂断重开，旧路晚到的退出不扣新路的硬件名额。最终 50 个替身线程各退出一次，定时器和硬件偏好归零。这里只核对页端路由和回收，未启动 16 个 WASM 实例。

### 16 路画面与逐路监控

以下均为同一版在本机的短测。独立显示测播放器接收已解码帧后的开销，独立解码另包含浏览器的原生 H.264 解码。逐路收包才启动各自的 RTP 与解码线程，三种结果不能互相替代。

**16 个窗口只做显示。** [独立显示](../ICP-React/tests/e2e/sdk-wall.ts)准备 16 张亮度不同的 1920×1080 I420，按每 40 ms 一批克隆帧，缩放至 16 个 320×180 窗口。供帧 10 秒，忙时不追赶。两端均未另建页端解码器，持有的 1 张中间画布停止时归零，16 格可读回不同亮度，无上下文丢失。批间隔从首秒后各批开始计，系统余量包含浏览器以外的进程。

| 浏览器 | 每路帧/秒 | 批间隔 P95 / 最大 ms | 同步绘制超过 40 ms 的批次 | 关闭帧数 | 最低可提交 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 10.28 | 128.8 / 146.9 | 91 / 91 | 1,648 | 7,817 |
| Firefox | 21.86 | 60 / 78 | 99 / 196 | 3,504 | 8,290 |

两端 1080p 同步绘制都未达每路 25 帧/秒。Chrome 中首秒后的每次整批绘制都超过 40 ms。即使解码器没有排队，主线程也可能赶不上 16 张图同时到达的节奏。不能按本项的 I420 帧率预计异步到达的 NV12、BGRX，也不能用内存容量推断显示速度。

**16 个独立浏览器解码器。** [原生解码短测](../ICP-React/tests/e2e/integrated-decode.spec.ts)直接投递 16 份合成 H.264 到 WebCodecs，按各自画面显示，每组送入 10 秒。A、B 两轮颠倒原件和组合版测试顺序。下表前两列数字为每路平均帧/秒，末列为组合版各路从提交到输出的 P95 最大值，单位毫秒。所有已交付帧均关闭，16 只解码器退出。这里不经过逐路 WebSocket、解复用和 WASM。

| 浏览器和高度 | 原件 A / B | 组合 A / B | 组合最慢一路 P95 A / B |
| --- | ---: | ---: | ---: |
| Chrome 360p | 25.00 / 24.98 | 24.98 / 24.98 | 12.6 / 11.1 |
| Chrome 540p | 24.99 / 24.97 | 24.04 / 24.65 | 51.8 / 17.0 |
| Chrome 720p | 23.83 / 24.98 | 23.13 / 24.41 | 90.9 / 55.2 |
| Firefox 360p | 24.87 / 24.82 | 24.82 / 24.88 | 46 / 38 |
| Firefox 540p | 17.31 / 17.64 | 17.93 / 19.09 | 226 / 114 |
| Firefox 720p | 10.52 / 9.66 | 12.59 / 12.20 | 359 / 2,243 |

Chrome 使用 NV12。720p 组合版两轮首秒后分别同步读回单像素 104 / 111 次，累计约 3,573 / 928 ms。Firefox 使用 BGRX。720p 的 B 轮组合版每路提交的 146 帧均输出，首秒后最大输出间隔 144 ms，但逐路队列峰值为 24 至 25，逐路提交到输出的 P95 为 2,089 至 2,243 ms。**有持续出图也可能已经落后数秒。** 该测试绕过 SDK 的积压控制，不能据此推断实际链路延迟或直接修改丢帧阈值。短组顺序、浏览器调度、编码和画布读回都会影响结果。

**逐路收包。** [分档测试](../ICP-React/tests/e2e/media-flow.spec.ts)使用合成 H.264、25 帧/秒、4 Mbps、无音频。每档稳定期 10 秒，先按 1、2、4 路测批次 23，再按 1、2、4、9 路测批次 24。以下是最慢一路的帧率和 9 路同档观察值。每档结束，线程残留和未关闭帧均为 0，9 路收到 18 份停止确认。

| 浏览器和高度 | 4 路帧/秒，23 / 24 | 9 路帧/秒 | 9 路全出画 ms | 最长绘制间隔 ms | 最低可提交 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome 720p | 25.01 / 24.99 | 24.99 | 892 | 72 | 6,358 |
| Chrome 1080p | 25.03 / 25.03 | 14.84 | 885 | 1,250 | 6,032 |
| Firefox 720p | 24.97 / 24.93 | 13.88 | 1,657 | 135 | 6,427 |
| Firefox 1080p | 15.70 / 18.90 | 4.40 | 1,728 | 478 | 6,301 |

Firefox 的 9 路 1080p 低于 5 帧/秒，触发升档保护。已保留采样，Playwright 记为跳过，不能判通过。Chrome 的 9 路 1080p 也出现超过一秒的绘制中断。各档在同页顺序运行，不能把后几档的全出画时间当成冷启动时间。

**内存保护。** `npm run test:wall16 -- --integrated --preflight` 仅执行清单和内存预检。报告 `dist/reports/wall16-JRX94g/summary.json` 记录可用物理内存 8,488 MiB，系统可提交余量 9,346 MiB，低于 10,240 MiB 门槛，返回 2。未调低阈值，未开始完整 16 路测试。上级实机、真实服务器与 MSP、32 GB 机器、实际听感、端到端延迟、长期驻留和八小时长稳均未验收。

### 监控、视频点呼与会议反复开停

**先拆开页面预热。** [空白页内存对照](../ICP-React/tests/e2e/player-memory.spec.ts)在 Chrome 分别自动预热播放器、复用一次、导航、关闭标签，各采样点静置 5 秒。第 1 轮组合版空白页仅采到 8 个进程中的 7 个，故不计入对照。第 2、3 轮完整采样，预热后相对空白页的私有提交增量为原件 616.8 / 616.6 MiB、组合版 132.1 / 132.2 MiB。页端线性内存容量分别为 512 和 64 MiB。导航后增量仍为原件 616.9 / 618.6 MiB、组合版 134.3 / 131.9 MiB，关闭标签后明显回落。该组没有逐路收包和解码线程，不能把读数之差乘以路数。

[交替开停用例](../ICP-React/tests/e2e/media-flow.spec.ts)在同一页面预热一次，随后每轮依次开监控、视频点呼、会议。奇数轮首帧后停止，偶数轮建链期间停止。每次结束均先核对 SDK 主动退出，再收回模拟器。下列计数含预热。每次有上行的点呼和会议均用合成输入，未申请实际设备。收包与解码用真实浏览器专用线程。

| 浏览器 | 轮次 / 开停次数 | 静置秒 | 退出线程 / 已创建 | 停止确认 / 未初始化退出 | 关闭音频上下文 / 已创建 | 接收 / 关闭 / 绘制帧 | 撤销对象 URL / 创建 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome | 8 / 24 | 30 | 50 / 50 | 38 / 12 | 13 / 13 | 452 / 452 / 452 | 25 / 25 |
| Firefox | 8 / 24 | 30 | 50 / 50 | 38 / 12 | 13 / 13 | 444 / 444 / 441 | 25 / 25 |
| Chrome | 24 / 72 | 60 | 146 / 146 | 110 / 36 | 37 / 37 | 1,309 / 1,309 / 1,307 | 73 / 73 |
| Firefox | 24 / 72 | 60 | 146 / 146 | 110 / 36 | 37 / 37 | 1,263 / 1,263 / 1,262 | 73 / 73 |

两端短组均关闭 12 个播放器、8 个采集器，延长组各关闭 36 个播放器、24 个采集器。停止之前已经交付的帧有少量未绘制，全部关闭。各次挂断的剩余线程为 0。第 3、10、20、30 秒以及延长组的第 60 秒均未见专用线程、设备或间隔定时器重新出现。解码器还未初始化的线程直接结束，不计为漏回停止确认。

Chrome 测试进程组从预热结束到最后一次静置，工作集与私有提交单位均为 MiB。8 轮分别为 740.1 → 693.9 和 1,060.5 → 514.9，24 轮为 699.3 → 664.1 和 991.0 → 455.5。测试源、编译缓存和浏览器回收时机均影响数值。Firefox 不提供同口径进程数据。这里没有观察到持续持有上述对象的现象，仍不能排除更长时间、设备异常或跨标签场景的内存问题。

### 本地音频中断与恢复

[纯音频回环](../ICP-React/tests/e2e/audio-loop.spec.ts)以 AudioWorklet 采集本机音调，8 kHz 单声道 G.711 A 律（PCMA），20 ms 一包，共六次起音。第二段持续 1.75 秒，主动暂停交付编码包，恢复时成批送达。表中读数为后四次起音从音源到计划播放的中位数。有效音调缩短量比较解码结果和本地播放副本中的有声时间窗，含周期重叠和播放预算造成的影响。

| 浏览器 | 停止交付 ms | 起音到排程 ms，原件 / 组合 | 提前排程峰值 ms，原件 / 组合 | 有效音调缩短 ms，原件 / 组合 |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 120 | 243.3 / 205.3 | 218 / 130 | 0 / 0 |
| Firefox | 120 | 265.2 / 223.8 | 202 / 130 | 0 / 0 |
| Chrome | 1,200 | 1,323.2 / 182.5 | 1,290 / 130 | 0 / 940 |
| Firefox | 1,200 | 1,361.7 / 229.2 | 1,298 / 130 | 0 / 930 |

八组发包与收包数均一致，六次起音可逐次配对，两个音频上下文均已关闭。**长中断后存在漏听风险。** 两端的长组都积压 60 包。恢复后组合版起音等待缩短，但约 0.93～0.94 秒的有效音调未按原长度播放。不能把提前排程上限 130 ms 当成通话延迟，也不能按缩短量推断人声漏字数。仍保留[通话调度](../ICP-React/src/sdk/noplugin/lifecycle/call-audio.ts)的默认总时长预算，未在组合版启用弱音提速实验。

另以[内置中英文提示音](../ICP-React/tests/e2e/sdk-speech.spec.ts)检查组合版播放与媒体通知。每端中文 515、英文 261 包，字节及通知数与输入一致，尾部 160 点均排入。正常交付没有缩短，首段计划播放时差为 Chrome 98 / 114 ms、Firefox 98 / 98 ms。暂停交付 1,200 ms 后恢复，播放副本分别缩短约 1,128 / 1,123 ms 和 1,112 / 1,124 ms，包含静音。该项与纯音调的有效音窗算法不同。

**恢复后再送音。** [下行分段计时](../ICP-React/tests/e2e/call-timing.ts)向已有 1080p25 视频点呼的收包线程连续送入 300 包 PCMA，每包 160 个采样点。第一次先测原件，另两次先测组合版。恢复组在第四次故障换线程、已经重新出图后才开始送音。下表给出从实际交付到计划播放的中位数和 P95，单位毫秒。每格按三次短测列出，不能代表上行到扬声器的实际时延。

| 浏览器与对照组 | 中位数 | P95 |
| --- | ---: | ---: |
| Chrome 原件 | 69.4 / 85.8 / 74.5 | 73.3 / 92.6 / 78.6 |
| Chrome 组合 | 90.9 / 80.1 / 88.1 | 101.9 / 84.1 / 94.1 |
| Chrome 组合恢复后 | 83.9 / 78.3 / 73.0 | 86.8 / 85.4 / 76.1 |
| Firefox 原件 | 76 / 82 / 76 | 86 / 90 / 84 |
| Firefox 组合 | 82 / 69 / 96 | 90 / 79 / 107 |
| Firefox 组合恢复后 | 76 / 84 / 66 | 86 / 94 / 74 |

18 组各 300 包顺序、样本和排程完整，无排程空隙，每组 148 至 151 次完整三平面上传。正常组 4 只、恢复组 5 只专用线程均退出。组合版在正常节拍下没有稳定的低延迟优势。[离线时差图](build-contract.md#解码恢复后的点呼计时)按浏览器、轮次和完整清单配对，两端均验证切换、定位和键盘操作。

**解码故障期间持续送音。** [点呼与会议故障试验](../ICP-React/tests/e2e/media-flow.spec.ts)在一通 24 秒的合成呼叫中持续交付 1,200 包 PCMA。分别在第 50、300、550、800 包附近向解码线程注入故障，前三次内部重新初始化，第四次切换线程。按包内音频标记核对顺序，用音频设备时钟统计排程间空隙，用三平面实际上传计画面。每组 5 只专用线程、2 个音频上下文、1 个采集器、2 个对象 URL 全部退出。每个收到的 YUV 帧都已确认。

| 浏览器和场景 | 到达播放器 / 已排程 | 最长排程空隙 ms | 视频上传数 | 最长视频间隔 ms |
| --- | ---: | ---: | ---: | ---: |
| Chrome 点呼 | 1,194 / 1,194 | 80 | 507 | 1,485.2 |
| Chrome 会议 | 1,194 / 1,194 | 116 | 503 | 1,524.6 |
| Firefox 点呼 | 1,175 / 1,175 | 192 | 570 | 364 |
| Firefox 会议 | 1,181 / 1,181 | 176 | 564 | 444 |

已到播放器的样本全部按原序排程。各组仍有 6 至 25 包未到播放器。该版本在原端口自愈期间直接丢弃未就绪的输入，换线程也有在途包风险。不能用恢复后重新开始送音的读数替代故障中的连续性。

## 第一阶段组合验证

2026-12-22，本地多窗口 `026.100.090`。见[实施和稳定观察](stage-one.md)、[构建及上级接入](build-contract.md#第一阶段组合构建)、[从采集到挂断](video-monitor.md#63-设备已打开为什么初始化失败后还会亮着)。本次只在本机空白宿主、工作台和离线模拟器使用。尚未切换上级应用和普通 Demo，也没有访问真实服务器、MSP 或摄像头。

### 运行件和复现边界

- Windows 10.0.26200 x64，Intel Core i7-7700K，可见物理内存 16,347 MiB。Node 26.8.1、npm 11.19.0、Chrome 159.0.8154.108 和 Playwright 配套 Firefox 162.0。两款浏览器串行执行。除特别说明外，数值为单次短测。后台负载、硬件解码可用性、内存回收和浏览器调度均可能影响结果。
- [旧源清单](../ICP-React/build/integrated/source-lock.json) 固定 `f452c4a6a825de2708dd26dd25b78621604b5fa5`。`npm run diff:legacy-source` 逐项核对 39 个文件，变化 0。`npm run verify:upstream` 另核对 `687af2e` 的 100 项样本，含已登记的 5 项差异。原运行锁保留 `aa38235`。新版 `strings_src.properties.xls` 未到位，未替换现有语言资源。当前工作区没有原始还原清单 `restore-eSDK_JS.txt`，本轮未运行 `verify:original`。
- 第一阶段版本目录为 `dist/sdk/integrated-7c94f3bf8a8ee9c41f20/`。`sdk.json` 的 SHA-256 为 `7c94f3bf8a8ee9c41f20d3e0cffa471e9f6caada33da904a0a7884499f735343`。`runtime/` 共 37 份文件、50,184,561 字节。原件保留 29 份，以下 8 份相对 `sdk/multi/js/` 有变化。各自输入摘要见同一份 `sdk.json`。勿将同名旧版文件、压测计量件、React 页面或原生安装程序混入运行目录。

| 路径 | 字节 | SHA-256 |
| --- | ---: | --- |
| `huaweiSDK/ICPSDK_ALL.js` | 314449 | `ffedda53b739e36c055ff69ddd3505c0c5434d70fb48e2b37dad48fe10ee8791` |
| `huaweiSDK/worker.js` | 1212127 | `c407ee7cffb385cec08d030a00009921842e81c3f7496381b1cf017096244865` |
| `msp-plugin.js` | 16614900 | `51d0241a2b2d8ad3a8535b430460ee1d774fad75055baf4da15075717f606315` |
| `worker/rtp.handle.worker.js` | 20280 | `7a0de0213ddaea81fb157dd5204f51c982fe42ac592ebe2bfa597994f4184e21` |
| `worker/video.play.worker.js` | 80886 | `e7a4fb24c08d0eaab9f932db39bbed3262a98b6de7c31568138f8a666dc4ce14` |
| `worker/wasm/sdk.js` | 98296 | `a5bd56bd3aa5d35d3753700086efb54239bf087fa54df6fc7f56382c634ce466` |
| `worker/wasm/sdk.wasm` | 12140368 | `23bf8c106c54eb146fc81df27092ae200b26419d6add9c1833b8e851cf0b2119` |
| `worker/webcodecs.js` | 12289 | `f1239803b0a97202a5f6e99a87ff67b43a74bd2a8e43cfa19ff824434ca25665` |

- `npm run build:integrated` 和 `npm run verify:integrated` 分别从源码生成、只读重算 37 份文件，静态对照 314 项 `dispatch` 签名。`npm run build`、`npm run verify:demo` 核对 3 个页面、70 个锁定文件与整站 80 份回执。临时启动 `4517` 预览，37 份 SDK、3 个入口页与监控模拟器的 GET、HEAD、长度、MIME 和内容摘要相符。缺失 WASM、清单和快照目录三个请求均为 404，测试结束已关闭该进程。
- `npm run test:wall16 -- --integrated --preflight` 仅读取整套文件与系统余量。可用物理内存 6,544 MiB，可提交 7,487 MiB，低于完整 16 路要求的 10,240 MiB，返回 2。未降低保护阈值，未执行完整 16 路三轮和八小时长稳。下面的独立解码、显示和低档逐路测试各有独立口径，不能据此认定 32 GB 现场达标。

### 同一组合版的三种视频负载

1. **16 路独立 WebCodecs 解码和显示。** [浏览器用例](../ICP-React/tests/e2e/integrated-decode.spec.ts) 用每路不同亮度和移动块制作 25 帧 H.264 短片，分别在 16 个原生解码器里循环。360p、540p、720p 编码目标分别为 0.48、1.08、1.92 Mbps。输出到 16 个 320×180 窗口。每组供帧 10 秒、目标每路 25 帧/秒，落后不突发追赶，耗时包括末尾 flush，不含制片和播放器构造。比较逐路输出时标、底色和最后一张亮块，确认所有 `VideoFrame` 以及 16 个解码器均关闭。未经过逐路网络、收包和 WASM 解复用，不能断言实际使用硬件加速。

   第一轮按 37 件组合清单运行。表中间隔为各路相邻解码输出回调间隔的最大值，绘制 P95 为同步绘制调用耗时的第 95 百分位，不含屏幕最终合成。Chrome 输出 NV12，Firefox 输出 BGRX。不同浏览器之间的差异不能归因于某一项算法。

| 浏览器 | 输入 | 每路帧/秒 | 最大间隔 ms | 绘制 P95 ms | 已关闭帧数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 360p | 24.96 | 94.5 | 0.30 | 4,000 |
| Chrome | 540p | 24.77 | 171.6 | 0.30 | 3,968 |
| Chrome | 720p | 24.59 | 218.1 | 0.40 | 3,952 |
| Firefox | 360p | 24.89 | 58.0 | 3.00 | 4,000 |
| Firefox | 540p | 21.09 | 95.0 | 6.00 | 3,392 |
| Firefox | 720p | 14.40 | 114.0 | 9.00 | 2,352 |

2. **16 个窗口仅显示。** [显示用例](../ICP-React/tests/e2e/sdk-wall.ts) 直接提供 16 份不同亮度的已解码 I420，逐批克隆句柄，目标每 40 ms 一批，持续 10 秒。下表为 `npm run test:display -- --integrated`，分别设置 `ICP_BROWSER` 和 `ICP_SDK_WALL_HEIGHT`。两边 360p 均无中间表面，较高三档各借用一个同尺寸表面，停流后全部清零。每路画布和克隆帧分别归还。间隔是相邻整批显示的间隔。

| 输入 | Chrome 每路帧/秒 | 最大间隔 ms | Firefox 每路帧/秒 | 最大间隔 ms |
| --- | ---: | ---: | ---: | ---: |
| 360p | 25.00 | 55.6 | 25.00 | 42 |
| 540p | 24.78 | 127.7 | 25.00 | 42 |
| 720p | 24.64 | 156.0 | 25.00 | 53 |
| 1080p | 13.32 | 232.2 | 24.59 | 65 |

用 `npm run test:display -- --original` 在相同设备和显示条件复测锁定原件。720p 原件 Chrome 23.49、Firefox 24.79 帧/秒，1080p Firefox 21.93。**Chrome 1080p 原件运行中触发保护**，监测约 4.6 秒处系统可提交余量降至 2,738 MiB，低于 3,072 MiB 底线，退出码 2，没有完成样本。组合版同条件完成，最低 6,366 MiB。系统余量包括其它进程，不等同于浏览器用量。未放宽保护，不能计算该项相对帧率增幅或据此断定现场崩溃原因。

在 720p 和 1080p 的已完成组里，原件仅显示时也创建了 16 个没有实际解码输入的页端解码器和 16 张中间画布，组合版创建 0 个页端解码器和 1 张中间画布。Chrome 组合版 540p、720p、1080p 最大批间隔分别始于第 4、3、1 批。首秒后重新统计，最大间隔分别为 54.9、56.0、107.1 ms，1080p 仍存在持续的绘制压力。每次绘制回收帧句柄，不代表浏览器的图形命令已经执行完毕。

3. **逐路 RTP、WASM 解复用、解码和绘制。** [分档测试](../ICP-React/tests/e2e/stream-ladder.ts) 使用本地合成同源视频 H.264、25 帧/秒、4 Mbps、每 50 帧一个关键帧、无音频。每路独立媒体连接、解复用、解码与绘制，复用同一份合成内容。用校时后的合成源和 SDK 自己的 131 回执。以下为批次 21，各档约 10 秒。最慢一路按采样区间内已绘帧数计算，起止边界可能多计一两帧。跳过是收到却未绘制的数量，不含源头未产生或解码前已丢弃的帧。

| 浏览器 | 输入 | 1 / 2 / 4 路各档最慢帧/秒 | 4 路全出图 ms | 4 路最大绘制间隔 ms | 1 / 2 / 4 路各档跳过 |
| --- | ---: | --- | ---: | ---: | --- |
| Chrome | 720p | 25.05 / 25.03 / 24.99 | 340 | 147 | 0 / 0 / 0 |
| Chrome | 1080p | 25.05 / 24.99 / 25.02 | 396 | 135 | 0 / 0 / 0 |
| Firefox | 720p | 24.95 / 25.01 / 24.97 | 587 | 58 | 0 / 0 / 2 |
| Firefox | 1080p | 25.00 / 25.01 / 21.01 | 671 | 100 | 0 / 0 / 2 |

各档停止确认分别为 2、4、8，逐路帧关闭配平，残留为 0。Firefox 4 路 1080p 低于目标，分开记录解码产量与绘制跳过量。Chrome 16 路 1080p 仅绘制也低于目标。Firefox 720p 已解码 I420 可接近目标，但独立解码并绘制 BGRX 时低于目标，不能用两组帧率直接相减来计算纯解码耗时。优先在目标机器比较实际码流、像素格式、窗口尺寸和逐路长间隔，不默认替用户降分辨率、降低画质或更改服务器请求。

另以批次 22 把最高档设为 9 路，按相同输入再次完成 1、2、4 路。下表中 4 路的绘制跳过是整组合计，未关闭帧与残留均为 0，停止确认均为 8。Firefox 在 1080p 下两轮均未达到每路 25 帧/秒。

| 浏览器 | 输入 | 4 路最慢帧/秒 | 4 路最大绘制间隔 ms | 4 路跳过 | 进入 9 路前系统可提交 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 720p | 25.05 | 54 | 4 | 6,482 |
| Chrome | 1080p | 25.00 | 55 | 0 | 6,372 |
| Firefox | 720p | 25.05 | 59 | 0 | 6,597 |
| Firefox | 1080p | 20.32 | 93 | 2 | 6,507 |

**四项 9 路测试跳过，未测得 9 路帧率。** 该档要求系统可提交余量至少 7,552 MiB。Playwright 进程正常退出但标注跳过，需用[观察摘要](stage-one.md#怎样复测同一版本)确认各档均有实测数据。

### 十六路独立解码的最终对照

使用本次 `integrated-7c94f3bf8a8ee9c41f20` 和锁定多窗口原件 `original-74efaea7f66027507dd8`，按[同条件步骤](stage-one.md#旧版与新版本机对照)做两轮。下列每格均为**原件 / 组合版**。A 轮先测原件，B 轮先测组合版。每项分别制片，输入参数、画面形式和软件环境相同，编码结果不保证逐字节一致。每组 10 秒，目标每路 25 帧/秒，含最后排空的耗时。Chrome 均输出 NV12，Firefox 均输出 BGRX。

**另有一次原件中止。** A 轮 Firefox 540p 第一次运行时，第 16 路在投帧后 4,324 ms 达到 26 个未取走的解码输入。已送 109 帧、已出 82 帧，系统采样可提交最低 5,937 MiB，未触发内存底线。按原规则立即中止，保留中止报告和日志。未调整门槛，在相同条件下完整重测这一组。下表使用重测值，合计 24 组完整、1 组中止，不能把中止组计作成功或当成零帧率。

| 浏览器 | 输入 | A 每路帧/秒 | B 每路帧/秒 | A 最大间隔 ms | B 最大间隔 ms |
| --- | --- | --- | --- | --- | --- |
| Chrome | 360p | 24.96 / 25.00 | 25.00 / 24.99 | 57.0 / 62.1 | 60.1 / 76.4 |
| Chrome | 540p | 24.97 / 24.71 | 25.00 / 24.74 | 97.8 / 168.7 | 91.3 / 169.6 |
| Chrome | 720p | 24.98 / 24.75 | 24.98 / 24.61 | 73.4 / 191.6 | 81.5 / 228.7 |
| Firefox | 360p | 24.84 / 24.85 | 24.90 / 24.88 | 68.0 / 68.0 | 65.0 / 64.0 |
| Firefox | 540p | 19.31 / 19.89 | 18.97 / 20.19 | 86.0 / 103.0 | 95.0 / 121.0 |
| Firefox | 720p | 11.21 / 13.66 | 11.36 / 13.80 | 140.0 / 140.0 | 138.0 / 127.0 |

第 B 轮进一步区分启动和持续播放。起点从投帧开始计，最大间隔可以发生在最后排空时。首秒后只取前后两个输出都在第 1,000 ms 之后的间隔。按每路单独计算 P95，再取 16 路中的最大值。已关闭帧为 16 路合计，各组与实际送入数一致，解码器均关闭 16 个。落后时不会突发补发，少于 4,000 帧不能直接当作泄漏。

| 浏览器 | 输入 | 最长间隔起点 ms | 首秒后最大间隔 ms | 首秒后最慢一路 P95 ms | 已关闭帧数 |
| --- | --- | --- | --- | --- | --- |
| Chrome | 360p | 136.8 / 64.5 | 55.3 / 54.8 | 52.3 / 52.5 | 4000 / 4000 |
| Chrome | 540p | 133.7 / 141.9 | 58.6 / 55.5 | 53.4 / 52.9 | 4000 / 3968 |
| Chrome | 720p | 171.3 / 61.3 | 54.3 / 83.2 | 50.8 / 52.0 | 4000 / 3952 |
| Firefox | 360p | 6105.0 / 607.0 | 65.0 / 60.0 | 49.0 / 49.0 | 4000 / 4000 |
| Firefox | 540p | 6024.0 / 4719.0 | 95.0 / 121.0 | 69.0 / 64.0 | 3072 / 3248 |
| Firefox | 720p | 10123.0 / 359.0 | 138.0 / 105.0 | 115.0 / 93.0 | 1872 / 2256 |

解码器输入队列和实际等待分开计量。队列峰值取每次 `decode` 后的观察值，投帧到回调的耗时按同一帧时间戳配对，按页内单调钟计时。下表的输出 P95 含启动阶段，取每路第 95 百分位中最大的值。解码器取走输入后仍在处理的帧、同线程其它窗口的绘制和回调调度都可能影响后者。

| 浏览器 | 输入 | A 队列峰值 帧 | B 队列峰值 帧 | A 输出 P95 ms | B 输出 P95 ms |
| --- | --- | --- | --- | --- | --- |
| Chrome | 360p | 1 / 1 | 1 / 1 | 8.0 / 6.8 | 7.0 / 6.9 |
| Chrome | 540p | 1 / 1 | 1 / 1 | 8.9 / 10.7 | 10.3 / 10.7 |
| Chrome | 720p | 1 / 1 | 1 / 1 | 9.7 / 21.2 | 9.1 / 21.8 |
| Firefox | 360p | 1 / 1 | 1 / 1 | 34.0 / 31.0 | 37.0 / 31.0 |
| Firefox | 540p | 2 / 2 | 2 / 1 | 155.0 / 169.0 | 163.0 / 99.0 |
| Firefox | 720p | 3 / 3 | 3 / 3 | 375.0 / 300.0 | 376.0 / 257.0 |

- Chrome 在 540p 和 720p 下，两轮组合版的最大间隔均长于原件，最长等待都出现在启动期。720p 首秒后组合版最慢一路的间隔 P95 是 53.5、52.0 ms，原件为 50.0、50.8 ms。组合版最大间隔仍有 77.0、83.2 ms。两轮 720p 首秒后检查可见画布共 113、112 次，累计同步等待 593.8、603.4 ms，原件未做该检查。540p 两轮各 75 次，合计各 198.2、203.9 ms。见下方[同步检查的取舍](#多窗口缩放与主线程等待)。
- Firefox 在 720p 两轮中组合版都多约 2.4 帧/秒，输出 P95 分别缩短 75、119 ms，仍低于每路 25 帧/秒。两版队列峰值均仅 3 帧，无法据此计算真实延迟。540p 组合版平均帧率略高，但最大间隔两轮都更长，输出 P95 也未一致改善。上述两档组合版首秒后读回在各轮合计 1～3 ms，受浏览器计时精度限制。
- 两端 360p 都接近目标。没有降低上级请求的画面规格。两轮短测无法量化设备、编码器输出、浏览器调度等因素的误差，不能由此承诺真实 16 路帧率、端到端时延或现场无崩溃。

**补测排队中止的记录。** 针对首轮原件的反例，新增[脱敏计数](../ICP-React/build/integrated/decode-queue.ts)与[汇总检查](../ICP-React/tests/unit/integrated-observations.test.ts)。仅对独立 Chrome 测试文档模拟第 16 路不取走输入，其他 15 路正常运行。该路在 1,000 ms 时已送 26、已出 0。测试按预期返回 1，16 个解码器均关闭，文档内剩余画布为 0。中止文件记录 26 帧队列和通道，汇总拒绝将它当作成功。这个反例在临时目录运行，未写入本次性能采样目录。早期原件中止记录的通道与帧数取自同轮日志，未追改历史 JSON。

### 调整画布检查时机前的原件对照

以下保留组合版 `integrated-69a986eada8e40e636f3` 的调整前数据，用于定位主线程等待。首轮单独测量后，另做两轮[同条件对照](stage-one.md#旧版与新版本机对照)，24 组均正常完成。下列每格均按**原件 / 组合版**排列。第 A 轮先跑原件，第 B 轮先跑组合版。每次用相同配置重新生成 16 份带移动块的 H.264 短片，未锁定每个压缩包的字节。两版在 Chrome 均输出 NV12，在 Firefox 均输出 BGRX。每组 10 秒，目标每路 25 帧/秒。相邻输出间隔按页面单调时钟计算，包含同一线程处理其他窗口的等待。

| 浏览器 | 输入 | A 每路帧/秒 | B 每路帧/秒 | A 最大间隔 ms | B 最大间隔 ms |
| --- | --- | --- | --- | --- | --- |
| Chrome | 360p | 24.99 / 24.96 | 25.00 / 24.99 | 54.5 / 65.3 | 55.9 / 68.3 |
| Chrome | 540p | 25.00 / 24.79 | 25.00 / 24.78 | 62.1 / 159.0 | 67.3 / 154.7 |
| Chrome | 720p | 24.99 / 24.69 | 24.97 / 24.73 | 159.6 / 210.3 | 75.8 / 169.6 |
| Firefox | 360p | 24.86 / 24.86 | 24.85 / 24.91 | 60.0 / 56.0 | 57.0 / 57.0 |
| Firefox | 540p | 20.38 / 20.88 | 19.73 / 20.81 | 84.0 / 85.0 | 83.0 / 81.0 |
| Firefox | 720p | 12.03 / 14.56 | 11.84 / 14.25 | 141.0 / 107.0 | 152.0 / 114.0 |

第 B 轮增加分段记录。最长间隔起点从开始投帧计时。首秒后只取一对回调均已过 1,000 ms 的间隔。先按各路独立计算 P95，再列出 16 路中的最大 P95，以免其它窗口掩盖较慢一路。表中已关闭帧为 16 路合计，与实际投帧数配平。落后后不突发补发，少于 4,000 帧不代表有帧未关闭。

| 浏览器 | 输入 | 最长间隔起点 ms | 首秒后最大间隔 ms | 首秒后最慢一路 P95 ms | 已关闭帧数 |
| --- | --- | --- | --- | --- | --- |
| Chrome | 360p | 131.6 / 61.1 | 55.2 / 55.9 | 52.7 / 52.8 | 4000 / 4000 |
| Chrome | 540p | 132.7 / 134.5 | 56.4 / 91.0 | 52.6 / 65.6 | 4000 / 3968 |
| Chrome | 720p | 171.1 / 103.8 | 55.1 / 104.3 | 51.7 / 70.8 | 4000 / 3968 |
| Firefox | 360p | 490.0 / 1964.0 | 56.0 / 57.0 | 48.0 / 48.0 | 4000 / 4000 |
| Firefox | 540p | 141.0 / 9275.0 | 83.0 / 81.0 | 65.0 / 61.0 | 3184 / 3360 |
| Firefox | 720p | 72.0 / 741.0 | 137.0 / 106.0 | 106.0 / 89.0 | 1936 / 2320 |

- 两端 360p 均接近目标。Chrome 组合版 540p、720p 两轮的最长间隔都大于原件。第 B 轮的最大间隔始于首秒内，首秒后 P95 仍分别多 13.0、19.1 ms。平均帧率相近仍可能有顿挫，应继续对照同一帧的解码输出、绘制等待与图形队列。
- Firefox 组合版 540p、720p 两轮帧率均高于原件，720p 首秒后最大间隔也缩短，但两档仍低于 25 帧/秒。样本只有两轮，且只走浏览器原生解码和显示。设备、编码器输出、后台调度及像素格式均影响结果，不能由此许诺现场帧率或判断网络表现。

### 多窗口缩放与主线程等待

**同一浏览器会出现“平均速度接近目标，但偶尔顿一下”。** 16 路分开送帧时，一次同步检查会让同页其它路的回调一起等。下面是[首轮独立解码](#同一组合版的三种视频负载)的分段统计，`getImageData` 由[浏览器测试](../ICP-React/tests/e2e/integrated-decode.spec.ts)在每个可见画布上临时计时。只取投帧 1,000 ms 后开始的原点单像素检查，统计整个页面，排除末尾核对亮度与移动块的读回。最长间隔和 P95 则是 16 路中各自最大的值。计时精度可能让小于 1 ms 的操作显示为 0。

| 浏览器 | 输入 | 首秒后最大间隔 ms | 最慢一路 P95 ms | 检查次数 | 累计同步用时 ms | 最长单次 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 360p | 56.3 | 52.1 | 0 | 0 | 0 |
| Chrome | 540p | 59.9 | 53.4 | 75 | 223.1 | 22.8 |
| Chrome | 720p | 83.8 | 55.5 | 112 | 754.7 | 58.9 |
| Firefox | 360p | 58.0 | 47.0 | 0 | 0 | 0 |
| Firefox | 540p | 71.0 | 59.0 | 48 | 4 | 1 |
| Firefox | 720p | 114.0 | 91.0 | 58 | 0 | 0 |

开发时以 `integrated-69a986eada8e40e636f3` 做过独立的绘图时序实验。它与本次版本对比只有播放器内容不同。用本机浏览器在测试页记录原时机、增加检查次数、绘制前后、空闲回调和小区域复制。下表为 NV12 需要中间画布时的两种时机，其他条件按上述十秒用例控制。每格依次是**触及像素上限才检查 / 有空档时提前检查**。两轮 720p 交换先后顺序。临时探针与完整浏览器套件开销不同，只用于选择实现。

| Chrome 输入 | 首秒后同步用时合计 ms | 最慢一路间隔 P95 ms | 首秒后最大间隔 ms | 系统最低可提交 MiB |
| --- | --- | --- | --- | --- |
| 540p | 1,029 / 202 | 52.3 / 53.5 | 55.2 / 57.7 | 6,352 / 6,371 |
| 720p 第一轮 | 2,395 / 534 | 66.5 / 52.3 | 88.2 / 79.0 | 6,283 / 6,336 |
| 720p 第二轮 | 1,803 / 597 | 71.9 / 52.8 | 79.9 / 84.8 | 6,267 / 6,300 |

- [选用的实现](../ICP-React/src/sdk/noplugin/lifecycle/canvas-load.ts)只在需要中间画布且已达到原预算四分之三时，利用已有的 8 ms 空档提前检查本批已绘制的目标。连续提交仍受原来的上限保护。没有新增定时器、复制完整画面或长期保存帧。两组累计等待均下降，单次最长间隔不一定缩短。Chrome 启动时仍有长间隔，改动没有消除所有卡顿。
- 另一组 720p 对照中，直接加倍检查次数使累计等待从约 2.4 秒增至 4.5 秒。使用 `requestAnimationFrame` 或 `requestIdleCallback` 的临时实验分别约 4.1 和 4.5 秒。小区域 `VideoFrame.copyTo` 返回 Promise，构造及发起复制仍累计占用约 3.9 秒。这些方案均未进入运行件。强行缩小中间画布或省去 YUV 颜色转换也未采用。
- Firefox 的 BGRX 可直接缩小，正式实现沿用原时机。把提前检查也用于直接缩放的临时探针有一次在 540p 触发解码排队保护，提示中未列出解码错误。后面同条件重跑两次和原时机一次均完整结束。不能确定单次异常原因。已将测试的排队超限和解码错误分开报告，超限时列出通道、时刻、峰值、已送和已出数量。25 帧代表一秒的输入量，不能按此推断实际阻塞时长。

### 兼容、画质与设备退出

- 两款浏览器的 `node tests/baseline/verify.ts --integrated`（Firefox 加 `--firefox`）均通过。实测后加入窗口的上下文和回调、四种解码启动、重建恢复、逐级降档、2D 与 WebGL 绘制、旋转和窗口重挂。3 批各 16 个窗口共 48 个 WebGL 上下文均能绘制和释放。这里共用合成帧，不计为逐路解码。
- `npm run test:integrated -- --trace=off` 两端各通过 30 项。[第三方空白宿主](../ICP-React/tests/e2e/sdk-runtime.spec.ts) 按原顺序加载脚本，`window` 和 `wssflow` 各 12 种调用不依赖免插件播放器与 WASM，`explore_more` 按原方式载入。离线端口只回送合成数据。另测 16 路等待中逆序挂断、半数启动失败后补位、同号重开、输出时断链和主从页面关闭。缺少 `explore_one` 的完整单窗口包，只核对既有边界，不声明已通过单窗口联调。
- 以 `ICP_BROWSER=chrome` 和 `firefox` 分别跑 `npm run test:integrated-ui` 各 40 项通过，`npm run test:integrated-bridge` 各 36 项通过，均无跳过。覆盖多标签登录与继承、重复监控拒绝、轮巡与补位、两种插件的重复调用和持续通知、独立 UMP、点呼与会议切换、首包内停止、收包与降级、保活重开和异常回滚。三个套件共享部分检查，不能将执行总次数当作不同业务数。
- [组合链路短测](../ICP-React/tests/e2e/media.spec.ts)的单路浏览器原生解码、单路 WASM 解码与双路原生解码均有出图。Chrome 记录的首帧分别为 372、428、408 / 450 ms，Firefox 为 621、790、627 / 690 ms。各组停流后专用线程数为 0，使用线程解码时页面没有创建闲置视频解码器。[模拟器计时](../ICP-React/vendor/sdk/js/mock-monitor.js)从合成源就绪后、载入打包链前的 `tStart` 开始，到播放器收到首个解码输出为止。它不含制片、真实网络和显示器最终合成。
- [二维画质](../ICP-React/tests/e2e/integrated-color.spec.ts) 在 540p、720p、1080p 下，取 BGRX、RGBX、I420 与真实 H.264 解码输出，原件和组合在同一浏览器使用同一输入的克隆。各 48 组最终像素均无差异，退出后中间画布保留数为 0。[软件帧 WebGL 上传](../ICP-React/tests/e2e/yuv-upload.spec.ts) 各 20 组差异为 0。合规的三个平面只在同步绘制期间借用，外部渲染器仍取独立副本。这些用例验证给定画面样本，未评估真实弱网、运动细节、HDR 或所有显卡的画质。
- [采集失败回归](../ICP-React/tests/e2e/integrated-capture-release.spec.ts) 最初在 Chrome 复现了失败回调触发时仍有一条在用音轨、设备监听，部分路径还留有回调编号或预览。调试上下文构造抛错另留下 45,000 像素的画布。修复后两端分别模拟函数注册、编码启动、预览、成功回调和初始化重试，`onError` 内的本代资源已全部撤销，立即重开只留新对象，宿主按钮不受影响。换麦失败保留通话共用槽位，最终挂断后归零。旧录音器停止抛错仍会关闭。
- 合成摄像头上行试两轮。Chrome 支持轨道处理器及编码器，22 次场景未报错，回收探针可达 0。Firefox 当前没有同一轨道处理器，8 次回退场景未报错，未取得同口径可达数。未使用物理摄像头或麦克风。

### 原生编解码与录音内存

1. 本机另有计量缓存，执行独立 SDK 套件时设置 `ICP_NATIVE_METRICS=1`。新检出默认只测真实运行件和锁定原件。要复核分配器，需按[原生复编说明](build-contract.md#页端原生编解码实验)准备测量件，不能用它替换交付文件。
2. [上行编码与下行解码](../ICP-React/tests/e2e/camera-encoder.spec.ts) 在两端得到相同结果。16 轮编码对照的分配器在用字节由 144 增至 179,185,024，修正组结束回到 144。32 轮页端解码对照由 144 增至 51,624,368，修正组回到 144。这是独立计量模块的在用字节，和进程私有提交及 WASM 线性内存容量分别统计。
3. 非计量运行件与原件的 253 个上行包逐包长度、顺序、类型计数和内容摘要一致，摘要 `49b9fa4c7ce120101ea7a8c1452336600458b82532c97ef743564abe39c44aff`。回环产生 48 个音频和 15 个视频输出。原页端堆 512 MiB，组合页端初始 64 MiB。独立回环在两段之间额外申请 64 MiB 后由 67,108,864 扩至 87,425,024 字节，原视图分离，后续数据和时间戳一致。
4. [重复开通与透传重入](../ICP-React/tests/e2e/sdk-decoder.spec.ts) 各创建并关闭 99 个音频上下文，共用三个解码回调槽。130 次初始化中最后一个消费者退出 34 次，没有无效调用。另一次在 PCM 回调中主动使内存由 67,108,864 扩至 81,264,640 字节，确认旧视图已分离，回调内挂断、抛错和同号重开仍按原顺序。
5. `node --expose-gc tests/baseline/recording.ts` 以 8 kHz 单声道 Int16 合成约半小时的完整输入批次。导出前主动回收后，统计 V8 堆和 ArrayBuffer 增量，随后逐个核对导出样本。以下为 MiB。未打开声卡，不能解释为浏览器进程或半小时实时时长的测量。

| 每次样本数 | 总样本数 | 变化电平逐包 | 变化电平合并 | 全零合并 |
| ---: | ---: | ---: | ---: | ---: |
| 128 | 14,400,000 | 49.81 | 27.76 | 0.07 |
| 160 | 14,400,000 | 45.51 | 27.76 | 0.07 |
| 320 | 14,400,000 | 36.45 | 27.76 | 0.08 |
| 682 | 14,399,748 | 31.68 | 27.76 | 0.08 |

录音继续支持同步完整导出，非零 PCM 本身约 54.93 MiB/小时，导出还需同长副本，不能承诺长通话内存恒定。主动读取或覆盖 `pcmBuffer`、外部接管回调时继续按旧逐包数组工作。调试下载另外留存数据。

### 声音调度与原接口对照

- [采样对照](../ICP-React/tests/unit/integrated-pcm-samples.test.ts) 用锁定的旧录音器实现在 8、44.1、48 kHz 及开关压缩两种状态下核对降采样、按键混音、量化、音量、时长与回调序号。16 个按键、忽略字符、无效输入及未开设备的返回值和频率一致。新录音器不向控制台输出按键和可反推输入的频率。
- 独立播放器向下转发 `flushTime: undefined` 造成宿主收到未定义的刷新间隔。修复前两项断言失败，修复后缺省、显式 20 ms、0、30 ms、自定义结束回调共六种组合均通过。只对未定义值补 20 ms。原业务已显式传该值，不能将独立播放器的这个问题直接认定为现场音频延迟的原因。
- [中英文语音提示](../ICP-React/tests/e2e/sdk-speech.spec.ts) 每轮分别发出 515 和 261 包。两端连续交付与中断 1,200 ms 后恢复，通知数和字节全部匹配，尾部 160 个样本均提交。连续交付未缩短播放副本，首段排程延迟 Chrome 82 / 114 ms、Firefox 98 / 82 ms。长中断后播放副本分别缩短约 1,112 / 1,123 ms 和 1,112 / 1,111 ms，入队与排程预算会造成实际漏听，须单独观察语音可懂度。此处是本地排程，未测设备实际出声。
- [麦克风输入](../ICP-React/tests/e2e/capture-race.spec.ts) 的两条合成路径均在两端运行。8 kHz 的音频线程每批 128 个样本。Chrome 连续录入 33,664 个样本，送出 210 个完整编码包，Firefox 连续录入 33,792 个样本，送出 211 个完整编码包。48 kHz 主线程回退每批降采样为 682 个，两端均连续录入 34,100 个样本，送出 213 个完整包。录音导出包含未满 160 个样本的末尾，两款浏览器各组比对差异为 0。主动换麦时只清除编码入口中属于上一个设备的 159 个未发样本，首包 160 个新样本全部来自本次输入，旧数据 0 个，挂断后无迟到上行。

- [弱音还原](../ICP-React/tests/e2e/weak-audio.ts)为验证一次交付的完整采样，单独用 1.5 秒预算送入 1.2 秒弱正弦，随后送同峰值噪声。两端在 48 kHz、44.1 kHz 离线渲染均测到 200 Hz。每端 120 次透传，样本差异 0，挂断时 37 个播放节点全部断开，迟到调用 0。该组验证弱音和挂断，不代表默认 350 ms 预算能够保留 1.2 秒的积压。

#### 同轮音频回环对照

按[复测步骤](stage-one.md#点呼延迟和反复开停怎么复测)，[本地回环](../ICP-React/tests/e2e/audio-loop.ts) 从合成起音到播出节点所排时刻计时，未计外网、MSP、扬声器和麦克风的物理延迟。每组 6 次起音，PCMA 持续音 440 Hz，在第二次起音期间暂停交付。表中为后 4 次起音的排程范围，单位 ms。有效音调缺失按 8 kHz 单声道每 10 ms 窗口统计至少一个样本超过满幅 1% 的时长差，边缘有约一个窗口误差。两版均不改变上级已透传的包。

| 浏览器 | 暂停 ms | 原件 / 组合暂存包 | 原件排程 ms | 组合排程 ms | 原件 / 组合播放提前量峰值 ms | 原件 / 组合有效音调缺失 ms |
| --- | ---: | ---: | --- | --- | ---: | ---: |
| Chrome | 120 | 7 / 5 | 248～256 | 194～197 | 218 / 130 | 0 / 0 |
| Chrome | 1,200 | 61 / 61 | 1,330～1,333 | 197～199 | 1,306 / 130 | 0 / 960 |
| Firefox | 120 | 7 / 6 | 285～299 | 216～217 | 226 / 130 | 0 / 0 |
| Firefox | 1,200 | 60 / 60 | 1,331～1,343 | 221 | 1,274 / 130 | 0 / 930 |

短暂停期间两版攒下的包数不同，受起点、调度和音频线程批量交付影响，不把数十毫秒的差值全部归因于播放器。长中断同浏览器两版暂存包数相同。

**长中断恢复有漏听代价。** 连续语音超过本地等待预算时，一部分旧声音不会送到扬声器。已送达上级的 PCM 保留原字节。不能把本次结果扩大为现场 1～2 秒延迟已消除，尤其需要核对弱网长句和实际声卡听感。原件在该场景保留了完整测试音调，但后续四次起音仍受此前的积压影响。需要研究保音时可查早期独立实验，本阶段不主动修改上级配置、码率或服务器行为。

不施加暂停时，六次起音的排程范围如下。编码类型和回退路径不同，组合版并非每项都更快。两端各组关闭计数与创建计数相同，晚到回调为 0。

| 输入 | Chrome 原件 / 组合 ms | Firefox 原件 / 组合 ms |
| --- | --- | --- |
| PCMU，0 | 128～136 / 138～141 | 149～153 / 163 |
| PCMA，8 | 137～143 / 137～143 | 152～155 / 170～173 |
| AMR-NB，114 | 144～152 / 144～149 | 166～169 / 169 |
| PCMA，8，主线程回退 | 163～180 / 149～173 | 147～154 / 150～154 |

#### 主线程阻塞与带底噪的长音

同一组 PCMA 回环再分两种情况。表中仍为**原件 / 组合版**。起音范围只取中断恢复后的四次。每次都核对 RTP 序号、采样时标、编码类型和交付数，每包解码 160 个样本，六次起音在采集、解码和排程三处均可识别。接收数是各自发送后全部收到的包数，两版的采集截止时刻可能差一包。

**只阻塞页面主线程。** 在隔离文档让主线程持续工作，合成音频源由浏览器音频线程推进。实测持续时间四舍五入为 120 或 1,200 ms。测试端口不主动暂存，交付受页面调度延后。第二次起音用 440 Hz 正弦持续 1.75 秒。

| 浏览器 | 阻塞 ms | 接收包数 | 原件排程 ms | 组合排程 ms | 提前量峰值 ms | 有效音调缺失 ms |
| --- | ---: | --- | --- | --- | --- | --- |
| Chrome | 120 | 268 / 267 | 229～243 | 188～199 | 202 / 130 | 0 / 0 |
| Chrome | 1,200 | 268 / 268 | 1,314～1,325 | 195～206 | 1,290 / 126 | 0 / 950 |
| Firefox | 120 | 267 / 267 | 255～269 | 235～240 | 202 / 130 | 0 / 0 |
| Firefox | 1,200 | 267 / 268 | 1,346～1,360 | 221～224 | 1,290 / 130 | 0 / 960 |

**只暂停编码包交付。** 改用 200 Hz 正弦并混入固定种子、峰值约满幅 0.35% 的底噪，第二次起音延长到 9.75 秒。底噪低于本次起音检测的 1% 门槛，但会影响数字静音判定。恢复时按原顺序一次性送入暂存包。

| 浏览器 | 设定暂停 ms | 实际暂停 ms | 暂存包数 | 原件排程 ms | 组合排程 ms | 有效音调缺失 ms |
| --- | ---: | --- | --- | --- | --- | --- |
| Chrome | 120 | 135 / 126 | 6 / 5 | 245～259 | 209～217 | 0 / 0 |
| Chrome | 1,200 | 1,201 / 1,210 | 61 / 60 | 1,317～1,331 | 211～214 | 0 / 1,090 |
| Firefox | 120 | 120 / 121 | 6 / 5 | 250～263 | 235～236 | 0 / 0 |
| Firefox | 1,200 | 1,201 / 1,200 | 60 / 60 | 1,320～1,323 | 253～264 | 0 / 1,060 |

- 带底噪时每组完整收发 667 或 668 包。长中断原件排程提前量峰值 Chrome 为 1,290 ms，Firefox 为 1,258 ms，组合版都是 130 ms。短中断每组有效音调缺失为 0。两类补测共 16 组，每组均有 2 个受测音频上下文创建并关闭，晚到回调、无效包和播放错误均为 0，合成源另行关闭。
- 长中断后，组合版解码与排程副本的频率估计分别为 Chrome 199.34 / 199.26 Hz 和 Firefox 198.86 / 198.74 Hz。估计方法是用有效音窗内计到的周期数除以有效时长，有边界量化误差。频率接近不能证明词句完整。[周期重叠](../ICP-React/src/sdk/audio/period-overlap.ts)会缩短匹配的波形，超过[本地播放预算](../ICP-React/src/sdk/noplugin/lifecycle/call-audio.ts)还会舍弃积压样本。这里统计两种处理合计影响的有效音调时长，不能把全部差额解读为传输丢包或缺失相同时长的人声。

### 重复监控、视频电话和会议

每轮按监控、视频电话、会议顺序交替开停，奇数轮出图后停，偶数轮建链中停。使用[打包产物的媒体用例](../ICP-React/tests/e2e/media-flow.spec.ts)并检查原释放流程后的线程数，另在静置期间核对累计计数。仅模拟本地媒体及设备，未登录实际业务系统。

- 每款浏览器 8 轮 24 次中有 12 次提前释放，12 个播放器和 8 个采集器均停止。50 个专用线程全部关闭，其中 38 个已启用私有端口的线程全部确认，12 个未启动线程已停止。13 个音频上下文全部关闭，25 个对象地址全部撤销。
- Chrome 收到 457、绘制 456、关闭 457 帧，Firefox 收到、绘制、关闭均为 443 帧。所有轮次剩余线程 0，静置 3、10、20、30 秒均无活动专用线程和定时器，停止后采样计数稳定。只要求交付的帧全部关闭，不要求过时帧全部绘制。
- Chrome 上述四个时点的浏览器进程私有提交约 689、674、673、671 MiB，工作集约 736、721、715、711 MiB。页端复用的堆容量仍为 64 MiB。Firefox 未取得相同口径的进程内存读数，不能记为零。系统缓存和其它进程会影响读数。

#### 24 轮扩展复测

`ICP_CALL_ROUNDS=24`、`ICP_CALL_COOL_SECONDS=60`。两端各完成 72 次开停，其中 36 次提前释放。下列计数包含预热时先建立又关闭的两只专用线程和一个音频上下文。原释放流程后的每次残留数均为 0，静置 3、10、20、30、60 秒均无新会话或新增资源，计时器为 0。Chrome 该项约 2.6 分钟，Firefox 约 2.5 分钟，不替代长时间稳定运行。

| 浏览器 | 收到 / 绘制 / 关闭帧 | 线程关闭 / 创建 | 停止确认 / 端口 | 未启动已撤销 | 音频关闭 / 创建 | 对象地址撤销 / 创建 |
| --- | --- | --- | --- | ---: | --- | --- |
| Chrome | 1,295 / 1,295 / 1,295 | 146 / 146 | 110 / 110 | 36 | 37 / 37 | 73 / 73 |
| Firefox | 1,249 / 1,249 / 1,249 | 146 / 146 | 110 / 110 | 36 | 37 / 37 | 73 / 73 |

每端 36 个已挂载播放器和 24 个采集器全部停止。Chrome 进程私有提交从静置第 3 秒约 664 MiB 到第 60 秒约 642 MiB，工作集从约 710 到 685 MiB。本轮没有观察到停流后计数继续增加，不能据此排除长时间浏览器缓存累积、设备驱动或真实网络引发的崩溃。

### 播放器模块与页端预热

Chrome 空白宿主，无 UI、无开流、无真实设备、不强制垃圾回收。用 `ICP_MEMORY_IDLE_SECONDS=5`，分 `ICP_MEMORY_PRELOAD=auto` 和 `hold` 跑 `npm run test:memory` 与 `npm run test:memory -- --integrated`。每种条件单独启动浏览器，统计本次浏览器各进程私有提交 / 工作集合计，单位 MiB，四舍五入。`hold` 只暂缓空闲任务，之后显式调用原来的 `loadWasm()`，交付版保留预热时机。

| 组别 | 导入后静置 5 秒 | 加载就绪 | 复用后静置 5 秒 | 换页后静置 5 秒 | 关页后静置 5 秒 |
| --- | --- | --- | --- | --- | --- |
| 原件自动 | 815 / 508 | 815 / 508 | 815 / 508 | 818 / 513 | 141 / 274 |
| 组合自动 | 334 / 477 | 334 / 478 | 332 / 477 | 336 / 481 | 129 / 276 |
| 原件暂缓 | 235 / 436 | 811 / 505 | 811 / 505 | 815 / 511 | 144 / 277 |
| 组合暂缓 | 271 / 470 | 331 / 471 | 331 / 471 | 334 / 477 | 143 / 274 |

首轮自动预热后两组的私有提交相差 481 MiB，包含整个浏览器实例，不能直接套用为每路内存节省。实际工作集差距只有 31 MiB。暂缓时组合导入阶段还多 36 MiB，换页后浏览器不一定立刻归还缓存。

交换运行顺序后，先测原件，再测组合版。初始空白页分别为 201 / 399 和 199 / 397 MiB。自动预热并静置 5 秒后，原件为 820 / 512 MiB、组合版为 329 / 471 MiB，复用后静置数值不变。关页后分别为 126 / 273 和 126 / 271 MiB。两轮预热后的私有提交降幅为 481 和 491 MiB，工作集降幅为 31 和 41 MiB。两轮仅比较固定阶段的总量，不能由差额推断长期运行有无泄漏。

### 干净检出与结果复核

1. 工作区和隔离目录各执行 `npm run check`。TypeScript、ESLint、Prettier、67 个文件中的 402 项单测、91 份锁定输入及原协议检查全部通过。新测试覆盖源码边界、同号重开、设备迟到、分帧恢复、录音、首秒后间隔、解码队列超限、投帧到输出的延迟以及单次开停后的资源配平。
2. 只从 Git 暂存内容检出 `ICP-React`，538 份工程文件与暂存区、工作区逐字节一致。其中 43 份新增快照与编解码供件共 38,652,126 字节。隔离目录初始没有同级 `eSDK_JS`、`node_modules`、工程内 `.cache` 和之前的 `dist`。先从本机 npm 包缓存运行 `npm ci --offline --ignore-scripts --no-audit --no-fund`，安装 269 个包。在没有构建结果时单独执行 `verify:integrated`，提示“未找到独立 SDK”并返回 1，未创建 `dist/sdk`。之后分别构建并校验组合版、调试站点与锁定原件。组合版 37 个运行文件、`sdk.json` 和同环境重打的试用 ZIP 均与工作区逐字节相同。无需复制原生实验缓存或运行旧打包脚本。
3. 锁定原件 `original-74efaea7f66027507dd8` 仍为 0 个改件。工作区另行用已有的实验缓存复核 `build:sdk` 与 `verify:sdk`，历史默认候选为 `candidate-e82458a0d6b2271b4279`，仍是 6 个改件。两种历史入口均未指向组合版。
4. `npm run report:integrated -- --run 21 --compare-original --extended` 正常返回 0。共核对 20 项，含组合版独立解码 6 项、原件对照 6 项、1 至 4 路分档 4 项、常规与延长开停各 2 项。核对的是报告对应版本、数据完整性与回收计数，帧率是否满足需求要另看数值。`--run` 只选择逐路分档批次，独立解码按最新时间选择，通话按轮数和静置时长选择。
5. 用 `npm run report:integrated -- --run 22 --extended` 验证反例，汇总返回 2。两款浏览器的 720p 和 1080p 各自指出只完成 1、2、4 路，9 路受保护未完成。单元测试还会拒绝同名但清单不符、较新中止记录、任意中间一轮资源残留以及缺失静置时点的报告。
6. 在隔离目录复测新版报告的正常路径。本机 Chrome 与 Playwright Firefox 使用相同的 16 路 360p 用例，各归还 4,000 帧、关闭 16 个解码器，分别为 24.97、24.91 帧/秒。Firefox 前两次启动时可提交余量 6,599、6,618 MiB，低于 6,656 MiB，均计作跳过。第三次直接执行 npm 脚本所指的 `node build/browser-tests.ts sdk-decode16 --integrated --trace=off`，不保留 npm 父进程，实测余量 6,718 MiB。未关闭用户进程或改变任何保护阈值，系统余量波动还受其它进程影响。

### 试用压缩包

- [打包入口](build-contract.md#本地试用压缩包)使用本机 Python 3.12.10。`npm run test:integrated-archive` 通过 5 项合成文件测试，覆盖只读缺件、正常重打、输入漂移、额外条目、同名同长度内容错误、路径跳转、大小写重名和错误版本类型。压缩包内容改变后再次打包会拒绝覆盖。
- `npm run pack:integrated -- --verify` 在目标缺失时返回 1，没有自动生成 ZIP。接着 `npm run pack:integrated` 生成 `dist/evaluation/icp-multi-026.100.090-stage1-7c94f3bf8a8ee9c41f20.zip`，包含 `sdk.json` 和 `runtime/` 的 37 份文件，19,271,839 字节。再次执行只读核验正常返回 0。另用独立脚本解压逐件核对长度和完整摘要。ZIP SHA-256 为 `795ab5bb174ff00163057d12b50620c0eb82922ebe3afe5368d239bb2bf0ae78`。
- 把 ZIP 内 37 个运行文件单独解压到临时静态站点，挂在 `/icp-stage1/application/` 下，未提供源码、React 页面、`sdk.json` 和其它目录。复用[空白宿主测试](../ICP-React/tests/e2e/sdk-runtime.spec.ts)，Chrome、Firefox 各 14 项通过。包括 GET 与 HEAD、子路径、三种模式、12 类调用、异步逆序回执、早停和同号重开。只在浏览器测试中提供空白 HTML 与本地合成端口，未访问远端系统或实际 MSP。两个临时站点均已关闭。
- ZIP 仅存于本机的忽略目录，不进 Git、不部署。压缩算法实现可能随环境改变，应使用实际生成的文件摘要做跨机传输检查。交付版本以 `sdk.json` 与已验证的运行文件为准。

## 旧工程补齐验证

2026-12-21，`f452c4a`。Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Node 26.8.1。以下命令从 `ICP-React/` 运行。旧工程只读验证使用相邻的分散源码；测试在浏览器内拦截请求，不连接业务服务器。

```powershell
# 此项另需旧工程自带的 node_modules_tmp。只在 .cache 临时目录打包并对照，不回写旧树。
node tests/baseline/rebuild.ts
# 两个浏览器各自加载内存拼接的页端、解码线程与实际的 install 播放器。
node tests/baseline/verify.ts
node tests/baseline/verify.ts --firefox
# 以下检查 React 原有的运行组合，单独核验锁定资源未被替换。
npm run check
npm run verify:upstream
npm run build
npm run verify:demo
```

- **范围。** 写入前后分别读取本机 `eSDK_JS` 全部 1392 个文件。路径无增删，1386 个 SHA-256 一致，六处变化见[基线清单](upstream-sync.md#2026-12-21-补齐多窗口兼容基线)。缺少 `restore-eSDK_JS.txt`，未运行依赖原还原索引的 `verify:original`。
- **构建。** 旧工程的正式 `lib` 与 `node_modules_tmp/lib` 有差异，只从后者的上级目录取工具、配置及依赖。连续两次 Vite 输出相同，按旧包 CRLF 落盘后复编一致。完整 SHA-256 为 `dc84fa942e13c39a8186ec01ef8d7e6a3e0ba85340df6c1d38862016d9b4fad7`。播放器内联 WASM 与 `lib/wasm/sdk.wasm` 的 12136094 字节一致，实际经 `WebAssembly.instantiate(ArrayBuffer)` 加载，没有将内联地址交给流式实例化。
- **消息。** Chrome 159.0.8154.108 和 Firefox 162.0 无头均通过。真实 Worker 搭配合成的解码器与 WASM 依赖，覆盖两种 WebCodecs 偏好、初始化失败、WASM 起播、重建恢复和两次降档，观察到 132/1、132/2、128 的顺序。共享线程使用模拟端口，核对后加入页面先恢复、再握手，Demo 注册时已初始化，重复回复中一次请求只调用一次，持续事件调用两次。未联调真实双标签账号。
- **绘制与释放。** 使用实际播放器、浏览器画布和 WebGL。两路共享帧验证四个旋转方向、黑边适配开关、切页重挂、同号新路保护、上下文丢失后恢复、重试中停止、8 次帧关闭与 8 个 131、2 个 130。每浏览器另连续 3 批同时显示 16 个 64×64 窗口，各批共用一张合成色块帧。每批核对四角像素，停止后 16 个上下文均失效，未留画布或恢复任务。另验音频上限默认 0.35 秒和自设 0.24 秒在换扬声器前后一致。
- **React。** 类型、静态检查、格式和 55 个文件的 285 项单测通过。91 个输入、3 套组合的 15 份消息表及上游 100 项样本通过，仍为原登记 5 项差异。Demo 的 3 个页面和 70 个锁定文件通过，回执共 80 项。

本轮没有运行真实 16 路独立解码、32 GB 现场长测、MSP 或生产服务器联调。以上验证无法给出显存节省、实际帧率、端到端音频延迟或现场崩溃根因结论。

## 挂载后立即挂断

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。仅使用本地 .090 多窗口打包链及模拟套接字，以一路合成 H.264 预热。挂断用例不送媒体包，不打开麦克风或摄像头。详见[命令和报告路径](build-contract.md#视频建链与登记后失败)及[两个端口的归属](video-monitor.md#56-已经收到了两个停止确认为什么还要看线程列表)。

**新的反例。** 以 `dd5dd64` 的默认独立候选为对照，在真实播放器挂载成功后调用原关闭。依次检查同一调用栈、同轮微任务和下一次零延时定时任务。每个条件计划跑两轮点呼、会议和监控，出现残留即停。Chrome 完成 18 次。Firefox 在每种条件的首次点呼中都复现，两个停止均已发出、确认并调用 terminate，挂载与停止各一次、活跃采集和音频上下文净值为 0。等待约 9 秒仍列出 1 只解码线程，再等 600 毫秒也读不到该线程的单调时钟。此处测量的是调试协议可见性与响应，无法断定浏览器内部的释放状态。

**Firefox 短对照。** 仅临时更换内存响应，实际候选不带延迟或探针。挂载后同栈关闭，800 毫秒检查线程，不把下表各条件合并为一次稳定性测试。

| 只改变以下条件 | 观察 |
| --- | --- |
| 分别把 RTP 或解码端的 terminate 延后 100 毫秒 | 两组首次仍列出解码线程 |
| 解码器收到停止后跳过迟到的 11，或提前关闭解码端数据端口 | 两组首次仍列出解码线程 |
| 只保留 RTP 端的数据端口 | 第 2 次入会后仍列出解码线程 |
| 保留该端口，同时延后 RTP 端 terminate 100 毫秒 | 4 次均未列出 |
| 延迟整条 RTP 停止，解码退出后再发 | 4 次均未列出，但会连带推迟网络关闭 |
| 保持 101 原投递顺序，网络先关，只把数据端口的关闭留到解码端收尾 | 三种时机各 6 次均未列出 |

最终采用最后一组。页端和 RTP 专用线程配套更新。通过原 101 的私有端口反向放行，无新增协议编号或业务字段。已收到解码就绪 11、无数据通道或无确认端口时直接收尾。上一个版本的失败回滚分支也改用相同方案，两个停止都在原调用内发出。没有另加固定延时或放宽 500 毫秒本地兜底。以上对照只能说明本机现象与拆除时序有关。

**独立宿主。** 两浏览器各 23 项通过，排除资源受限的 16 个播放器独立显示。真实 RTP 线程通过 3 创建数据通道后，尚未收到 11 就收到 101。本地套接字的 close 执行时，收包回调已撤销、缓冲长度为 0。测试再扣住控制信号 60 毫秒，依次观察到模拟网络关闭、页面放行、停止确认。另复核了原生克隆失败、十六格半数失败再补回、同号逆序回执、纯语音等场景。

**挂载后立即挂断。** 最终候选 `b63fbcd` 在 Chrome 和 Firefox 分别运行独立打包链与常速工作台，四组各 18 次，共 72 次，包含不同入口下的相同输入。每组均有 18 个播放器挂载与停止，12 个采集器启动与停止。36 次停止全部得到确认并调用终止。每路检查时浏览器列出的专用线程、音频上下文净值、间隔定时器净值、容器子元素和设备请求数全部为 0。此前 Firefox 三个时机的反例未再出现。

**未收齐确认的样本。** 先跑的三项定向检查中，Chrome 的 12 组故障和重开记录合计 48 次停止，其中 3 次未启动直停，确认 43 次。少的两次集中在「视频点呼解码初始化投递抛错 → 原位重开会议 → 挂断重开的会议」。故障当下的 RTP 确认已收到，缺少的是第二代挂断的两次确认。四个线程都已调用终止，浏览器列表、音频上下文净值与间隔定时器最终均为 0。该次没有逐线程时间，无法分辨超时、线程异常和回报送达顺序。后续完整回归时，两种浏览器的独立与常速组合都收到 45 个确认。以上不合并计数，保留原超时和原始观测。

Chrome 再开 4 个独立页面，每页预热后重复同一条异常和同号入会路径 4 次。用主线程 `performance.now()` 在测试页记录 101 投递至控制端口收到确认的间隔，不改候选脚本。16 次均观察到第一代 RTP 确认（1.5～3.5 毫秒）与闲置解码器直停，第二代 RTP 确认 55.9～87.5 毫秒、解码确认 55.5～87.1 毫秒。每次 4 只专用线程均已终止，未重现少两次确认。该组只记录确认时间与终止计数，不将其解释为网络延迟、通话延迟或线程内存的回落时间。

另 16 次用同样输入，在测试页返回的每个 Worker 实例上另记调用 terminate 的时刻。第一代闲置解码器在 0～0.1 毫秒内调用终止，RTP 在 1.6～2.6 毫秒收到确认、1.6～2.8 毫秒调用终止。第二代解码端和 RTP 端确认分别为 55.7～91.3、56.1～91.9 毫秒，调用终止分别为 55.8～91.4、56.1～92.0 毫秒。仍未发现缺失确认。计时包含主线程调度和测试监听开销，调用时刻不代表系统资源完全释放。

**完整打包链。** 两浏览器的默认独立组和常速工作台各通过 33 项。各在同页用合成 H.264 1920×1080、25 fps、4 Mbps 无音频跑 8 轮监控、点呼和会议，24 次中 12 次建链中释放、12 次出图后关闭。含预热，每组创建与终止线程 50 / 50，38 个端口全部确认，12 个未初始化解码器直接结束。采集 8 / 8、音频上下文 13 / 13、播放器 12 / 12 和对象 URL 25 / 25 均收回。静置 30 秒后专用线程及间隔定时器均为 0。下面为四次独立运行，帧数包含预热及停止时归还的未绘帧。

| 组合 | 浏览器 | 页面收到 / 关闭 / 实绘帧 | 静置末工作集 / 私有提交（MiB） |
| --- | --- | --- | --- |
| 独立 SDK | Chrome | 383 / 383 / 362 | 828 / 987 |
| 独立 SDK | Firefox | 451 / 451 / 436 | 无同口径数据 |
| 常速工作台 | Chrome | 391 / 391 / 371 | 836 / 1018 |
| 常速工作台 | Firefox | 434 / 434 / 417 | 无同口径数据 |

静置末进程合计仍含缓存与浏览器开销。与上一批的差值不足以证明内存占用改善，不推算现场 16 路、长期运行或浏览器崩溃。

**本批检查范围。** `npm run check` 通过 55 份文件、285 项单元测试、91 份输入与 3 套 15 份消息表。构建和 Demo 校验通过 3 个页面、70 份锁定文件和 80 份整站回执。上游核对 100 项，其中 5 项沿用已登记差异。未执行缺少整树还原材料的 `verify:original`。两浏览器各完成 23 项独立宿主、33 项独立打包链和 33 项常速工作台。另各运行逐路画布、上行复编、页端复编两档的 5 项定向检查，页端 64 MiB 和弱音实验各 3 项，工作台两栏定位与脱敏复制 2 项。以上共 234 项次，包含重复用例，不含临时诊断。

**用户可访问的两个站点。** 按清单逐个 GET 核对 5173 的六份锁定输入和 4378 的六份候选响应。Chrome 在两站分别检查 320、390、560、760、960、1280、1440 像素宽的登录页，按钮完整可见、无页面级横向溢出。桌面端完成离线登录、查询、选择园区大道、首绘、定位、停止、登出，以及一键演示、全部释放、登出和打开模拟器。未发现外部请求或页面异常。[使用指南](demo-quick-start.md)配套的本地 PDF 共 9 页，逐页渲染检查截图与标注，核对中文文本、9 个书签及 18 个本机链接。PDF、录像及探针报告均不进入站点或独立 SDK。

**组合清单。** 对照[上一批](#视频建链与登记后失败)的八组构建，前七组只改变 `ICPSDK_ALL.js`（302686 字节，摘要前 12 位 `14919228a71c`）与 `rtp.handle.worker.js`（21992 字节，`bfc923ff7cc0`）。未启用完整流程的采集对照目录摘要相同。每个独立组均校验 37 个文件和 314 项 dispatch 签名。

| 选项 | 本次目录 |
| --- | --- |
| 默认独立 SDK | `candidate-e82458a0d6b2271b4279` |
| 逐路画布 | `candidate-abb4a00cfbf33efeb7c0` |
| 上行复编 | `candidate-075fc87756eea75ea55b` |
| 页端复编 512 MiB | `candidate-03ea806122c9af076aaa` |
| 页端复编 64 MiB | `candidate-41894032b37aa0e3ca28` |
| 常速工作台 | `media-610434266510b2a844f9` |
| 弱音实验 | `media-1757d469a02b011163b4` |
| 仅采集组合 | `media-42e92424184e77bf1185` |

## 视频建链与登记后失败

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。使用本地 .090 多窗口 SDK、模拟 WebSocket、无设备静默采集和合成参数。上一轮对照为 `d29f597` 的独立组 `candidate-1173ce2dddb71e590892`。见[复测命令](build-contract.md#视频建链与登记后失败)和[原理](video-monitor.md#55-播放器已经登记为什么启动失败还会留下两只线程)。

**登记后抛错的原始反例。** 先预热一路 H.264，停止后在同一页用 4001 开视频电话或入会。故障通话不喂媒体包。[故障注入](../ICP-React/tests/e2e/failed-video.ts)覆盖解码初始化 1、摄像头编码初始化 2、实际挂载前及实际挂载后。每浏览器 8 组，原处理器全都拒绝。等待 800 毫秒后仍各留 2 个专用 Worker、1 个音频上下文、3 个间隔定时器、1 个已启动采集器和 3 个子元素，停止命令数为 0。先记快照才由测试收尾，避免残留随轮次叠加。

**先后顺序的对照。** 第一版回滚使用原并发停止。Chrome 的 8 组通过。Firefox 首轮及三次重复在点呼编码初始化抛错后失败。补充诊断的一轮中，两个停止端口都已确认，也调用了两次 terminate。9 秒后浏览器仍列出一只解码线程，另用 600 毫秒读该线程的单调时钟没有响应。不能凭列表判断该线程仍在工作或占用多少内存。

在临时内存响应中单独改变一处，以下为 Firefox 在同一故障位置的短测。每次注入后等 800 毫秒，出现一次残留就停止该条件。没有回写候选或放宽正式回归的退出断言。

| 试验 | 结果 |
| --- | --- |
| 两个停止调换发送顺序，仍同时发出 | 首次仍列出解码线程 |
| 只延后解码端停止，分别为 4、8、16、50、100 毫秒 | 五个条件首次均仍列出解码线程 |
| 只延后 RTP 端停止 50 毫秒 | 连续 5 次均未列出旧线程 |
| 解码端回收后再发 RTP 停止 | 两次各 4 轮未列出旧线程 |

最终只在已发出 1 又同步失败时按解码端的退出回调继续停止 RTP，两个阶段共用原 500 毫秒预算。未发出 1 时，解码线程仍直停。普通挂断、服务器重试、监控重建和 1006 只采集不创建播放器的规则保持不变。上述对照未查明浏览器内部原因，不能外推到所有 Firefox 早挂断情形。

**容器归属。** 追加一组在挂载前预置按钮和同名预览、实际挂载后抛错。第一版在 Chrome 通过播放器的普通 stop 清空了两个上级元素。修复后仅在当前父元素下撤回本次新建的节点。用按钮、预览的对象身份和按钮焦点同时判断，避免把删除后重建当作保留。正常关闭后仍按原播放器的约定清空。

**修复组。** Chrome、Firefox 分别运行默认独立 SDK 和常速组合，四次执行同一套输入。每组含监控 3 次、点呼 4 次、会议 4 次、借用宿主预览 1 次。12 次拒绝均保持原异常，未另发挂断或媒体通知。800 毫秒时专用线程、音频上下文净值和间隔定时器均为 0，9 次启动的采集均已停止。24 个停止中 21 个收到确认，3 个未发出解码初始化的线程直接结束。普通容器无子元素，借用组保留两个宿主节点。12 次用同一容器和号码重开后，旧错误和关闭事件均未移除新画面。含重开累计 48 次停止、45 次确认。

另做点呼切到会议、会议切回点呼两个方向。在编码初始化投递失败的拒绝回调中立即重开 4001，当时已累计创建 4 只线程，旧路刚发出 1 次停止，仍有 0 只退出。等两只旧线程完成确认和退出后再回放旧事件，新路可以独立挂断。未等固定时间才开始第二次建链。

**建链返回前的独立反例。** [空白上级页面](../ICP-React/tests/e2e/sdk-runtime.spec.ts)使用线程和端口替身在 7 个条件下执行实际页端。第一只 Worker 构造失败无资源需处理。第二只构造、通道构造、第一次或第二次端口传递、首次创建 WebSocket 的命令投递失败，以及最后一组叠加清理异常，原来这 6 组未回收已创建的对象。修复后逐个验证创建顺序、已尝试的消息、只关闭本代已创建的资源和同步抛出的异常身份。此组不衡量浏览器线程退出速度。

**浏览器原生发送失败和十六格混合故障。** 默认独立组在两款浏览器各跑 20 项，排除 16 个播放器的独立显示测试。补测各 4 项，其中 2 项重复。转移零、一、两个端点后分别触发原生 `DataCloneError`，捕获的异常对象身份不变，两只线程均调用终止，浏览器未列出残留。另在 16 格内用真实 3003 和线程替身，4 路解码初始化失败、4 路挂载后失败，其余 8 个画布原位保留。8 个失败号码立即补回，回放旧事件后有 16 个有效画布。两代共停止 24 个播放器，48 只线程替身各停止一次，44 个端口确认、4 个未启动直停。未进行 16 路独立解码。

**构建范围。** `dd5dd64` 与[上一批](#软件帧上传与同批绘制异常)逐项比较，前七组均只改页端 `ICPSDK_ALL.js`，302729 字节，SHA-256 前 12 位为 `e45540e6327b`。五个独立组各核对 37 个运行文件、6 个改件和 314 项 dispatch 方法签名。两个完整工作台组合各 6 个改件，仅采集组合的 4 个文件和目录摘要未变。两浏览器的默认独立打包链和常速工作台各 32 项通过。`check` 的 55 份测试文件、279 项用例、91 份原件和三套 15 份消息表均通过，Demo 校验 3 页、70 个锁定文件及 80 份整站回执。上游 100 项保留 5 个已登记差异。

| 选项 | 本次候选目录 |
| --- | --- |
| 默认独立 SDK | `candidate-10e36585801c4e5235a6` |
| 逐路画布 | `candidate-376215bf1cfec5959e46` |
| 上行复编 | `candidate-97f1470299b40f181b4d` |
| 页端复编 512 MiB | `candidate-b63da296b4e86da9e163` |
| 页端复编 64 MiB | `candidate-6554f50758c25502e95d` |
| 常速工作台 | `media-422c41c1c70d5e3d1e03` |
| 弱音实验 | `media-2280bdd5616377fccaab` |
| 仅采集组合 | `media-42e92424184e77bf1185` |

**重复开停。** 合成 H.264 1920×1080、25 fps、4 Mbps、无音频。每组在同一页串行跑 8 轮监控、视频电话、视频会议，共 24 次，建链期间挂断和出图后关闭各 12 次。四组累计 96 次，包含重复输入。含预热，每组专用线程创建和终止 50 / 50，38 个停止确认、12 个空闲解码器直停。音频上下文 13 / 13、采集器 8 / 8、播放器挂载与停止 12 / 12、对象 URL 创建与撤销 25 / 25。静置 30 秒后，浏览器列出的专用线程和在用间隔定时器均为 0。

| 组合 | 浏览器 | 页面收到帧 / 关闭帧 / 实绘帧 | 静置末工作集 / 私有提交（MiB） |
| --- | --- | --- | --- |
| 独立 SDK | Chrome | 374 / 374 / 356 | 834 / 1008 |
| 独立 SDK | Firefox | 435 / 435 / 414 | 无同口径数据 |
| 常速工作台 | Chrome | 394 / 394 / 368 | 861 / 1036 |
| 常速工作台 | Firefox | 434 / 434 / 412 | 无同口径数据 |

进程合计含浏览器及缓存。停止时尚未显示的帧也必须关闭，不要求实绘数等于收到数。静置末单点不能用于比较吞吐、推断长期内存增长或判定现场崩溃根因。

## 软件帧上传与同批绘制异常

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。对照锁定多窗口 .090 和 `56eeaed` 时的画布修复候选，全程仅用本机合成输入。复测见[构建规范](build-contract.md#软件帧上传与同批绘制异常)，帧的归属见[视频学习笔记第 53 节](video-monitor.md#53-软解画面交给显卡之前还要再复制一次吗)。

**先复现两项差异。** 在两款浏览器加载上轮独立版 `candidate-0a180a7d97ec84d93cec`。用真实页端配[本机线程替身](../ICP-React/tests/e2e/sdk-pending.ts)模拟甲窗同步替换第四窗后抛错，第一帧只有甲收到。改动后甲、乙、丙依次取得第一帧，乙也抛错时仍将甲的原异常交回浏览器。两版第二帧均到甲、乙、丙、新，消息顺序均为 `130/1 → 130/2 → 101`。另用[两张 WebGL 画布](../ICP-React/tests/e2e/yuv-upload.spec.ts)对照 20 组输入，原件和上轮候选全部使用副本。

**新播放器的逐像素结果。** 两款浏览器各 20 组，目标画布双方读回差异均为 0 字节，16 个底色全部可区分。前 16 张 640 × 360 及 1 张 1920 × 1080 的三个平面都引用输入缓冲，累计少复制 8,640,000 字节。最后三组分别为旋转 90°、调试保存和 8 字节偏移输入，均保留副本。另将外部渲染方法改成覆盖输入，原首字节仍为 17。此处逐张、逐侧读回，未同时启动 16 路解码，也没有测出浏览器内部上传或显存占用。

**打包链软解抽查。** 单路 H.264、1080p25、4 Mbps、无音频，主线程稳定采样约 5 秒，表内累计值含预热与停止。每份 112 都收到一次 130，紧凑 I420 尺寸错误为 0。每张实际绘制的图均提交三个平面。仅采集组合未启用 `--flow`，用来核对原复制分支。组合之间另有其它差异，未用其耗时互相比速。

| 版本 | Chrome 收到 / 确认 | 引用原缓冲 / 上传平面 | Firefox 收到 / 确认 | 引用原缓冲 / 上传平面 |
| --- | ---: | ---: | ---: | ---: |
| 默认独立 SDK | 127 / 127 | 381 / 381 | 148 / 148 | 444 / 444 |
| 常速工作台 | 129 / 129 | 387 / 387 | 154 / 154 | 462 / 462 |
| 仅采集组合 | 126 / 126 | 0 / 378 | 148 / 148 | 0 / 444 |

**反复建链。** 以下三组分别在两款浏览器各执行 24 次监控、视频电话和会议交替开停，合计 144 次，含 72 次建链中结束。静置 30 秒后每组每款浏览器各关闭 50 / 50 个专用 Worker、13 / 13 个音频上下文、8 / 8 个采集替身、12 / 12 个播放器、25 / 25 个对象 URL。38 个已登记的停止端口均确认，另 12 个未初始化线程直接终止，剩余线程与间隔定时器为 0。Chrome 读数为本次浏览器的进程合计，Firefox 未取得同口径值。每格只有一趟开停，运行时系统负荷和编解码配置有差异，不能据此比较吞吐、计算每路内存或判断现场崩溃原因。

| 组别 | Chrome 收到 / 关闭 / 实绘 | 静置后工作集 / 私有提交，MiB | Firefox 收到 / 关闭 / 实绘 |
| --- | ---: | ---: | ---: |
| 默认独立 SDK | 407 / 407 / 384 | 823 / 973 | 447 / 447 / 428 |
| 常速工作台 | 389 / 389 / 365 | 835 / 1023 | 434 / 434 / 414 |
| 页端复编 64 MiB | 382 / 382 / 358 | 755 / 516 | 457 / 457 / 437 |

**浏览器回归。** Chrome 和 Firefox 分别串行通过 12 组、219 次用例执行。不同构建重复执行相同用例，合计 438 次。独立 SDK 组排除需要额外内存预算的「16 个播放器」持续显示，保留十六路待绘撤销与同号重开。打包链在默认独立、常速工作台和页端复编 64 MiB 组跑完整常规套件。其余组按下表抽查，未跑完整 16 路独立解码和八小时测试。

| 版本 | 每款浏览器独立 SDK 通过 | 每款浏览器打包媒体链通过 |
| --- | ---: | ---: |
| 默认独立 SDK | 19 | 30 |
| 逐路画布 | 19 | 未运行 |
| 上行复编 | 20 | 9 |
| 页端复编 512 MiB | 20 | 9 |
| 页端复编 64 MiB | 20 | 30 |
| 常速工作台 | 不适用 | 30 |
| 弱音实验 | 不适用 | 9 |
| 仅采集组合 | 不适用 | 4 |

**本批构建清单。** 逐项与[上一批](#共享缩放画布重置与恢复)比较。启用 `--flow` 时仅 `ICPSDK_ALL.js` 和 `msp-plugin.js` 内容变化，前者 297635 字节，SHA-256 前 12 位为 `43d395fa1bcc`。清单增加 `yuv-reader-recovery` 和 `yuv-webgl-input`。五个独立组各校验 37 个运行文件、6 个改件和 314 项签名。常速和弱音工作台各 6 个改件。仅采集组合仍是 4 个改件，整组摘要不变。

| 选项 | 新目录 | 播放器字节 | 播放器 SHA-256 前 12 位 |
| --- | --- | ---: | --- |
| 默认独立 SDK | `candidate-1173ce2dddb71e590892` | 16449870 | `a761a46adaec` |
| 逐路画布 | `candidate-d7c94a1918d85cef2026` | 16446785 | `c728f5c44e2e` |
| 上行复编 | `candidate-4fdc7eb483329f0d96d6` | 16482540 | `c98fcacf2319` |
| 页端复编 512 MiB | `candidate-bb44343f3893a95cc243` | 16485062 | `b6c1db7fef91` |
| 页端复编 64 MiB | `candidate-fe0e234aa7a995adcaf2` | 16485062 | `353020923dc0` |
| 常速工作台 | `media-33d08eb83a219cbc69c5` | 16449870 | `a761a46adaec` |
| 弱音实验 | `media-c9fc16e344e45a454774` | 16454528 | `60c2edda7672` |
| 仅采集组合 | `media-42e92424184e77bf1185` | 16416465 | `a70f78fd93be` |

## 软解上传与合成源的两种时钟

2026-12-21，同上 Windows 10.0.26200、i7-7700K、16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。使用 `eb38ae5` 对应的独立候选 `1173ce2dddb71e590892`。单路实际打包链，H.264、1920 × 1080、目标 25 fps、4 Mbps、无音频、WASM 解码，图形后端未知。按[复测命令](build-contract.md#软件帧上传与同批绘制异常)串行执行。

**同步绘制成本。** 每个时基一条连接，两种方式各六段，轮换先后。每段预热 500 ms，采样约 5 秒。表内帧数是稳定段内播放器调用总数，耗时是六个分段均值的中位数，间隔是六个分段 P95 的中位数。每项均为「复制 / 借用」，单位毫秒。两组都用同一个原生上传方法及相同的观察逻辑。

| 浏览器与模拟器 | 稳定段绘制张数 | 每帧同步绘制 | 相邻纹理提交间隔 P95 |
| --- | ---: | ---: | ---: |
| Chrome 原时钟 | 628 / 610 | 1.390 / 0.543 | 67.30 / 67.10 |
| Chrome 校时 | 750 / 753 | 1.402 / 0.568 | 66.65 / 66.40 |
| Firefox 原时钟 | 735 / 739 | 3.280 / 2.603 | 68 / 69 |
| Firefox 校时 | 752 / 751 | 3.514 / 2.556 | 70 / 69 |

24 对中借用时的同步绘制均值都较低。相邻提交间隔 P95 并不总是较小，Firefox 原时钟的六对全部增大 1 至 2 ms。同步耗时包含主线程调用 WebGL 时的等待，尚未测量显示器刷新。各浏览器各时基只有一条连接，受到定时器、图形调度、观察器和系统负荷影响，不能推算 16 路帧率或进程内存降幅。

**全程间隔。** 模拟页每次送一整帧，按首包读出的相邻 RTP 时间戳均相差 3600 个 90 kHz 时钟刻度。累计时差等于首尾两次送帧的实耗减去 RTP 时长，单位毫秒。上传最大间隔包含跨段及预热，112 与 130 在页面按原序号一一核对。原模拟器和校时响应 SHA-256 前 12 位分别为 `419d9b2028d5` 和 `85aa1637ddc4`。

| 浏览器与模拟器 | 首尾送帧秒数 | 送帧数 | 累计时差 | 112 / 130 | 线程跳帧告警 | ≥500 ms 间隔 | 上传最大间隔 ms | 到页至回确认最大 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 原时钟 | 67.855 | 1515 | 7294.9 | 1386 / 1386 | 4 | 3 | 2141 | 7 |
| Chrome 校时 | 67.815 | 1696 | 15.1 | 1683 / 1683 | 0 | 0 | 83.5 | 6.8 |
| Firefox 原时钟 | 68.112 | 1673 | 1232 | 1663 / 1663 | 0 | 0 | 85 | 32 |
| Firefox 校时 | 67.799 | 1696 | -1 | 1686 / 1686 | 0 | 0 | 84 | 21 |

Chrome 原时钟三段分别为 1322.8、2141 和 1553.7 ms。期间源分别送入 30、49 和 35 张，解码线程各发出一条 112，各自只到页一张。三段开始前后均观察到原 RTP 保护超过 1500 ms 的告警，分别相对起点为 -0.5、+50 和 -1.2 ms。再次提交前 72.8、39.1 和 75.9 ms 各有一张 IDR 送入。第四次告警不对应 ≥500 ms 的间隔。跨线程绝对时刻存在舍入误差，四组分别有 134、135、221、0 个微小负的交付时差，保留原值。页面内部的相邻时刻和序号配对不依赖跨线程对时。

本轮有证据支持[合成源时差引起原跳帧保护](video-monitor.md#54-送帧一直在继续为什么画面会停两秒)。只校正模拟器的送包时基，实际 SDK、RTP 保护和首帧逻辑相同。较早的一轮 Chrome 也观察到 1091.9 ms 提交间隔，当时尚未记录线程告警，无法据此倒推其原因。没有证据把本机合成现象归为现场点呼、真实摄像头或浏览器崩溃的原因。

## 共享缩放画布重置与恢复

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见内存 16347 MiB，Chrome 159.0.8154.108 与 Firefox 162.0 无头。实测 [e69c498 的画布处理](../ICP-React/src/sdk/bridge/video-surface.ts)。同一浏览器内分别加载锁定原件和候选，逐帧各给一个独立句柄。[浏览器对照](../ICP-React/tests/e2e/video-surface.spec.ts)在首轮 16 张合成帧后给两侧中间画布同宽赋值一次。另用[单元测试](../ICP-React/tests/unit/video-surface.test.ts)模拟写入前后失效、重入停止与恢复。

| 浏览器与版本 | 原生支持质量属性 | 重置前 | 同宽重置 | 原件下一帧 | 候选下一帧 |
| --- | --- | --- | --- | --- | --- |
| Chrome，首包修复组 | 是 | high | low | high | low |
| Chrome，画布修复组 | 是 | high | low | high | high |
| Firefox，画布修复组 | 否 | high | high | high | high |

Chrome 旧候选在质量属性上失败，所选图形的像素差仍为 0。不能从这次重置推断肉眼画质提升。Firefox 的字符串仅为普通属性。画布修复后两浏览器各有 37 组逐像素对照，包括 16 种独立底色、重置、透明输入、旋转、换分辨率、直绘和恢复缩放。每组双方都归还句柄，像素差为 0。16 路同尺寸只用一张中间画布，最后一位离开后保留非零宽度的中间画布为 0。未触发真实显卡掉线，不能解释[既往尾部读回黑图](#十六路同步显示的读回)。复测见[构建说明](build-contract.md#共享缩放画布重置与恢复)。

**本批构建清单。** 相对下文首包修复批次，启用共享画布时只改动播放器。逐路版和仅采集版保持原摘要。下表为目录、播放器实际字节及 SHA-256 前 12 位。五个独立组分别校验 37 个文件、6 个改件、314 项签名。三个工作台组合按各自改件清单校验。工程检查通过 264 项单测，Demo 3 个页面、70 个锁定文件和 80 项整站回执一致。

| 选项 | 目录 | 播放器字节 | 播放器摘要 |
| --- | --- | ---: | --- |
| 独立候选 | `candidate-0a180a7d97ec84d93cec` | 16447559 | `5395732f1b42` |
| 逐路画布 | `candidate-9d8de13cfc6212d94a4f` | 16444474 | `9fd63fefa6a0` |
| 上行复编 | `candidate-5815a2ba8a01e95c3052` | 16480229 | `200bde9e545f` |
| 页端复编 512 MiB | `candidate-e880133e388bc09ce1b2` | 16482751 | `c6ad3078cf7d` |
| 页端复编 64 MiB | `candidate-45e761157cea4e7aee24` | 16482751 | `1a6c5437af85` |
| 常速工作台 | `media-993066e210e9d8c3991e` | 16447559 | `5395732f1b42` |
| 弱音实验 | `media-f50fafc85d82bf5ac073` | 16452217 | `fbda666c6cdc` |
| 仅采集组合 | `media-42e92424184e77bf1185` | 16416465 | `a70f78fd93be` |

**画布修复后的独立候选回归。** Chrome 与 Firefox 各通过 17 项独立 SDK 和 29 项打包媒体链测试，排除高压显示组。每款浏览器交替开停 24 次，含建链中结束 12 次。静置 30 秒时两者都已归还 50 个专用 Worker、13 个音频上下文、8 个采集替身、12 个播放器、25 个对象 URL。38 个已登记的停止端口收到确认，另 12 个未初始化线程直接终止。无在用线程或间隔定时器。Chrome 收到与关闭 388 / 388，绘制 359 帧，进程工作集合计约 831 MiB，私有提交约 1019 MiB。Firefox 收到与关闭 451 / 451，绘制 433 帧，未取得同口径进程读数。此处只核对本轮开停与资源归还，不能按两组总帧数比较吞吐。

## 上行首包内停止和保活重开

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。输入为本机合成数据，禁用真实网络和系统设备。[浏览器用例](../ICP-React/tests/e2e/capture-race.spec.ts)从站点加载 .090 实际播放器。以锁定原件和 `61c9c25` 对应的各组为对照，新清单增加 `capture-reentry`。各组相对上轮都只有 `sdk/multi/js/msp-plugin.js` 内容发生变化。下表列出 SHA-256 前 12 位，原件为 `b792168345c3`。

| 选项 | 新目录 | 播放器字节 | 播放器摘要 |
| --- | --- | ---: | --- |
| 独立候选 | `candidate-7d589c1af7c0eed8e5de` | 16447077 | `564cb876eac1` |
| 逐路画布 | `candidate-9d8de13cfc6212d94a4f` | 16444474 | `9fd63fefa6a0` |
| 上行复编 | `candidate-628843fd0a7fdc625f4c` | 16479747 | `50a8207cfd6a` |
| 页端编解码复编 512 MiB | `candidate-684fa9525aa5837abb16` | 16482269 | `4a507d4da2ca` |
| 页端编解码复编 64 MiB | `candidate-e148ded83bb8fe534ead` | 16482269 | `ac2a555534f0` |
| 常速工作台 | `media-5b436775ecdf07b5f3fb` | 16447077 | `564cb876eac1` |
| 弱音实验 | `media-656b517f5e59b0a36523` | 16451735 | `25a8b956edec` |

五个独立组均校验 37 个运行文件、相对原件的 6 个改件及 314 个业务签名。两套完整工作台各有六个改件。仅带 `--capture` 的四文件组合也已单独构建及校验，目录 `media-42e92424184e77bf1185`。常速组合和独立默认候选的播放器摘要相同，均沿用原内联 WASM。工程检查通过 263 项单元测试、91 项输入校验与三套消息表核对。站点 3 个页面、70 项锁定文件和 80 项整站回执一致。

**两浏览器复现。** 在各自隔离的页面用同样的输入对照锁定版和候选，同组各轮重开复用采集器。麦克风和静音文件采用[受控编码替身](../ICP-React/tests/e2e/silent-reentry.ts)，记录地址和分片，不把失效地址送入原生模块。计数在测试清理前取得。`encoded` 行单独通过真实内联 WASM 编码黑帧和零音。

| 停止和重开时机 | 锁定原件 | 默认独立候选 |
| --- | --- | --- |
| 一批 479 个 8 kHz 样本，第一包内挂断 | 仍编码两包 | 只编码一包 |
| 重开后再调用一次旧录音回调，随后送 160 个新样本 | 两包共含旧 319、新 1 | 一包全为新样本，旧 0 |
| 零音首包内停止再立即启动，之后正常停止 | 重开后同时有 2 个间隔定时器，停后仍有 1 个 | 同时 1 个，停后 0 个 |
| 旧的定时器回调已排队，重开后再交付 | 合计 3 包 | 合计 2 包 |
| 保活文件首包内停止 | 1 次无效地址编码尝试，剩 159 个样本 | 0 次，余量 0 |
| 缓存首片内停止再启动，第二代尚未产出 | 旧分片继续交付，污染新缓存 2 包 | 不交付旧尾片，新缓存 0 包 |
| `encoded` 的 320 × 180 保活视频，首包内仅停视频 | 仍收到 4 个 H.264 单元，类型 7、8、6、5 | 只收到首个单元 7 |

最后一行是在第一次修复后另发现的反例。仅检查缓存回放仍会漏掉一次同步原生编码内的多次回调。两浏览器的正常保活仍交付两片并按原顺序回放，黑帧停后能发载荷类型 8 的 PCMA，下一次完整视频仍为 7、8、5，帧尾标记恰好一次。原件停止时静默专用的 SEI 过滤已经退出，所以旧尾包还会出现类型 6。见[分包说明](video-monitor.md#51-第一包里已经停止为什么还会收到下一包)和[复测命令](build-contract.md#上行首包内停止和保活重开)。

**独立候选的业务开停。** Chrome 和 Firefox 各通过 17 项独立回归（排除高压显示）和 29 项打包媒体回归。本地模拟器读取上述 37 个文件。每款浏览器各 8 轮监控、视频电话和会议，共 24 次，12 次出图后释放，12 次在建链中释放。两组均按顺序归还含预热在内的 50 个专用 Worker、13 个音频上下文、12 个播放器、8 个采集替身和 25 个对象 URL。38 个停止端口都有确认，另有 12 个未初始化线程直接终止。静置 30 秒后在用线程、间隔定时器均为 0。

Chrome 收到与关闭视频句柄 417 / 417，绘制 391 帧，静置后浏览器进程组的工作集约 823 MiB、私有提交约 1003 MiB。Firefox 收到与关闭 472 / 472，绘制 449 帧，未采集同口径进程读数。提前停止或更新待绘帧时可直接归还，因此归还数不等于实际显示数。两者都没有申请实体设备。该组使用默认页端的 512 MiB 初值，下文 64 MiB 的历史结果另计。尚未测真实网络、声卡、完整 16 路独立解码、32 GB 主机与八小时运行。

## 两栏调试和单条日志复制

2026-12-21，本机 Windows 10.0.26200 x64，开发 Chrome、打包 Chrome 159.0.8154.108 和打包 Firefox 162.0 各通过 [40 项工作台回归](../ICP-React/tests/e2e/workbench.spec.ts)，共 120 次执行。以下两项在前一轮 38 项基础上新增，均使用本地离线样例。

- **分区导航。** 在 960 × 730、761 × 570、844 × 390、1100 × 680 下，依次点记录、目录、参数、画面。原两栏曾出现左侧吸顶目录盖住日志。改后各区焦点正确，标题或首个操作的中心位置实际可命中。回到 1101 像素宽度后，顶部分区栏隐藏，监控画布仍是同一节点，业务请求数不增加。最后全部释放，监控墙画布数为 0。
- **复制详情。** 在监控期间切到短信回放，用模拟收件号码和正文检查可见内容。剪贴板由测试页替身接管，写入值只等于单条已脱敏详情。320 × 568 下验证拒绝写入、切换条目后收到迟到拒绝，以及浏览器不提供剪贴板 API。手动复制选区逐字核对 DOM 正文，避免 Windows Firefox 把选区文本的 LF 转为 CRLF 后产生误报。清空日志不影响播放，最后整墙释放。未读取或改写系统剪贴板。

**录制复核。** 本轮 [d1249ee 的录制流程](../ICP-React/build/demo-guide.ts)按上述 Chrome 打包站点完成。WebM 为 1440 × 1000、74.84 秒、16894769 字节，共 9 张标注图。对照新增的 `04-record.png` 与第 23 秒，核对已选中 `OnCallConnect` 和「复制详情」位置。另抽查第 32、64 秒并从头以五倍速播放到浏览器报告结束。录制脚本只标示复制按钮，未点写入。录屏和图片仅保存在本机，不进发布包。

工程检查通过 55 个单测文件、272 项测试，包含软件帧上传和时间线。核对 91 份原始输入、三套组合的 15 份消息表、3 个页面、70 个锁定文件、80 项站点回执及上游 100 项样本。默认独立 SDK 和常速工作台另经各自的构建校验。

## 多窗口离线操作录像

2026-12-21，Windows 本机 Chrome，按[离线录制命令](demo-quick-start.md#录制一份操作演示)实录。临时页面使用 1440 × 920 的打包工作台与独立 80 像素字幕栏。所得 WebM 为 1440 × 1000、70.44 秒、16303613 字节。另有 8 张标注截图。Chrome 可打开视频并跳转，抽查第 29 秒的多画面和第 57 秒的会议操作。时长随页面响应而变，生成物留在本机。

- 录制过程断言初始无请求，选设备后仍只有登录和查询两次，开始监控后共三次，定位后保持三次。记录切换可以从本次监控回到完整时间线。
- 切换十六画面后仍只有一路，再补满并等到 16 个窗口都有帧率。单路停止后剩 15 路，全部释放后监控墙无画布。另按顺序点呼和入会，均等到首绘后结束，检查各自已释放，最后登出。
- 录像中的图像为本地合成校准源，未访问真实设备或原运行时。宽屏增加放大和退出放大文字，深色工具栏在鼠标悬停时保留浅色前景。开发 Chrome、打包 Chrome 和 Firefox 各通过 38 项工作台回归，含悬停前景色与可见性检查。

## 手动监控步骤与播放进度

2026-12-21，Windows 本机，开发 Chrome、打包 Chrome 159.0.8154.108 和打包 Firefox 162.0 各通过 [38 项工作台回归](../ICP-React/tests/e2e/workbench.spec.ts)。工程检查含 259 项单测，3 个入口和 70 个锁定文件通过校验，整站回执 80 项文件。此处用的是站点锁定的运行文件，未切换 SDK。原版连接测试用本机端口替身。

- 从首页进入旧版顺序的「鉴权 → 统一登录」，键盘依次按 Enter 登录、查询和查看设备，再按 Tab、Enter 选择园区大道，焦点到目标号码。明确选择窗口 2 才发送。此时请求数从 2 变为 3。定位画面后仍为 3，呼叫和画布没有重建。
- 早期实现用登录回执结束等待。测试发现此时下一步尚未挂载，已改为等待相同操作号和共享线程的登录状态，不调换原消息顺序。失败重试、分页切换、独立 UMP、两种插件和既有操作指引分别回归。
- 320 × 568 初次加步骤后，登录按钮在 Chrome 只剩约 63% 可见。将短屏模拟账号改为同行显示，保持 44 像素操作高度，320 × 568 与 390 × 844 首屏的登录和步骤均完整。另测窄屏定位时选框没有被 44 像素吸顶栏遮住。未使用读屏器或真机触摸屏测试。
- 失败、模拟无首帧、接通后断流与原位重开分别检查。普通监控、点呼与会议只按本页窗口定位，手动切换窗口后可回到原通话并执行对应结束操作。16 格校准仍使用共享合成源，不能替代完整 RTP 和 16 路解码。

## 页端预热与内存增长

2026-12-21，Windows 10.0.26200 x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。相对下文的 512 MiB 编解码组，64 MiB 组只变页端播放器，独立目录 `candidate-2c26e6067a18d596a7dd`，播放器 SHA-256 前 12 位 `cba1dc7e42cf`。计量组 `measured64` 的二进制摘要前 12 位为 `20619b2b20ce`，实际内联的 `page64` 为 `42d230965c2f`。胶水与各自 512 MiB 组相同，内存声明以外的字节相同。默认独立 SDK、5173 和 4378 均未启用此项。

**[播放器分段](../ICP-React/tests/e2e/player-memory.spec.ts)** 在 Chrome 分别按自动空闲预热、暂扣预热后显式加载两种顺序，512 与 64 MiB 交错，各条件 3 次，共 12 个新浏览器。均只加载一次模块，没有设备请求。用每组 6 次有效进程合计的最小与最大值，四舍五入到 MiB。空页阶段两个样本恰逢进程退出，未用作差值基准。工作集会重复计入共享页，私有提交表示系统承诺提供的私有空间。

| 采样点 | 512 MiB 私有提交 | 64 MiB 私有提交 | 512 MiB 工作集 | 64 MiB 工作集 |
| --- | ---: | ---: | ---: | ---: |
| 确认实例可用 | 787～791 | 350～355 | 503～509 | 515～518 |
| 再次获取同一实例，静置 5 秒 | 786～791 | 338～344 | 501～509 | 504～507 |
| 同标签换空页，静置 5 秒 | 775～794 | 335～348 | 504～513 | 509～512 |
| 关闭标签，静置 5 秒 | 126～144 | 127～146 | 286～290 | 286～291 |

复用后私有提交差距接近 448 MiB，工作集区间重叠。结论只适用于本次 Chrome 页端预热，不能按 16 路相乘，也不能据此推断物理内存下降或崩溃已消失。

**[回调内扩容](../ICP-React/tests/e2e/sdk-decoder.spec.ts)** 在第二路 PCM 透传中额外申请并归还 64 MiB，不写满。两浏览器的旧堆视图均脱离，页端从 67108864 增至 81264640 字节。4 次交付各 320 字节逐字节正确，回调中挂断、恢复前一路、同步抛回原对象、同号重开均保持次序。512 MiB 组同一操作未增长。独立的 99 次纯语音开停里，64 MiB 实例没有增长，99 个音频上下文全部关闭。对照中的 253 个上行包和编解码回环仍符合[原件内容](#页端原生编解码实验)。

**打包链。** 两款浏览器分别通过 18 项独立 SDK 回归（排除单独的 16 播放器高压组），另各通过 28 项 `test:sdk-bridge`。首次收集用例时，分档模块把 37 项独立清单当作六改件报错，未启动媒体。已将分档清单检查移到 `runLadder` 的首行，仍在申请资源之前执行。后者含合成 H.264 1080p25、WebCodecs 单双路、WASM 单路、16 个已解码画面的缩放像素对照、模拟设备和开停。未做 16 路完整解码。

每浏览器同页轮换监控、点呼、会议各 8 次，其中共 12 次在建链时挂断。含预热各创建及回收 50 个专用线程、13 个音频上下文、12 个播放器和 8 个采集替身。38 个停止端口均有确认，12 个未初始化的解码线程单独终止。静置 30 秒后在用线程与定时器为 0，页端仍为 64 MiB。Chrome 接收和归还均为 367 帧，其中绘制 340 帧。Firefox 接收和归还均为 444 帧，绘制 419 帧。Chrome 开停后静置 30 秒私有提交与工作集为 568 和 760 MiB，Firefox 无同口径读数。与上表的空白宿主分开统计。详见[复测方法](build-contract.md#页端预热增长与真实打包链的本地回放)。

## 摄像头上行与同一采集器重开

2026-12-21，Windows x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。以 `ae14415` 的各组为对照。下表各行只改变 `sdk/multi/js/msp-plugin.js`，页端 `ICPSDK_ALL.js` 仍为 `750ef0b93561`。独立 SDK 保留 37 个运行文件，与原件差六份。工作台按同源六文件清单覆盖。这里的 SHA-256 显示前 12 位，完整值见各次本机构建清单。

| 选项 | 新目录 | 播放器字节 | 播放器摘要 |
| --- | --- | ---: | --- |
| 独立候选 | `candidate-8c754ba05a2de663dda5` | 16443751 | `3b9c6e7f90a5` |
| 单独退回逐路画布 | `candidate-0adcc297e5b8d8d2b215` | 16441148 | `12c04d9ff6a8` |
| 常速工作台 | `media-75029c25c03ac459aaad` | 16443751 | `3b9c6e7f90a5` |
| 弱音速率实验 | `media-3e3bd7f271e83615552f` | 16448409 | `9b1e9e2d6674` |

[夹具](../ICP-React/tests/e2e/camera-input.ts)对真实 `VideoCapture` 提供 320 × 180、25 fps 合成视频，截住异步成功结果，释放后再放行。下表每组两轮，原件只做原有路径。候选还覆盖转换器加载中止和上级在首包同步挂断。Chrome 提供主线程轨道处理器和原生编码器，Firefox 仅走隐藏视频与画布。所有结果均先记状态、后做夹具清理。应用自行创建的容器保留。

| 观测 | 锁定 .090 原件 `b792168345c3` | 常速候选 |
| --- | --- | --- |
| Chrome 采集次数、编码器关闭 / 创建 | 12 次，0 / 6 | 22 次，6 / 6 |
| Chrome 函数表归还 / 登记 | 16 / 18，软件路径每次留一个 | 32 / 32 |
| Firefox 函数表归还 / 登记 | 4 次，8 / 8 | 8 次，14 / 14 |
| 延后 `play()`，放行后再等 280 ms | 两浏览器原轨道都已停止，但定时器重新出现，每次仍收到 9～10 包 | 定时器为空，挂断后 0 包 |
| 画布回退 | 视频仍关联旧流，保留 57600 像素 | 视频解除关联，像素归零 |
| Chrome 请求垃圾回收后的采集器弱引用 | 12 / 12 仍可达 | 0 / 22 仍可达 |

Chrome 本轮旧版另有 3 次已关闭控制器继续入队的页面错误。候选未记录页面错误。Chrome 软件编码的 8 次同帧对照，将复用画布和新画布上全部 RGBA 字节逐一核对，差异为零。所有实际 I420 输入的申请和释放数量相等。回调表归还不代表 C++ 内部分配同时释放，原生复编另测。弱引用只作诊断，Firefox 未代填回收结果。原件的历史问题按已知行为记录，不把反例用例通过理解为问题已解决。

**同一对象重开。** 第一轮隐藏视频等待播放时停止，第二轮收到完整画面后才放回旧结果。Chrome 另连续两次使用软件输入。最后移除合成轨道并派发 `removetrack`，验证静默画面继续输出，主动停止后计时器与迟到包均为零。Chrome 共开 5 次、Firefox 4 次。早期夹具在 Firefox 对已经主动停止的轨道模拟 `ended`，另注册的观察者也未收到，已改成两浏览器相同的移除轨道流程。本机保留原失败记录。未实际拔插硬件。

复测见[构建与交付规范](build-contract.md#摄像头上行与同一采集器重开)和[视频学习第 48 节](video-monitor.md#48-为什么摄像头灯灭了还可能收到视频包)。

**常速组合循环。** 两款浏览器分别在同一页执行 20 轮监控、3003 视频电话和 3006 会议，各 60 次。30 次出图后停止，另 30 次在建链中停止。含预热均创建并关闭 122 个专用 Worker、31 个音频上下文，挂载并停止 30 个播放器及 20 个采集替身。92 个停止端口均收到确认，另 30 个未初始化的解码线程独立核算。没有请求实体设备。静置 60 秒后在用线程和定时器均为零。Chrome 接收 / 归还 883 / 883 帧，其中 824 帧进入绘制。Firefox 接收 / 归还 1064 / 1064 帧，其中 1014 帧进入绘制。提前释放会使部分帧未进入绘制，不能把归还数当播放帧率。

Chrome 进程组采样的工作集开始 / 结束约 801 / 953 MiB，私有提交约 1547 / 997 MiB。以本机短测首尾样本记录，缓存、共享进程与调度均影响数值。Firefox 未使用 Chrome 的进程统计，不能外推现场内存或解释崩溃。此循环测量与上面的独立真实采集器测试分开。

**构建阶段的内存。** 同机 Node 26.8.1，在新的 Node 进程中调用同一默认 `sdkRuntime(false)`，改动前后三次，未强制回收。以 `process.resourceUsage().maxRSS` 取峰值，`performance.now()` 记录导入模块后到清单核对结束的时间。旧逻辑 857～861 MiB、1884～1938 ms。[暂存内联正文](../ICP-React/build/player-shell.ts)后 335 MiB、957～982 ms，6 份清单的 37 个文件路径及内容摘要完全相同。退出前常驻集约 288～291 / 298 MiB，没有下降。文件系统缓存、编译器预热和 GC 时机都会影响结果。这只说明本机装配临时峰值降低，不能当作浏览器播放节省了 500 MiB。

## 页端原生编解码实验

2026-12-21，同机两浏览器。仅对独立 SDK 显式启用。编译使用本地核验过的 Emscripten 3.1.70、Python 3.12、原归档库和 .090 C++ 输入。原版内联 WASM 为 12136094 字节，摘要与原单线程文件一致，前 12 位 `fbbbb9ed0e3b`。两处 JS 胶水、实例和运行位置独立，未用 Worker 胶水直接替换原加载器。只在[额外实验](build-contract.md#页端原生编解码实验)嵌入本次整对胶水与二进制。与默认独立候选逐项对照，37 份文件中只变更 `msp-plugin.js`。没有新增网络文件。

| 用途 | 组名 | JS / WASM 的 SHA-256 前 12 位 | 对应独立目录及播放器摘要前 12 位 |
| --- | --- | --- | --- |
| 同工具链旧逻辑计量 | `before` | `3a8fdeb6ccd2` / `9695dc9ac932` | 仅短命测试线程 |
| 仅释放上行，计量 | `after` | `2cb670e0dd28` / `af4f3eb91b08` | 仅短命测试线程 |
| 仅释放上行，无计量 | `camera` | `eec9120ec75f` / `6f1e4f6622fc` | `candidate-889c65efc8d97a97d499`，`6bda080150a6` |
| 同时处理页端下行，计量 | `measured` | `1439269a3248` / `994e02ee5e77` | 仅短命测试线程 |
| 同时处理页端下行，无计量 | `page` | `b1493299a73c` / `219448253087` | `candidate-586226dc0fb100ad370f`，`6bbf04964339` |

**计量范围。** 用 [mallinfo](../ICP-React/src/sdk/wasm/camera-heap.h) 读取整个实例分配器在用字节。旧逻辑组也从源码复编以取得相同口径。锁定原件和不含计量接口的候选只对照内容与行为。每次对照的四组均为 512 MiB 初始线性内存，上限 2 GiB，测试前后线性内存长度不变。下列数字既不是现场进程内存，也不能跨独立试验相加。

- [摄像头上行](../ICP-React/tests/e2e/camera-encoder.ts)每组在新线程内复用同一实例 16 轮。每轮按基础注册、软件回退各初始化一次，640 × 360、25 fps 参数，3 张合成 I420 图片及 PCMU、PCMA、AMR 各 3 包。旧逻辑从 144 增至 179185024 字节，约 170.9 MiB。释放组每轮均回到 144 字节，随后四种格式分别在首包同步挂断，也回到 144 字节。连续调用未按墙钟匀速送入，不能推算实际 CPU 或会议持续时长。
- [同实例页端解码](../ICP-React/tests/e2e/page-decoder-heap.ts)单独 32 轮，复用三个回调编号，交替模式 0、1，每轮初始化并解一包 20 ms 的 PCMU 静音。每次按同一个 `cid` 调用 `StopRTPParse`。旧逻辑最后归还测试输入后仍为 51624368 字节，约 49.2 MiB。只修上行的计量组也得到相同结果。完整编解码计量组第一次停止时仍为 1613656 字节，释放当前解码器后回到含输入的 320 字节，每轮相同。归还输入后恢复到 144 字节。
- 完整实验另做 16 轮留尾包，单轮保留同一时标下的 32 个合成分片，停止同号两次，逐轮回到 320 字节。另在 PCM 回调内释放并立即开新代、嵌套解一包再返回，两次有效注销、重复注销返回 0，新消费者只收到一次，仍回到 320 字节。另在 H.264 解复用回调内同步删除队列并重开同号，旧代只收到标记 11，新代按顺序收到标记 21、22，时标 39600、43200，未交付旧触发包 12。该项只检验组帧及回调，没有把手工片段交给视频软解。

**内容对照。** [逐包核对](../ICP-React/tests/e2e/camera-encoder.spec.ts)每组正常上行共 253 包，项目 PT 102 共 109 包、0 / 8 / 114 各 48 包，48 个视频帧尾标记。长度序列和整段 SHA-256 均为相同结果，摘要 `49b9fa4c7ce120101ea7a8c1452336600458b82532c97ef743564abe39c44aff`。另与原件在独立线程做 320 × 192 编解码回环，核对 RTP 包长、PCM 和 I420 输出摘要、时标与停流统计。两组均输出 48 个音频块及 15 帧视频，最后一帧未等到下一个 RTP 时间戳，按原语义不补发。

**实际播放器装配。** [浏览器探针](../ICP-React/tests/e2e/camera-probe.ts)只在隔离页面观察本次实例的实际导出，不改变二进制。完整实验 Chrome 22 次和 Firefox 8 次均按当前上行编号销毁，先注销再归还函数表。解码侧[同页 99 个播放器](../ICP-React/tests/e2e/sdk-decoder.spec.ts)各记录 130 次初始化，34 次最后消费者注销，误销毁 0 次，实际回调编号共 3 个，音频上下文 99 / 99 关闭。Chrome 强制回收后未观察到旧播放器可达。另在第二路 PCM 通知内挂断自己，立即恢复第一路并送包，再抛出上级异常，收到的次序均为「第二路、第一路、原对象同步捕获、第一路、同号重开」，额外三个音频上下文都关闭。仅覆盖指定模块、合成输入和回调路径，尚未验证其它上级预热模块、实体设备、所有编码参数与长期负载，未切换正式入口。

## 十六路同步显示的读回

同机 Chrome 159.0.8154.108 无头，16 个实际播放器，各自取 1920 × 1080 已解码 I420，输出 320 × 180，目标每 40 ms 一批，持续约 10 秒。初次常速独立回归 18 项中 1 项失败，173 批共 2768 个帧句柄均关闭，但结尾 16 个亮度值全部为零，记录时长约 16.59 秒。跟踪最后几张截图有可区分的灰阶。该次没有独立读回计时或上下文丢失探针，故障原因未定，不能断言播放期间一直黑屏。现场保留于本机 `dist/reports/wall-all-zero-3b9c6e7f/`。

后续按共享、逐路、原件、原件、逐路、共享次序串行复测。新增[每格像素与上下文探针](../ICP-React/tests/e2e/sdk-wall.ts)。六次均区分 16 种亮度，未收到上下文丢失事件。读回指依次同步读取 16 张目标画布各一个像素所用总时间，包含等待图形任务的可能耗时。不能当作单帧渲染时长或显示器延迟。

| 组别 | 两次绘制批次 | 两次读回 ms | 去首批后最长启动间隔 ms |
| --- | --- | --- | --- |
| 共享 | 204 / 219 | 5752 / 6214 | 564 / 449 |
| 逐路 | 202 / 216 | 10468 / 11679 | 395 / 419 |
| 原件 | 196 / 210 | 9834 / 10867 | 618 / 611 |

后续带系统计数器的临时诊断在提交余量 2790 MiB 时主动关页。单独显示测试增加[内存保护](../ICP-React/tests/e2e/sdk-wall-memory.ts)，启动余量和运行底线分开，按尺寸保存，未完成单列。原亮度、帧关闭和中间画布断言保留。这批不涉及 RTP 解析、16 路视频解码、真实现场或八小时长稳。

## 等待中挂断与同号重开

2026-12-20，Windows x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。对照 `7274a88` 的常速组合 `media-5bd6a90f35e57fc521f0`。修复后的独立 SDK `efe9a0abdbd352de126c`、逐路版 `f44b4253ce8eaee8da4b`、完整常速 `media-6d277b853a5cc1e6e69e`、弱音实验 `media-a949014e6651a4f523fb` 分别与前批同组选项逐项比较，都只改变 `ICPSDK_ALL.js`，页端 297334 字节，SHA-256 前 12 位 `750ef0b93561`。本节浏览器媒体结果为常速组，与下节弱音实验分开。旧站点、服务器、MSP、共享线程、原插件和正式入口没有切换。

**主动挂断不再等设备响应。** [五个等待点](../ICP-React/tests/e2e/pending-video.ts)分别在 3003 电话和 3006 会议中主动调用两次原本地关闭。使用真实 RTP 和解码线程，暂停第一代结果，不送实际媒体包。等待 800 ms 后按 Worker 对象清点，再在同一 DOM 以原 `cid=4001` 反向切换业务。第二代挂载后才允许第一代继续。800 ms 是观察时刻，不是精确退出耗时。

| 等待点 | 上一批挂断 800 ms 后 | 修复后两浏览器结果 |
| --- | --- | --- |
| 找到容器，等待交还节点 | 每次仍有两个专用线程 | 线程归零，无采集器 |
| 设备授权结果尚未交付 | 未做此组 | 先停采集器，之后到达的一条合成音轨、一条画布视频轨均从 `live` 变为 `ended` |
| 采集初始化完成，尚未开始 | 两线程、一个未停止的采集器 | 线程归零，采集停止一次，无启动 |
| 已启动采集，等待解码探测 | 两线程、一个未停止的采集器 | 线程归零，采集停止一次，无轮询残留 |
| 上级预置预览，等待解码探测 | 未做此组 | 挂断未登记连接保留原节点身份，正常挂载后仍交由原视图流程管理 |

前后三个共同等待点各 12 个场景。新版加两项共 20 个场景，旧路均发两次 101，一次专用端口确认，一次空闲解码器直停。重开后每路只挂载新的播放器一次，无旧路二次 stop。最终每行 4 个线程均退出、3 个停止确认，音频上下文及轮询回到原基线，实际设备申请为 0。

**失败与同步重入。** 初版 `media-d0ef95bfcd3c21904fb6` 在两款浏览器都复现采集器构造抛错和构造内同步挂断留下预览。首轮测试还把非打开消息错当成异步处理完成，改为只等待 [ONPEN 5](../ICP-React/tests/e2e/failed-video.ts) 对应的原 Promise，再复现并修复。预览现在先于采集器构造登记，绑定静默发送条件前登记采集器。构造、初始化、播放器构造三种失败均原样返回故障对象，六组各两个线程全部归还。容器持续缺失的自然超时及中途挂断都按原字段收到一次 `onMediaNotify`，`rsp` 为字符串 `'-1'`，`cid` 为数字。两款浏览器定向实测 3017～3060 ms。主动挂断先停止线程，未改三秒等待和回调顺序。

**独立宿主的 16 个监控窗口。** [页端并发取消](../ICP-React/tests/e2e/sdk-opening-wall.ts)在两款浏览器各重复 4 次。每次一半等容器，一半等解码探测。第一批逆序挂断，16 个收包停止回报还未派发就同号重开，交还旧结果后 16 个新连接仍在。随后合成换页。两代共 64 个线程替身各退出一次，32 个原生端口回报，未下发编解码初始化，16 个上级容器仍为原对象。没有启动 32 个实际并行 Worker，不用于评价现场多路吞吐。

**交替开停与静置。** 每浏览器在同一页做 20 轮监控、视频电话和会议，共 60 次。奇数轮本地 H.264 1080p25、目标 4 Mbps、首绘后关闭，偶数轮 30 次在原容器等待处立即挂断、不送媒体包。采集用原无设备静默路径。含预热每组 122 个实际专用线程均退出，92 个停止端口均收到确认、30 个未初始化解码器直停。31 个音频上下文、20 个采集器和 61 个临时 URL 均归还。提前挂断组没有新建播放器、音频上下文或采集器。模拟器的 URL 回收由测试探针辅助，不能据此判定旧模拟页会自行撤销所有 URL。

Chrome 收到和归还各 985 帧，实绘 891 帧。Firefox 收到和归还各 1049 帧，实绘 936 帧。最后静置 60 秒，两组均无线程、轮询或新帧。Chrome 浏览器进程合计工作集和私有提交从预热后约 848 / 1465 MiB 变为约 944 / 1009 MiB。只做一轮长组，浏览器自身内存池、机器上的其它任务和采样时刻都会影响数值，Firefox 没有同口径进程数据。保留此前 Firefox 退出超时的记录，不将本轮通过当作现场崩溃已解决。

工程检查通过 49 个单测文件 242 项、91 个原始输入和三套协议的 15 份消息表。两浏览器各通过独立 SDK 17 项、完整组合 27 项、候选工作台 38 项。站点构建与校验 3 个页面、70 个锁定文件、80 个站点文件。核对 100 项上游输入、独立原件与两个独立候选、基础媒体及两个完整组合。5173 和 4378 从实际 HTTP 响应各读 37 份文件与独立清单逐项核对，分别匹配锁定原件和本节常速候选。复测见[构建规范](build-contract.md#等待中挂断与同号重开)。没有重跑下节的变速计时或改写其版本归属。

## 连续弱音的恢复实验

2026-12-20，Windows x64、i7-7700K、可见 16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0 无头。完整常速组合 `media-5bd6a90f35e57fc521f0` 与本机实验 `media-28f2b39690c33dd07be9` 只改播放器 `msp-plugin.js`，其 SHA-256 前 12 位分别为 `d032c2ef022c` 和 `7bd9ce0eb9f3`。其余五个改件相同。独立 SDK `0503fd7d17e23b9664b4`、逐路版 `086ba99a473935e8f48c` 和普通组合与本轮实验前一致。参见[复测命令](build-contract.md#连续弱音的恢复实验)与[原理](video-monitor.md#46-已经保留所有弱音包为什么还是不能直接启用提速)。

**暂不在常规版本开启。** 下表每次只开一路本地模拟 3003 视频电话。H.264 1080p25，目标 4 Mbps，保留真实 RTP 和解码 Worker。首帧后送 24 秒的 8 kHz 单声道 G.711 A 律，每包 160 点、20 ms。第 51 包进入页面时占用主线程 1200 ms，音频仍由线程按节拍送包。固定弱音除编号外是 +24，弱噪声用确定性正负 24，均无整包数字静音。Chrome 先实验后常速，Firefox 相反，每个组合每种信号两轮，共 16 次串行通过。未接麦克风、真实业务或外网，输出增益为零。

下表中位数、P95 和末包均为每轮从实际投递到计划起播的时差，单位 ms，取两轮范围。恢复点是按首包后的名义节拍观察，最后一次达到 200 ms 后，余下标记持续低于 200 ms 的第一包。列内数值分别取范围。常速组在 24 秒内均未恢复。

| 浏览器与信号 | 常速中位数 | 实验中位数 | 实验 P95 | 常速末包 | 实验末包 | 实验恢复点（秒） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 固定弱音 | 1244～1262 | 551～563 | 1194～1202 | 1246～1262 | 170～185 | 18.74～18.84 |
| Chrome 弱噪声 | 1256～1262 | 508 | 1181～1183 | 1262～1267 | 167～172 | 17.92～18.04 |
| Firefox 固定弱音 | 1279～1280 | 579～584 | 1223～1227 | 1281～1286 | 165～191 | 19.12～21.20 |
| Firefox 弱噪声 | 1237～1274 | 525～536 | 1198～1213 | 1237～1269 | 175～181 | 18.24～18.44 |

每次均核验全部 1200 个输入和播放标记的先后与采样值，允许已有的块首淡入。每路只有一次超过一个采样点的计划播放间隙，节点计划时段重叠为零，已提交提前量峰值不超过约 130 ms。实验每轮提速 432～448 个播放块，累计缩短约 1076～1101 ms，最后一次提速时已收到 921～979 个包。含预热每轮 4 个专用 Worker、2 个音频上下文均退出，收到与归还的帧数相等。调度器和浏览器时钟精度、合成输入与探针都会影响恢复位置，未测真实声卡输出或口型同步。

**短通话仍能听到明显延迟的风险。** 实验组另跑两浏览器的六秒四条件各一次。正常送包全程常速，末包分别为 65、99 ms。主线程阻塞且连续弱音时分别为 994、1019 ms。有静音时主线程阻塞末标分别为 136、144 ms，延后投递组为 130、160 ms。有静音时各保留 150 个标记及 95～96 个静音包。六秒结果不能用二十四秒的末包代替。各条件仅一轮，其中 Firefox 正常组与工程检查重叠，不根据这组数值评判浏览器优劣。

**音调反例。** 初版 `media-89eb62d7e2628b10e1c6` 对 200 Hz、峰值 96 的弱正弦也提速。[离线重放](../ICP-React/tests/e2e/weak-audio.ts)在两款浏览器的 44.1 kHz 与 48 kHz 输出分别测得约 213.33～213.34 Hz，升高约 112 音分。增加基频保护后，30 个正弦块全部常速，四次重放均测得 200 Hz。另送同峰值非周期弱噪声，只有实验版达到 1.0667 倍。每组均验证 120 次媒体透传，挂断时仍有活动节点，首轮创建的 37 个节点全部断开，重放旧入口未新增输出。单一基频与人工噪声不足以代表人声。保留这一反例，不据此推荐生产启用。

新版报告用 `npm run report:call-timing -- --weak-pace` 生成 8 对独立的长组记录，旧入口仍为 16 对六秒记录。`npm run test:timing-report` 两款浏览器均通过。逐对检查曲线段数、点图、Home、End、恢复定位及前一包，核对横表和窄屏表格。320、390、768 像素下未见横向溢出、脚本异常或网络访问。模板不包含原始音频和整份调试记录。

常速与实验各在两款浏览器交替执行 8 轮监控、视频电话和会议。每组 24 次中有 12 次在播放器登记前要求停止。含预热每组 50 个 Worker、25 个音频上下文、16 个采集器、25 个临时 URL 均已回收，38 个停止确认、12 个空闲解码器直停，30 秒后未出现新活动。Chrome 常速 / 实验的收到与关闭数为 385 / 381，实绘 360 / 361，Firefox 分别为 456 / 467 和 442 / 448。Chrome 常速组的浏览器进程合计工作集与私有提交从预热后约 865 / 1489 MiB 变为停止 30 秒后的 853 / 995 MiB，实验组从 873 / 1475 MiB 变为 840 / 977 MiB。Firefox 没有同口径进程数值。这里不人为阻塞设备授权，不能证明等待权限时的主动挂断也能立即归还。

两款浏览器的两个组合各通过 25 项媒体回归。工程检查通过 49 个单测文件 238 项、91 个原始输入和三套协议的 15 份表。站点构建及核验为 3 个页面、70 个锁定文件、80 个站点文件。复核 100 项上游文件、独立原件与两套独立候选、基础媒体、普通与实验组合。没有改运行锁或接入正式环境。

## 多窗口操作指引

2026-12-20，离线多窗口 `explore_more` 的[指引](../ICP-React/src/pages/workbench/components/operation-guide.tsx)直接使用快照。登录、选摄像头、开始监控、查看画面四步按实际状态标注。弹窗跳转不触发接口调用。选视频电话、会议时按已有通话切回实际窗口，原容器和非鉴权 JSON 草稿不重建。独立 UMP 仍是四格，提示链接另开多窗口 SDK。插件和真实联调不装配此功能。

初版指引关闭时隐藏的说明仍能被按文字定位的测试匹配，首轮打包 Chrome 的 38 项中有 7 项失败。改为仅打开时创建内容，没有放宽原定位和断言。复测开发 Chrome、打包 Chrome 159.0.8154.108、打包 Firefox 162.0 各通过 38 项。含键盘 Esc 返回原入口、逐步核对请求数、跨接口查日志时保持原画布，以及 320 × 568 下从其它窗口回到窗口 16 的点呼和会议并分别挂断、离会。另用 Chrome 检查 320、390、720、761、844、1101、1440 像素布局。未做真人读屏验收。

`npm run check` 通过 48 个文件 230 项单测及三套协议的 15 份表。构建和 `verify:demo` 校验 3 个入口、70 个锁定文件与 80 个站点文件。`verify:upstream` 共 100 项，含既有 5 项差异。未刷新媒体运行锁。

## 开发服务保存后空模块

2026-12-20，Windows 本地 5173 站点返回 HTTP 200，Chrome 冷开多窗口页面却报告 `monitor-wall.tsx` 缺少具名导出 `Sample`。请求该模块只收到 175 字节的空源映射。磁盘上的 13112 字节源码、导出和 Git 内容均完好。让 Vite 重新读取这个文件后恢复。

在工程 `.cache` 的独立临时目录启动一次性 Vite，取一个只导出 `draw` 的 TS 模块，读一次后清空、间隔中读取，再写回不同返回值。名义分段间隔分别为 2、6、15、25、45、95 ms，另含一次本地请求耗时。默认设置六次都可在中途取到空模块，前四次在写回后等 500 ms 仍取到空模块。使用[开发服务配置](../ICP-React/vite.config.ts)的 `awaitWriteFinish`，每 25 ms 观察，大小稳定 175 ms 后通知。六组中途仍返回前版，结束均为当次新版。该实验能复现一种成因，不能确定最初使用哪个编辑器，也不覆盖任意长时间写入。静态站、构建和 SDK 不使用此监听。

## 设备目录定位与满屏释放

2026-12-20，在 `662456d` 的 SDK 基础上只改 React 联调台的选择和提示。Chrome 159.0.8154.108 开发站、打包站及 Firefox 162.0 打包站各 36 项通过。开发站两浏览器另各 3 项定向，完整 SDK 组合站各 5 项定向，含重复容器、跨标签重复目标、窄屏登录、跨组定位、断流和视频电话与会议。原容器和目标重复的拒绝码仍分别为 `-2` 与 `-5`。

自动演示开第一路后，手选第 16 路播放园区大道。在设备目录往返第 1 和第 16 路，核对选框、键盘焦点、整格可见、请求数不变及 `playerDiv1` 仍挂载。手填另一号码时提示当前停止对象，切到空闲窗口 2 不发请求。补满 16 路后改选新设备仍保留原 16 路，明确停止窗口 1 后窗口 16 的画布仍在，全部释放后画布为零。单测另覆盖前导零、接通及释放中、失败、同号轮巡、点呼和会议。详见[操作步骤](demo-quick-start.md#第一次手动看监控)。

最初增加登录说明后，320 × 568 下登录按钮只显示约 74%。缩短文案后，320 × 568 和 390 × 844 的首屏按钮均完整可见，未放宽断言。站点检查覆盖 3 个页面、70 个锁定文件与 80 个站点文件。另对回环服务逐个请求独立清单中 37 个运行文件，5173 与锁定原件一致，4378 与候选 `0503fd7d17e23b9664b4` 一致。两站的手动入口、自动演示、媒体模拟器均返回 HTTP 200。

## 视频点呼下行计时

2026-12-20，Windows x64、i7-7700K、16347 MiB。Chrome 159.0.8154.108 与 Firefox 162.0 无头，原件使用多窗口 .090 锁定站点，完整组合 `media-5bd6a90f35e57fc521f0`。Chrome 先原件后组合，Firefox 顺序相反。每款每版 4 个条件各 2 轮，串行共 32 次通过。另有先行调试样本未计入。每次单路 3003 模拟视频点呼，H.264 1080p25、目标 4 Mbps，视频出首帧后在真实 RTP 和解码 Worker 路径中加入 6 秒单声道 8 kHz PCMA，每包 20 ms、160 点，共 300 包。输出增益为零，未请求硬件。上级页面、摄像头和网络对端均为合成条件。见[计时原理](video-monitor.md#45-点呼的声音晚了一秒怎么区分是哪里在等)和[复测命令](build-contract.md#视频点呼下行计时)。

每包从 RTP 线程**实际投递**到该包在 Web Audio 块内的**计划起点**计时，含页面消息、播放队列和设备提前量，不含投递前等待、上行和物理输出。下表是两轮各自的 `totalMs` 中位数范围和最后一个弱音标记的时差范围，单位 ms，四舍五入。有静音时最后一个标记为编号 274，约在第 5.48 秒投递，随后还有 25 个静音包。连续弱音时末包编号 299。

| 浏览器与条件 | 原件中位数 | 组合中位数 | 原件末标 | 组合末标 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 正常送包 | 79～80 | 83～86 | 77～78 | 90～91 |
| Firefox 正常送包 | 76～88 | 72～89 | 72～93 | 64～89 |
| Chrome 页面阻塞，连续弱音 | 1251～1259 | 1235～1249 | 1235～1258 | 1234～1248 |
| Firefox 页面阻塞，连续弱音 | 1274～1281 | 1264～1270 | 1273～1287 | 1255～1281 |
| Chrome 页面阻塞，有静音 | 1253 | 147～158 | 1258～1264 | 128～138 |
| Firefox 页面阻塞，有静音 | 1258～1281 | 156～163 | 1262～1272 | 141～146 |
| Chrome 延后投递，有静音 | 1251～1263 | 142～149 | 1266～1271 | 134～141 |
| Firefox 延后投递，有静音 | 1254～1266 | 153～154 | 1271～1272 | 140～143 |

**无中断时没有稳定的提速证据。** 连续弱音两种条件各自保留了 300 个标记。第 51 包占用主线程 1200 ms 以后，组合的已排程峰值仍不超过约 130 ms，但从页面入口到提交播放的 P95 达到 1154～1197 ms，末标仍然延迟 1234～1281 ms。该信号刻意高于数字静音且缺少可匹配的周期，测试没有硬删连续弱音。只观察已排程水位会漏掉未提交的积压。

**有静音时可以逐步追赶。** 每秒先送 25 包弱音再送 25 包数字静音。原件与组合的 150 个弱音标记均按序排入，原件排入 150 包静音，组合排入 94～95 包。组合两类中断组均从名义第 4 秒的弱音开始，余下各标记按名义时钟的时差均低于 200 ms。相对第 2.2 秒中断结束约过了 1.8 秒。由于静音段没有标记，不能据此给出更精确的恢复时刻。全程 P95 仍可超过 1 秒。

两种中断位置可以用组合的相同信号区分。主线程停顿时实际投递到页面的 P95 为 Chrome 1040～1041 ms、Firefox 1060～1063 ms。仅延后源端 1200 ms 再补发时，上述 P95 分别为 1～2 ms、9～12 ms，延迟在实际投递前已经出现。后者若按名义节拍统计，组合的 `fromTickMs` P95 为 1262～1271 ms。两轮均核对到页和关闭帧数相等，含预热每次 4 个 Worker 和 2 个音频上下文全部退出，结束时轮询为零。无头环境、主线程探针、计时器和背景任务会影响毫秒读数。本组不能判断现场 1～2 秒延迟的根因、音画同步或听感。

### 本地逐包对照图

`npm run report:call-timing` 将上表 32 份结果生成 16 对。按[复测步骤](build-contract.md#视频点呼下行计时)在本机打开 `dist/reports/call-timing.html`。Chrome 和 Firefox 分别遍历 16 对，每对取位置 0、25、50 和末位，原件与候选共 128 行。桌面表和窄屏转置表的毫秒数均与报告内对应的数值一致。每条静音曲线恰有六段，连续弱音曲线各一段。检查键盘 Home 与 End、点图定位、320 / 390 / 768 像素宽度下的页面与表格宽度，均未出现脚本错误或站外请求。初版在手机上把版本号和部分数值挤到可见区外，调整为纵向选择和按时间段逐行展示后复测通过。

本轮 `npm run check` 共 48 个单测文件、230 项通过，另通过类型、格式、Lint、91 个原始输入与协议校验。构建及站点核验通过。独立 SDK、逐路版、基础媒体和完整组合重新验过摘要。`verify:upstream` 对照已登记的 `687af2e` 样本，共核对 100 项，5 项均属已登记差异。缺失的原始备份索引未重建，该检查不代替 `verify:original`。

## 透传中挂断与同一连接增减窗口

2026-12-20，Windows x64、i7-7700K、16347 MiB，Chrome 159.0.8154.108 与 Firefox 162.0，无头。本轮独立候选 `0503fd7d17e23b9664b4`、逐路画布 `086ba99a473935e8f48c`、完整组合 `media-5bd6a90f35e57fc521f0` 均已构建并核对摘要。与上一轮独立候选 `c485294543f65f0c7881` 比较，37 个运行文件中只有 `sdk/multi/js/huaweiSDK/ICPSDK_ALL.js` 字节变化，SHA-256 前 12 位为 `86f6a3d5f5f6`。相对锁定原件仍是 6 个改件。独立包按原顺序加载，校验 314 项方法签名。普通站点、上级脚本、插件与协议不随实验切换。

### 两个可复现的问题

1. 在[独立空白宿主](../ICP-React/tests/e2e/sdk-pending.ts)给实际 .090 页端送合成的 114。上级在第二次 `onMediaNotify` 内同步断链，前一版在两款浏览器均抛出访问空连接 `videoPlayers` 的异常。改后先按原参数通知，仍有原连接和播放器时才继续本地播放。旧线程的迟到包没有进入同号新连接。
2. 仅修正音频的中间候选 `6379de05c7606c87d4fe` 在 Chrome 仍会误投视频。甲收到后移除自己和丙，保留乙并加入新窗口，原下标循环把 112 的第 7 批与 115 的第 5 批给了新窗口。现按[本批接收者](video-monitor.md#44-上级在音频通知里挂断下一行还能继续播放吗)检查，三个分支的第一批均只有甲和乙，下一批为乙和新窗口。112 只回 `130/7` 和 `130/8`，随后停止。两张 115 连同四个克隆共 6 个句柄全部关闭。

### 下行首包、同号入会与反复开停

[点呼用例](../ICP-React/tests/e2e/call-audio.ts)使用本地模拟器和已构建的完整组合，保留真实 RTP 处理和解码 Worker。合成 1080p25 H.264 首帧后，等 122 开启 PCM 透传，再送四个单声道 8 kHz PCMA 包，每包 160 点。两浏览器均在 3003 点呼首包通知里挂断，收到 1 次通知、0 次本地播放器输入。随后复用同一媒体编号走 3006 会议，四包均按通知、播放器、入队顺序到达。把独立透传副本清零后，播放器仍得到交替的 +8 和 -8。包含预热的 6 个 Worker、3 个音频上下文、2 个采集器、3 个临时 URL 均释放。输出静音，未请求真实设备。

每浏览器通过 `test:sdk` 16 项、`--no-surface` 定向 6 项、组合媒体 24 项、组合界面 35 项和 20 轮同页重开。Chrome 组合媒体的 23 项与新增首包用例分两次执行，Firefox 同次执行。20 轮单路监控各退出 40 个 Worker、20 个音频上下文、20 个临时 URL，结束时轮询为零。Chrome 到页 / 关闭 / 实绘 705 / 705 / 679，Firefox 766 / 766 / 734。Chrome 清空模拟器 124 行日志时可见节点从 556 变为 308，重新插入带样式日志后回到 556，事件监听计数均为 38。

另设 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`，每浏览器 24 次监控、视频电话、会议交替，含 12 次建链中断。含预热各退出 50 个 Worker，其中 38 个返回停止确认，12 个解码器未初始化。各 25 个音频上下文、16 个采集器、25 个临时 URL 均已释放。静置至 30 秒无新增，线程与轮询为零。Chrome 到页 / 关闭 / 实绘 389 / 389 / 370，Firefox 444 / 444 / 423。Chrome 浏览器进程合计预热后与静置末工作集约 808 / 845 MiB、私有提交约 1567 / 981 MiB。Firefox 未测同口径进程数据。上述短测可核对归还，不足以确定现场崩溃原因或证明无长期内存增长。

## PCM 工作区与设备暂停恢复

2026-12-20，Windows x64、i7-7700K、16347 MiB，Chrome 159.0.8154.108 与 Firefox 162.0，无头，输出增益为零。对比上轮独立候选 `57fe3027fd07a3f0f3e2`，37 个运行文件中仅 `sdk/multi/js/msp-plugin.js` 的字节变化，SHA-256 前 12 位从 `36d65d2bb20d` 变为 `d032c2ef022c`。完整独立候选 `c485294543f65f0c7881`、逐路画布 `ee44a0767e04c6d62641` 各 6 个改件，原件 `74efaea7f66027507dd8` 无改件。基础播放器组合 `media-f0553fc34070f28688c1`，工作台全组合 `media-7ba414eeddd7ddee0929`。各组分别构建、校验。原件、常规 Demo 和插件保持锁定。

### 分配次数与尾音

[调度单测](../ICP-React/tests/unit/pcm-audio-scheduler.test.ts)使用合成 8 kHz 单声道、假 Web Audio 设备和模拟时钟。每次交付两个 160 点的 Int16 包并排程一个 320 点块，共 3000 包、1500 块、模拟 60 秒。改动前先计量，再用相同口径复测。排除初始化时的队列和设备自身声道，320 点临时浮点数组从 1500 次变为 1 次，读取 `PcmRingBuffer.stats` 从 9000 次变为 0 次。1500 个独立输出块仍存在，首尾内容正确，所有结束回调已摘除。统计对象仍可按需读取。分配次数不能折算成浏览器私有内存或垃圾回收时间。另测跨环尾立体声、时标、容量拒绝、设备安装失败和提前销毁。原自适应候选在设备暂停期间没有收包时会沿用先前的静音历史，合成复现恢复后六包少留四包共 640 点。修复后 960 点全部保留。见[工作区与时钟](video-monitor.md#43-可以复用哪一段播放内存)。

浏览器[独立语音回放](../ICP-React/tests/e2e/sdk-speech.spec.ts)使用清单内中英文 `486.wav`，重采样到 8 kHz 单声道，末尾各加 160 点弱音。连续组及第 1 秒起中断交付 1200 ms 组共 8 次，每组输入与透传通知一一对应，字节差异为 0，尾标 160 点完整，排程提前峰值不超过约 130 ms。连续组无缩短。下表尾差按音频时钟，用最后一个输出块结束时刻减去所有输入的名义结束时刻，单位 ms。

| 浏览器与提示音 | 包数 | 连续尾差 | 中断后尾差 | 中断后实际排程点数 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 中文 | 515 | 98 | 148 | 73390 |
| Chrome 英文 | 261 | 114 | 556 | 36016 |
| Firefox 中文 | 515 | 98 | 156 | 73584 |
| Firefox 英文 | 261 | 98 | 578 | 36189 |

另用 `test:audio` 的测试响应 `e3838cde586e` 观察内部计数。两浏览器中文数字静音省略 / 周期缩短各为 6880 / 1936 点，英文 Chrome 为 3840 / 1904 点，Firefox 为 3840 / 1731 点。四组最终排队、活动节点、硬上限淘汰和排程失败均为零。中断恢复后的英文还有半秒以上尾差。诊断组与独立包单独运行，浏览器重采样、交付时刻和排程会波动，不拼接不同轮次的计数。未测可懂度、真实声卡或网络点呼时延。

[设备暂停测试](../ICP-React/tests/e2e/sdk-audio-lifecycle.ts)在空白宿主中驱动实际 AudioContext。锁定原件、共享画布、逐路画布三个版本，每浏览器每版各 3 次，共 18 次通过。第一版测试曾在 Chrome 逐路组把先播完的一块当成整批，取得 320 / 1600 点。改用先等六包全部排入，再等所有节点结束及末块后 150 ms 的条件重测。暂停期间没有新包，恢复前后各 960 点。每次共 18 次透传、两次暂停状态通知、一次停止。两个候选在自然结束时断开 6 个节点，挂断时断开另 1 个，节点上无遗留 `onended`，旧入口迟到调用不再创建节点。原件未主动调用节点的 `disconnect`，同样关闭了上下文。不能仅据此判定原件有内存泄漏。

### 交替通话与反复释放

双浏览器分别通过 `test:audio` 17 项、`test:bridge` 23 项、`test:bridge-ui` 35 项。完整组合设 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`，每轮依次监控、视频电话、会议，每款 24 次，含 12 次首帧前释放。模拟下行 1080p25 H.264，提前释放组未送解码包。计入预热，各 50 个 Worker 退出，其中 38 个已确认、12 个尚未初始化。各 25 个音频上下文、16 个采集器、25 个模拟器临时 URL 清理完毕。3、10、20、30 秒四个时间点均无新增资源，线程和轮询为零。Chrome 到页 / 关闭 / 实绘 366 / 366 / 342，Firefox 454 / 454 / 431。Chrome 浏览器进程合计预热后与最后静置时工作集约 892 / 842 MiB、私有提交 1554 / 973 MiB。Firefox 没有同口径进程读数。期间有轻量静态检查，计数用于核对释放，不能证明长期内存无增长。

纯语音另用独立候选同页 32 轮加边界用例，两款浏览器各 99 个上下文全部关闭，130 次透传均正确。页端解析器回调编号共 3 个，提前挂断后原 200 个包保留 0 个。Chrome 清除控制台并强制回收后弱引用可达实例数为 0，Firefox 未测该数。页端内联 WASM 线性内存长度起止均为 512 MiB。

## 16 路独立显示的逐批间隔

2026-12-20，基于 `6ee4da5`，在改动音频调度器前交错测量。[独立宿主](../ICP-React/tests/e2e/sdk-wall.spec.ts)使用锁定 .090 原件 `74efaea7f66027507dd8`、共享中间画布候选 `57fe3027fd07a3f0f3e2` 和逐路中间画布候选 `4cb4d67d84ca1c951b9e`。每套 37 个运行文件，后两套各有 6 个改件。Windows x64、i7-7700K、16347 MiB，Chrome 159.0.8154.108 和 Firefox 162.0，无头，图形后端未知。只测解码后显示，不经网络、RTP、解码 Worker 或 React。

每批用 16 份亮度不同的 1920 × 1080 I420 输入，克隆帧句柄，交给 16 个实际播放器，各自绘入 320 × 180。每组约 10 秒，目标每 40 ms 一批，忙时不补发。三轮分别按原件、共享、逐路循环轮换首组，第二轮先运行 Firefox，其余轮先运行 Chrome。两浏览器共 18 组，均核对 16 路亮度可区分、每路绘制次数等于批次数、每批 16 个句柄全部关闭。共享与逐路候选停后分别归零 1 或 16 个中间画布。

下表每列独立取三轮中位数，不能把列间中位数相加。全程帧率和最长间隔含启动。首秒后只取前一批起点已满 1000 ms 且有下一批起点的样本。P95 为该段第 95 百分位。耗时为毫秒。

| 浏览器与组别 | 每路 fps | 全程最长 | 首秒后间隔 P95 | 首秒后同步工作 P95 | 首秒后迟到 P95 | 首秒后最长 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 原件 | 20.89 | 596.7 | 59.2 | 53.7 | 5.8 | 82.5 |
| Chrome 共享 | 22.86 | 464.1 | 47.8 | 42.9 | 5.2 | 61.3 |
| Chrome 逐路 | 20.92 | 423.9 | 66.6 | 62.2 | 5.8 | 99.9 |
| Firefox 原件 | 22.07 | 316 | 51 | 46 | 5 | 112 |
| Firefox 共享 | 22.65 | 335 | 50 | 45 | 5 | 61 |
| Firefox 逐路 | 22.19 | 280 | 57 | 53 | 5 | 70 |

18 组全程最长间隔的起点均在首秒内。Chrome 共享组在最长间隔内的同步工作中位数为 35 ms，定时器到期后的迟到中位数为 425 ms。首秒后各组迟到达到 40 ms 的次数均为零，但仍有整批同步工作超过 40 ms。首次延后和后续同步绘制应分开检查。Firefox 共享组有一轮每路 21.48 fps，低于同轮原件 22.34 fps。现有证据不支持按浏览器强制切换绘制路径，保留 `--no-surface` 供对照。系统负载、图形后端、计时器精度和缓存会影响读数，期间另有少量编辑与单元测试。不能推定硬件瓶颈、显示器刷新或真实 16 路流畅度。

复测先构建和校验对应独立 SDK，再执行 `npm run test:sdk -- --grep '16 个播放器'`，原件加 `--original`，逐路加 `--no-surface`。每轮另存 `dist/reports/sdk-wall-*.json`，防止后续运行覆盖。[分段计算](../ICP-React/tests/e2e/sdk-wall-timing.ts)保留旧 `worst`、`afterFirst`，新增 `timeline` 和 `steady`，定义见[学习笔记](video-monitor.md#42-16-路一起画为什么不能只看最慢一批)。

## 旧版多窗口操作与 React 调试台

2026-12-20，基于 `c44d7c6`，抓取 `origin/main` 无新增。参考 `eSDK_JS/JS_DEV/Multi-Window/html` 的默认鉴权、菜单顺序、中文名称、输入、输出和日志。只改 React 调试页、页面会话及其测试。旧工程只读，SDK、Worker、WASM 和 mock 文件仍按清单校验。操作见[快速上手](demo-quick-start.md)。

- `npm run verify:upstream` 对照 100 项，保留已登记的 5 项差异。`npm run check` 在工作台批次通过 43 个文件、207 项单测，核对 91 项输入和 3 套组合的 15 份消息表。`npm run build`、`npm run verify:demo` 核对 3 个入口、70 个锁定文件及全站 80 个文件。没有执行旧发布脚本。
- [单测](../ICP-React/tests/unit/workbench.test.ts)检查 10 组 209 条标题、来源域和实际调用域分离、两份同名样例、回执逆序与重复到达、同步拒绝、脱敏日志淘汰以及两种设备查询的结果互斥。
- [工作台回归](../ICP-React/tests/e2e/workbench.spec.ts)覆盖默认登录、失败重试、口令误填拦截、目录搜索、分页查询、跳转与草稿、视频电话和入会的提前结束与重开、主标签移交。320 × 568 和 390 × 844 验证首屏登录按钮完整可见，窄屏从设备选择回到参数不会自行发起呼叫。旧版 SDK 与 UMP 在本机端口替身上核对参数、先释放后拿通话号的顺序与单路停止。原 UMP 没有独立回执的监控只标示请求已记录。

最终执行 `npm run test:dev`、`npm run test:e2e` 和 `npm run test:firefox` 各通过 35 项，无跳过。开发版首次回归中「登出」曾同时命中页头与「统一登出」菜单。已改成完整按钮名匹配，增加从菜单进入后明确确认登出的断言。

### 16 路离线校准图

Windows x64、i7-7700K、可见内存 16347 MiB，Playwright 无头浏览器，硬件加速状态未知。打包站点从默认四画面直接补满 16 路。1 个本地 H.264 编码器供 16 个独立解码器，源 640 × 360，目标 15 fps。模拟隐藏时计数均归零，恢复后等 16 格有实际帧率再放大。设置 `ICP_PREVIEW_SECONDS=45`，在实际 `drawImage` 返回时采样，含窗口首尾间隔。

| 浏览器 | 采样时长 | 各路绘制 fps | 最长间隔 | ≥500 ms 间隔 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 159.0.8154.108 | 45.000 s | 15.13～15.16 | 213.1 ms | 0 |
| Firefox 162.0 | 45.001 s | 14.96 | 423 ms | 0 |

横竖屏切换、单路放大、分组恢复、单路补位和早停共用同一批宿主。秒级计数受系统调度和首尾取样影响，单次结果不作提速比较。该测量不含 16 路独立网络、RTP、真实设备或物理显示延迟。真实环境、32 GB 设备、完整 16 路及八小时组继续暂存。

## 页端解码器释放与长周期语音

2026-12-20，基于 `66167c1`，抓取 `origin/main` 无新增。Windows 10.0.26200 x64，i7-7700K，16347 MiB，Node.js 26.8.1，Chromium 159.0.8154.108 和 Firefox 162.0 无头，硬件加速状态未知。仅本地合成流和包内数据，未连接真实环境或使用 32 GB 测机。没有降低完整 16 路及八小时测试的启动保护。

`npm run check` 通过 42 个文件、203 项单测、91 项原始输入及 3 套组合的 15 份消息表。`build` 和 `verify:demo` 核对 3 个页面、70 个锁定文件，整站 80 个文件。独立原件 `original-74efaea7f66027507dd8`、候选 `candidate-57fe3027fd07a3f0f3e2`、逐路画布 `candidate-4cb4d67d84ca1c951b9e` 各 37 项，候选保持六个改件，静态比对 314 项签名。对应工作台组合 `media-1fa1480d0e8330577bf4` 和 `media-d45207390a79651e8066`。完整候选的播放器、页端脚本 SHA-256 前 12 位为 `36d65d2bb20d`、`08b47c6ad55f`。均为隔离构建，未发布。

完整工作台组合两浏览器各通过 `test:bridge` 23 项、`test:bridge-ui` 30 项，覆盖本地合成媒体、会议与视频电话、组呼、旧插件模式、双标签、UMP、窄屏与 16 格校准图。`verify:upstream` 核对 100 个登记路径，其中 5 项为已审核上游变化。`verify:original` 因缺 `restore-eSDK_JS.txt` 未完成，详见[上游记录](upstream-sync.md#2026-12-20-页端回收批次)。`verify:wasm -- --rtp` 验证通过，Worker 初始线性内存 64 MiB。

### 纯语音点呼与同号交替

[复现脚本](../ICP-React/tests/e2e/sdk-decoder.spec.ts)在同页使用实际内联 WASM 解 G.711 A 律，按每包 20 ms、8 kHz 单声道送入，Web Audio 静音。每轮先后开两路、停当前路恢复上一路，再开一路并停非当前路。32 轮后单独测试透传内同步挂断、同号再开和预热前取消，共 99 个播放器。原件与候选均要求每个 320 字节 PCM 回调的所有采样及代次正确。最后一次在加载前挂断，保留原错误返回，不新增成功回调。

| 两浏览器共同指标 | 锁定 .090 | 本轮候选 |
| --- | ---: | ---: |
| 创建并关闭的音频上下文 | 99 | 99 |
| `_InitDecoder` / PCM 透传 | 130 / 130 | 130 / 130 |
| `onPlay` / `onStop` | 129 / 98 | 129 / 98 |
| 共享页端 WASM 登记的不同回调编号 | 294 | 3 |
| 加载中挂断后仍保留的 RTP 包 | 200 | 0 |
| 透传中同步挂断后访问已销毁对象 | `TypeError` | 未抛错 |

最初 8 轮在锁定版及上轮候选 `93640b67d2b753585a9b` 均复现 78 个编号和早停 200 包残留。扩至 32 轮后，Chromium 清除控制台记录并强制 GC，旧件可从弱引用取回 98 个播放器，候选为 0。Firefox 不填此数。两组页端 WASM 线性内存长度起止均为 512 MiB，不能由此判断原生分配器内部占用或断言消除了现场崩溃。单线程 RTP 解码 Worker 的 64 MiB 初始设置与它分开。

### 关闭时的能力查询、视图与重入

[同屏重开](../ICP-React/tests/e2e/sdk-reopen.spec.ts)先预热页端模块。用解码器替身延迟能力查询，在 `onStop` 同步重用旧容器，再连续提前停止 16 次。原件 18 次构造和配置，只有 1 次关闭，18 个提示任务未撤销，新画布和操作栏都被旧清理删掉。两浏览器候选均只构造、配置和关闭各 1 次，保留新画布与两个按钮，最终没有子节点或提示任务。提示时间在测试中设为 60001 ms，用来识别尚未到期的任务。

另以原生 `VideoDecoder` 非 Worker 路径复测。第一次同步提前停止后构造数为 0，第二次实际配置成功，递归停止仅通知一次，保留上级主动抛出的原错误，句柄最终为 `closed`。人工送给已关闭实例的迟到 2 × 2 I420 帧也已关闭。原件组跳过递归停止，不将它计为通过。单测另覆盖 `flush` 拒绝、浏览器自行关闭、初始化失败和多模块隔离。

### 16 路显示与页端解码器

SDK 改动 `d3a695f`，回归脚本 `f7d4bd7`。独立 SDK 两浏览器原件各通过 10 项、跳过 1 项候选专用递归停止，完整候选各通过 14 项。逐路画布各通过 4 项定向回归，含纯语音重开、同屏重开、原生页端解码器和 16 路显示。样本从空白文档加载，无 React、账号或远端连接。

锁定 .090 在 `audioDecodedInWorker` 为真时不加载页端解析模块，仍为每路配置一个闲置的原生 `VideoDecoder`。候选保留 `useWebcodecs` 和 `decodeMode`，省去此处分配。[计数探针](../ICP-React/tests/e2e/page-decoder-probe.ts)只统计主线程，不接触 Worker。两浏览器的双路 1080p H.264 合成链中，原版页端各构造、配置、关闭 2 个，`decode` 调用数为 0。候选四项均为 0，专用线程持续出图，停后线程归零。单路 WebCodecs 和 WASM 的候选也没有额外页端解码器。

下表为单独的 16 路显示测试，16 份不同亮度的 1080p I420 输入，各缩至 320 × 180。每 40 ms 请求一批，忙时不补发，各约 10 秒。原件每组 16 个页端解码器，两个候选均为 0。每格绘制数都等于批次数，16 个亮度可区分。表中 P95 为剔除首批后相邻批次启动间隔的第 95 百分位，最长间隔含首批。末列为中间画布数和停止时明确撤掉像素的份数。

| 浏览器与组别 | 每路 fps | P95 ms | 最长 ms | 关闭帧数 | 画布 / 显式释放 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 旧件 | 20.44 | 62.7 | 624.4 | 3280 | 16 / 0 |
| Chromium 候选 | 22.43 | 55.1 | 445.0 | 3600 | 1 / 1 |
| Chromium 逐路 | 21.36 | 60.0 | 479.3 | 3424 | 16 / 16 |
| Firefox 旧件 | 23.61 | 51 | 140 | 3792 | 16 / 0 |
| Firefox 候选 | 23.42 | 55 | 146 | 3760 | 1 / 1 |
| Firefox 逐路 | 24.06 | 46 | 168 | 3856 | 16 / 16 |

两浏览器候选与旧件同帧各 36 组 RGBA 逐像素对照通过。原件的显式释放为 0 表示停止当下没有把中间画布宽度置零，不能据此判断最终 GC 时机。独立显示短测受图形后端、系统调度和浏览器缓存影响，Firefox 共享画布组与旧件接近，未证实稳定提速或显存节省字节数。

另用 `test:bridge-ladder` 计划从 1、2 路逐级到 4 路，1080p，末档两轮、每轮 30 秒并停后观察 30 秒。浏览器启动后 Chromium 和 Firefox 可提交余量分别为 3708、3466 MiB，低于该套件首档 4480 MiB。两份 `run41` 报告均为 `blocked`，Playwright 各跳过 1 项。未执行分档播放，不与上面的双路功能测试合并。完整 16 路与八小时组继续排除。

### 会议、电话与反复播放

两浏览器分别以 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30` 运行完整组合。每款 24 次交替监控、视频电话与会议，含 12 次建链中挂断。计入预热的 50 个 Worker 全部退出，已启动的 38 个确认停止，12 个未初始化的按原路径终止。25 个音频上下文、16 个采集器、25 个模拟器 URL 全部归还。30 秒后工作线程与轮询为零。Chromium 到页 / 关闭 / 实绘为 392 / 392 / 366，Firefox 为 438 / 438 / 394。Chromium 浏览器进程合计的预热与静置工作集约 827 / 853 MiB，私有提交约 1406 / 1099 MiB。该组部分时段另有轻量测试和静态检查在运行，不用于比较吞吐。

同页单路 1920 × 1080 合成 H.264、25 fps 目标、4 Mbps、无音频，WebCodecs 开停 20 轮。两浏览器各 40 个线程确认并退出、20 个音频上下文关闭、20 个 URL 撤销，轮询归零。Chromium 到页 / 关闭 / 实绘 709 / 709 / 684，Firefox 786 / 786 / 757。Chromium 强制回收后 JS 堆首末约 4.40 / 4.82 MiB，文档与可见画布各一个，事件监听数 38。

复查上轮非日志节点增量。第 1 至 20 轮 Chromium 的 `Memory.getDOMCounters` 从 635 到 977，`TreeWalker` 数出的日志子节点从 20 到 248。原 `nonLogNodes` 没扣日志属性，增量 114 恰好对应多出的 114 行。新增[同页校准](../ICP-React/tests/e2e/log-nodes.ts)只在末轮原始采样后执行，每次强制回收，结果如下。

| 同页状态 | 浏览器节点 | TreeWalker 全文档 | 事件监听 |
| --- | ---: | ---: | ---: |
| 原 124 行日志 | 977 | 556 | 38 |
| 清空日志 | 605 | 308 | 38 |
| 124 行 div 加文本 | 853 | 556 | 38 |
| 给每行加 class | 977 | 556 | 38 |
| 再次清空 | 605 | 308 | 38 |

本机每行实测占三个节点，20 轮按此扣除后每轮均为 605。最后脱离文档的根节点摘要为 `BASE` 一个。这组数据解释了 DOM 计数变化，不能推导 JS 堆、浏览器缓存、显存或原生分配无泄漏。Firefox 不提供同口径 CDP 数据。

单路自然回落另用相同输入。WebCodecs 播放 30 秒、WASM 播放 15 秒，均停后观察 10 秒，无强制 GC。每组两个退出确认，静置无新增帧。Chromium 的 WebCodecs 到页 / 关闭 / 实绘 677 / 677 / 675，Firefox 747 / 747 / 745。WASM 的 I420 到页与 130 确认逐组相等，分别为 334、397。Chromium 合计内存如下，取播放前、最后一次播放采样、刚停和静置四个时点，单位 MiB。

| 路径 | 工作集 | 私有提交 |
| --- | --- | --- |
| WebCodecs | 445 → 753 → 695 → 655 | 223 → 1650 → 1518 → 1000 |
| WASM | 463 → 790 → 733 → 672 | 222 → 1073 → 983 → 914 |

停后仍高于冷启动，不能把页面对象释放等同于整个进程归还全部缓存。Firefox 没有同口径进程采样。该实验按 SDK 本身停止，移除模拟器额外的强制终止，仍由测试页撤销模拟壳线程临时 URL。

### 长周期追赶的独立诊断

在 `test:audio -- --grep '排程分项'` 中使用仅供测试的播放器 `99109ff6081d`，按设备时钟从第 1 秒起暂停交付 1.2 秒再补发。两浏览器中文各 515 包，英文各 261 包，均完整透传，末尾 160 点弱音完整入排程，剩余、超限丢弃、排程失败均为 0。排程提前量不超过约 130 ms。下列单位是采样点和毫秒，长周期已包含在全部周期内。

| 浏览器与提示音 | 数字静音省略点数 | 周期缩短总点数 | 其中长周期点数 | 尾包排程延迟 ms |
| --- | ---: | ---: | ---: | ---: |
| Chromium 中文 | 7040 | 1970 | 105 | 148 |
| Firefox 中文 | 6880 | 1936 | 105 | 156 |
| Chromium 英文 | 3840 | 1904 | 818 | 556 |
| Firefox 英文 | 3840 | 1731 | 715 | 562 |

对照上轮英文约 671～689 ms，中文约 142～146 ms。增加长周期匹配也改变后续额度与静音命中，不能把差值全部归给单项。中文没有稳定改善。尾包时差不含真实收发网络、声卡和人耳结果。仍需经过授权的通话录音与听测核对可懂度。算法、暂停和回退见[学习笔记](video-monitor.md#41-为什么长周期只向前看-3-毫秒)和[独立构建说明](build-contract.md#独立-sdk-与工作台组合)。

另用不带诊断的独立候选 `36d65d2bb20d` 复测，Chromium / Firefox 英文断档尾包 556 / 562 ms，中文 156 / 148 ms。连续交付时四组未缩短任何样本，尾标排程延迟为 82～98 ms。均只用 `486.wav`，每包按 8 kHz 单声道 160 点喂给 `handleAudioData`，中英文依次含 515、261 包，每次透传字节均相同。

## 待绘撤销与断档恢复

2026-12-19 至 20 日，基于 `f85a698`，SDK 改动 `0383326`，回归入口 `98c3b9b`。Windows 10.0.26200 x64，i7-7700K，16347 MiB，Node.js 26.8.1，无头 Chromium 159.0.8154.108 和 Firefox 162.0，硬件加速状态未知。只用本机合成数据和锁定版自带提示音，未进入真实环境或 32 GB 测机，未启动完整 16 路或八小时测试。下文保留早期基线与失败样本。

### 版本、兼容和业务

- `npm run check` 通过类型、ESLint、格式、39 个文件 192 项单测、91 个运行输入及三套组合共 15 份消息表。`npm run build` 和 `npm run verify:demo` 通过，3 个页面、70 个锁定文件、全站 80 份文件。`verify:wasm -- --rtp` 通过，单线程初始 64 MiB。
- `verify:sdk` 核对 314 项静态签名。原件 `original-74efaea7f66027507dd8`、完整候选 `candidate-93640b67d2b753585a9b`、逐路画布 `candidate-63ede9f04a10cdcf47cf` 各 37 份文件。六文件组合 `media-9c3d8a356dc9114f2c2c`，去掉 `--surface` 后 `media-10aa87f3b9b3f5b39f5e`。完整候选播放器和页端摘要前 12 位分别为 `86669d35979d`、`08b47c6ad55f`。旧加载路径、插件和原站点仍用锁定文件。
- 两浏览器 `test:sdk` 原件各 8 项、候选各 11 项通过。旧宿主 12 项业务追加同目标第二次 `dialVideo`，13 个独立 `funcId`。模拟端口倒序返回，首次视频请求成功，第二次失败，失败响应重复发送。同步回调数为零，全部单次回执各路由一次。失败码仅用于验证分发，不代表后端拒绝条件。完整组合 `test:bridge` 各 23 项、`test:bridge-ui` 各 30 项通过，含合成上下行、语音组呼、会议、点呼、UMP、跨标签、插件模式和调试台 16 格回放。

### 停止确认与内存

1. 早期四文件实验只看到两个线程退出，实际只收到一个 101 确认。原模拟器会在 SDK 之后再调用 `terminate`，可能截断回执。新增[候选开停与稳态入口](build-contract.md#候选的重复开停与稳态测试)只在模拟器取消二次终止，逐轮要求私有端口、实际确认、退出数相符。实验初版曾写到默认报告，已用原件重跑覆盖 `cycles.json` 和 `stability-webcodecs-1-30.json`。候选报告单独命名，以下数据来自最终六文件组合。
2. 单路 1920 × 1080 H.264、25 fps 目标、4 Mbps、无音频，同页 WebCodecs 开停 20 轮。两浏览器各 40 个专用线程全部确认并退出，20 个音频上下文关闭，20 个模拟器 URL 撤销，轮询计时器归零。Chromium 到页、关闭、实绘分别为 710、710、686，Firefox 为 775、775、748。Chromium 强制回收后的 JS 堆首末约 4.40 和 4.82 MiB，原件为 19.74 和 20.10 MiB。两组文档和画布各维持一个，节点 635 增至 977，扣除日志节点后 615 增至 729。剔除模拟器二次停止、额外资源观测与内联 WASM 加载差异会影响比较，不能把堆差当成每路内存收益或据此排除泄漏。
3. 同规格单路自然回落。WebCodecs 连播 30 秒、停后 10 秒，Chromium 到页 707、关闭 707、实绘 706，Firefox 752、752、749。WASM 连播 15 秒、停后 10 秒，Chromium 收到 335 份 I420，Firefox 401 份，两组 130 数均等于收到数。每次均两个停止确认、静置无新增帧。Chromium 工作集按播放前、末次播放、停流、静置顺序，WebCodecs 约 443、768、706、651 MiB，WASM 约 446、780、735、677 MiB。同期 WebCodecs 私有提交从 222 到静置 1023 MiB，WASM 从 223 到 917 MiB，仍明显高于冷启动。原件 WebCodecs 30 秒、停后 10 秒约 430、738、691、650 MiB。进程工作集包含浏览器和 GPU 等进程，Firefox 无同口径采样。
4. `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`，每款浏览器 24 次监控、视频电话、会议交替，12 次建链中挂断。含预热 50 个专用线程退出，其中已启动的 38 个收到确认，12 个未初始化的解码线程直接终止。25 个音频上下文、16 个采集器、25 个模拟 URL 全部回收。30 秒后无线程或轮询，Chromium 到页、关闭、实绘 404、404、366，Firefox 472、472、445。Chromium 预热及停后 30 秒的私有提交约 1555、1051 MiB，工作集 836、843 MiB。部分业务回归与其它测试并行，数字只用于检查清理与回落。

另以 Chromium 单路 WebCodecs 同页连续两轮，每轮播放 15 秒、停后观察 10 秒。两次静置时累计关闭 381 和 807 张帧，对应累计接收数完全相等。共 4 次停止确认，轮询均归零，工作集约 647 和 654 MiB，冷启动为 443 MiB。此时主机启动前提交余量 4522 MiB，未提升测试路数。

### 16 路待绘和显示

两浏览器均用原页端处理器和模拟媒体线程交付 16 路真实 `VideoFrame`，每路两张 2 × 2 I420 句柄。旧帧替换后即时关闭，逆序挂断时 16 个任务和句柄全部归还。同号新连接两个同步消费者各读到对应的新标记，首位关闭克隆并触发挂断，第二位仍能读取，全部克隆和原帧最终关闭。两代 64 个模拟线程均收到终止调用，旧消费者没有读到迟到帧，未给 115 补发 131。原 112 的 16 路 1080p 待绘测试仍通过。原理见[学习笔记第 37 节](video-monitor.md#37-关掉-videoframe-后为什么还要撤销绘制任务)。

显示另用 `npm run test:sdk -- --grep '16 个播放器'`，依次测候选、原件、逐路画布。每组约 10 秒，每 40 ms 请求一批 16 张已解码的 1080p I420，缩放至各 320 × 180。第一次与其它负载重叠时候选 Chromium 13.37、Firefox 14.12 fps，以下是单独串行复测。P95 指从第二批开始的相邻批次启动间隔的第 95 百分位。最长间隔保留首批，按前一批同步工作和返回后等待分解。

| 浏览器与版本组 | 每路 fps | 间隔 P95 毫秒 | 最长间隔毫秒 | 同步工作 + 等待毫秒 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 候选 | 20.08 | 67.0 | 479.8 | 45.2 + 434.6 |
| Chromium 原件 | 21.07 | 58.0 | 585.2 | 30.8 + 554.4 |
| Chromium 逐路画布 | 20.74 | 64.6 | 425.5 | 30.9 + 394.6 |
| Firefox 候选 | 22.44 | 58 | 295 | 71 + 224 |
| Firefox 原件 | 22.47 | 58 | 257 | 234 + 23 |
| Firefox 逐路画布 | 21.84 | 66 | 293 | 243 + 50 |

每组 16 个亮度标记均可区分，所有输入句柄已归还。共享中间画布由 16 张降为 1 张，持有的中间画布像素由 33,177,600 降到 2,073,600，停止后显式归零。该计数不等于显存或进程实际释放字节。Chromium 最长间隔多在等待阶段，仍无法区分合成、系统调度与浏览器内部开销。单轮吞吐没有稳定提升，不改变画质或原件默认绘制方式。

### 语音排程与补包

两浏览器用中英文 `486.wav` 经离线混音后按 8 kHz 单声道、每 20 ms 一包输入原播放器入口，末尾附加 160 点弱信号。中文 515 包、英文 261 包，全部透传回调逐字节一致。连续交付时独立候选排入全部采样，尾包延迟约 98 ms。原件仍少 20 ms，未识别完整尾标，延迟留空。暂停交付 1.2 秒后，英文样本上轮候选 Chromium 801 ms、Firefox 783 ms，本轮复测分别约 673～689 ms 和 671 ms。中文样本本轮约 142～146 ms。尾包延迟取名义结束到设备时间轴上最后一块结束的差值，不含声卡和网络。

单独运行 `npm run test:audio -- --grep '排程分项'`，两浏览器各 2 项通过。仅临时响应装配诊断版播放器 `993da6cd3738`，统计不进入独立产物。英文数字静音各省 3840 点，其中断档抵扣 960 点，另有周期重叠分别缩短 840、854 点。中文省去静音 7200、7040 点，其中断档抵扣各 960 点，周期重叠各缩短 1853 点。四组硬上限丢弃、失败和未排程余量均为零。相邻两次测量受音频时钟粒度和页面负载影响，不能据此承诺实机可懂度或现场通话延迟。

作为早期对照，Chromium 的三轮 1080p WASM 独占传输实验中，每帧 `postMessage` 同步调用均值约从 0.82～0.84 ms 降至 0.04～0.05 ms，接收仍约 21.7 fps。这是发送调用耗时，不含接收、绘制或 130 确认。

## 软件帧挂断与语音尾包

2026-12-19，基于 `e601ceb`。Windows 10.0.26200 x64，i7-7700K，16347 MiB，Node.js 26.8.1，Chromium 159.0.8154.108 和 Firefox 162.0，无头，硬件加速状态未知。仅本机回环和合成数据，提示音来自锁定运行树。没有实机账号、远端日志、MSP、真实声卡听测或生产操作。下节保留上轮同日记录。

### 产物与兼容边界

- `npm run check` 通过类型、ESLint、格式、38 个文件 185 项单测、91 个运行输入和三套组合 15 份消息表。`npm run build` 和 `npm run verify:demo` 通过，常规站点 3 个页面、70 份锁定资源、总计 80 个文件。`npm run verify:wasm -- --rtp` 通过，单线程初始 64 MiB。
- `verify:sdk` 核验原件 `original-74efaea7f66027507dd8`、完整候选 `candidate-d8e8ed14820b23bc70f7`、逐路画布 `candidate-774c006c608a74773447`，每套 37 个运行文件。六个改件来自[同一构建入口](build-contract.md#独立-sdk-与工作台组合)。完整组合 `media-348fc0239982978bc206`，去掉 `--surface` 后为 `media-cde2d7395a7250cd30a9`。未启用三个新选项的 RTP 组仍为 `media-e9d1f907bebbd333594f`。
- `npm run report:api` 的 sdk、ump、nested 三组各有 262 个常规方法，207 个方法有样例，55 个未匹配样例，含内部工具。`video.videoPoll` 是 Demo 轮巡。仅独立多窗口构建额外解析 52 个 `ICPSDK_Dispatch_NoPlugin` 内部方法，共核对 314 项。比较域、方法名、声明次数、参数文本与函数类型。单测在内存中改名、加参数、重复登记 `conf.joinConf`，或改变免插件异步返回、默认值、建链参数顺序，均被拒绝。还原树部分播放器源码、打包工具映射和单窗口配套文件仍不完整。
- 两浏览器原件与候选均在无 React 页用 `explore_more` 握手，验证 201/204 语音、302/305 视频、413/417 组呼、502/508 会议、601 短信、701/702 GIS、902 音量。保留前导零、数字字符串、前后空格、嵌套与重复元素，检查操作号、标签、各自独立的 `funcId`、同步返回 `undefined` 与异步回调顺序。只用 MessageChannel 回送成功响应，没有发 101 登录。此处的 101 为业务命令，和下文发往媒体线程的停止命令分属两套协议。

完整组合的工作台 `test:bridge-ui` 在两浏览器各通过 30 项，包括 `window`、`wssflow` 模式通知、UMP、共享标签、16 格校准、电话和会议重开。首次定向测试发现 Playwright 重复 `--grep` 会覆盖入口标签，误将原件的 WASM 转移探针用于候选，导致发送计数为零。已将标题匹配与套件标签取交集，工作台仍排除媒体测试。原件专用 `test:compare -- --grep 'WASM 独占'` 两浏览器各单独复测通过。测试文件添加过程中还出现过模块未就绪的用例收集失败，补齐后从头重跑了两浏览器的独立与工作台套件。

### 挂断、迟到帧与同号复用

1. 用原页端处理器及真实 WASM 路径，单路合成 1080p25 H.264、4 Mbps。在首张 112 返回后同一任务调用本地 `closeMspPlayerAndDom`，先读结果再让模拟器清理。旧候选 `media-08ad21abbb5360c9d601` 在 Chromium 返回时一张 3,110,400 字节 I420 的 `yuvAtStop.acknowledged` 为 0，稍后定时器补回确认。该现象是延后归还，不能推断永久泄漏。新组合两浏览器均即时为 1、实绘 0。随后原位再开能出图，停后总确认等于总接收。
2. [独立宿主的 16 路断链](../ICP-React/tests/e2e/sdk-pending.ts)使用真实页端和模拟线程，跳过媒体建表、解码与实际绘制。每条连接放入一张合成 1080p 软件帧，共 49,766,400 字节。逆序断链，16 个待绘位置和忙标志全部清空，每路按原序号先回 130 再发 101。立即同号重建，再给旧连接各送一个迟到包。确认只回原线程，旧帧未交给播放器，16 个新标记各被新消费者读取一次。两代共 64 个模拟线程对象收到了终止调用。该字节数只表示待绘数据大小。
3. 完整 `test:bridge` 两款浏览器各 23 项通过。`ICP_CALL_ROUNDS=20`、`ICP_CALL_COOL_SECONDS=60`、`ICP_LOOP_PULSES=8`，每款浏览器 1080p25 H.264 模拟下行，监控、视频点呼、会议各 20 次，含 30 次提前关闭，不申请真实摄像头。含预热共计 122 个媒体 Worker，92 次私有端口确认与 30 次未初始化直停。61 个音频上下文、40 个采集器、61 个对象 URL 均已回收。60 秒后专用线程和观察到的轮询定时器都为零。Chromium 到页 / 关闭 / 实绘为 954 / 954 / 883，Firefox 为 1086 / 1086 / 1012。

Chromium 进程合计预热后私有提交 / 工作集约 1527 / 769 MiB，停后 60 秒约 1088 / 968 MiB。工作集仍高于预热值，Firefox 缺同口径的进程采样。部分开停测试与其他离线回放同跑，只用来检查回收与观察回落，不能证明长期无泄漏或现场崩溃已经解决。

### 连续交付与暂停后的语音排程

双浏览器独立 `test:sdk` 首轮各通过原件 5 项、候选 7 项。随后增加连续对照并按 `--grep '语音提示'` 串行重跑，分别有原件与候选、中文与英文、连续与暂停，每浏览器 8 组均通过。报告为 `dist/reports/sdk-speech-{steady,stall}-浏览器-语种-播放器摘要.json`。测试只记数值与文件摘要。

[回放入口](../ICP-React/tests/e2e/sdk-speech.spec.ts)离线解码原包 `assets/audio/{cn,en}/486.wav`，浏览器下混重采样为 8 kHz 单声道 Int16。每 20 ms 交付 160 点，最后追加 160 点 ±128 弱信号。中文 515 包共 10.30 秒，英文 261 包共 5.22 秒。按设备时钟从 `MspPlayer.handleAudioData` 送入，静音输出。暂停组在第 1 秒停止交付 1200 ms，再按顺序补发，余下约 8.10 / 3.02 秒供恢复。不是网络丢包，未走 RTP 或编解码器。首块延迟为起始时刻到首个播放节点预定开始的差，尾包延迟为末包名义结束到对应节点预定结束的差。

| 浏览器与语言 | 连续首块原件 / 候选 ms | 连续尾包候选 ms | 暂停后排程峰值原件 / 候选 ms | 暂停后尾包候选 ms | 暂停后候选排程少于输入 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 中文 | 50 / 82 | 82 | 1274 / 130 | 142 | 1131.625 |
| Chromium 英文 | 114 / 82 | 82 | 1290 / 130 | 801 | 473.25 |
| Firefox 中文 | 98 / 98 | 98 | 1274 / 130 | 146 | 1111.625 |
| Firefox 英文 | 98 / 98 | 98 | 1274 / 130 | 783 | 475 |

原件和候选的上级 PCM 回调次数均与包数一致，逐字节差异为 0。原件各组都有 20 ms 未排入，尾标识别 0 点，延迟记为 `null`。候选各组均排入完整 160 点尾标，连续交付时总排程长度与输入相等。候选停顿后排程缩短包含本地追赶，表中只比较总点数，不据此判断每段语音是否可懂。设备时间量化、浏览器重采样和页面调度会影响结果，每格一次测量。

候选的 130 ms 是排入 Web Audio 的最大提前量，环形队列仍可能有未排入的声音。英文测试中最后一包仍延后近 0.8 秒。不能用单个已排节点、合成音调或静音回放证明现场点呼的 1～2 秒延迟已消除。后续应以同一源时标对照采集、RTP 收发、解码、排程与真实输出，并核对辅音、弱音和设备切换后的首句。

### 16 个播放器与完整链

独立 `sdk-wall.spec.ts` 使用各自亮度的 16 张 1920 × 1080 I420，以每路 25 fps 为目标，持续约 10 秒，将新克隆的帧交给 16 个真实播放器缩至 320 × 180。原件与候选依次运行，各一轮。下表为每路实绘、每批 16 格绘制耗时的第 95 百分位、最长批次间隔和已关闭帧数。

| 浏览器 | 组合 | fps | P95 毫秒 | 最长间隔毫秒 | 关闭帧数 |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium | 原件 | 17.20 | 79.0 | 649.5 | 2768 |
| Chromium | 候选 | 17.03 | 72.4 | 707.7 | 2736 |
| Firefox | 原件 | 21.84 | 63 | 154 | 3504 |
| Firefox | 候选 | 21.45 | 61 | 139 | 3440 |

16 个窗口均有独立亮度、每批都收到帧，候选中间画布 16 → 1，最后释放归零。两款候选平均实绘均略低于原件。Chromium 最长间隔超过 500 ms。系统负载、画布初次分配、页面定时器和合成路径会引入偏差。本轮不能宣称流畅度提升，保留逐路画布回退。

独立候选与完整组合的六文件比对通过。`npm run test:wall16 -- --sdk` 的 `wall16-WOgwHK` 可用物理内存 / 系统可提交余量 7733 / 6044 MiB。加 `--soak=chromium-1080` 的 `wall16-FIx7hp` 为 7744 / 6050 MiB。两者均低于提交余量门槛 10240 MiB，报告为启动前余量不足。现场标称 32 GB，仍需保留保护，在有足够余量的设备上按[组合分档](build-contract.md#十六路组合压测)完成双浏览器 720p、1080p 和单组八小时验证。

另在同一组合执行 `npm run test:bridge-ladder -- @options --grep '分档播放与安全停止 1080'`，`@options` 见[构建规范](build-contract.md#独立-sdk-与工作台组合)。H.264 1080p25、4 Mbps、无音频，`ICP_LADDER_RUN=64`，目标上限 4 路，前档各 8 秒，末档 20 秒，末档停后观察 30 秒。首次误填 10 秒观察时间，被脚本拒绝，使用支持的 30 秒重跑。两款都未到达 4 路。

- Chromium 单路开始时系统提交余量 4797 MiB，采样中降至 3070 MiB，低于运行底线 3072 MiB。保护中止并关闭隔离页，测试失败，没有完整帧率或停流结论。此处未见浏览器崩溃证据。
- Firefox 单路采样 8136 ms，输入 24.95 fps，实绘 25.20 fps，最长间隔 73 ms。短窗首尾可能包含已在途的帧。未关闭帧 0、停止确认 2、剩余线程 0。双路启动前提交余量 3860 MiB，低于 4864 MiB，分档套件记为跳过。

## 独立 SDK 与免插件媒体回归

2026-12-19，Windows 10.0.26200 x64、i7-7700K、系统可见 16347 MiB、Node.js 26.8.1。Chromium 159.0.8154.108 与 Firefox 162.0，无头，硬解状态未知。全部使用本机回环、合成媒体、离线样例和隔离宿主。测试按[独立构建与组合命令](build-contract.md#独立-sdk-与工作台组合)执行，原始报告在本机 `ICP-React/dist/reports/`，同名复测会覆盖前一次的 JSON。

### 执行入口与对照版本

`npm run check` 通过类型、ESLint、格式、35 个文件共 177 项单测，以及 91 个锁定输入、3 套组合的 15 份消息表和关键收发分支检查。`verify:wasm -- --rtp` 通过。独立 `test:sdk` 每款浏览器原件 3 项、完整候选 4 项、逐路画布候选 4 项均通过。

- 独立 .090 多窗口 `original-74efaea7f66027507dd8` 和 `candidate-21fa3139e07cf8f83192` 各 37 个运行文件，原件改动 0，候选改动 6。逐个 GET 比较摘要、脚本与 WASM 类型，Demo 及跨组合资源返回 404。空白上级页面沿用旧脚本顺序、全局对象和原相对引用。共享端口由本机 MessageChannel 模拟，收到 1、2 握手，未发 101 登录，ES 模块及 WASM 可用。
- 常规 `npm run build` / `verify:demo` 仍为 3 个页面、70 个锁定文件、整站 80 个文件。原 RTP 组合 `media-e9d1f907bebbd333594f` 摘要未变。`--capture --transfer --wasm=rtp --surface --speech --flow` 对应 `media-08ad21abbb5360c9d601`。移除 `--flow` 后为 `media-32d6cabd752dcd49e92b`。
- 首轮完整媒体、开停和分档使用 `media-e1a3004c0051ca8dcdcc`，独立版 `candidate-4676ec78470c58b3b15e`，带底噪音频使用不含 `--flow` 的 `media-847343f9db6245dbabf3`。之后修订静音调度器说明，旧目录不再通过新源码的内容寻址核验。重建后核对独立版差异，仅 `msp-plugin.js` 中两处注释变化。旧报告按当时版本保留。

### 音频延迟与播放完整度

`ICP_LOOP_SIGNAL=noisy`，PCMA、8 kHz 单声道，固定 200 Hz 音调叠加低电平底噪。第二个音持续 9.75 秒，源时间 1 秒处暂停投包（`delivery`）或阻塞页面（`main`）。第三次起音在 10.8 秒，长暂停结束后有约 8.6 秒供恢复。下表是从合成源到 Web Audio 排程的第三次起音延迟。每格一次测量，毫秒四舍五入。实测没有网络来回、真实麦克风、接收端声卡和扬声器延迟。

| 浏览器与暂停点 | 原件暂停 1200 ms | 候选暂停 1200 ms | 候选有效音窗缩短 | 候选暂停 120 ms |
| --- | ---: | ---: | ---: | ---: |
| Chromium 投包 | 1328 | 243 | 1100 | 229 |
| Chromium 主线程 | 1317 | 241 | 1090 | 229 |
| Firefox 投包 | 1368 | 264 | 1070 | 286 |
| Firefox 主线程 | 1344 | 266 | 1080 | 278 |

最终完整候选再加 `--flow` 分别复测长暂停，两款浏览器各两组均通过，6 次起音齐全。按投包 / 主线程顺序，Chromium 为 241 / 241 ms，Firefox 为 268 / 265 ms，持续有效音窗分别缩短约 1090 和 1100 ms。最终组的双帧争用、停止回调抛错后原位再入会也在两款浏览器复验通过。

两款浏览器共 12 组，均识别 6 次起音。长暂停候选的排程音调约 198.6～198.7 Hz，短暂停有效音窗差值均为 0。有效音按 10 ms 窗计，音调按有效音内过零次数估计。另用 `ICP_LOOP_ADAPTIVE=1` 在 `delivery` 做两组诊断，主动跳过静音与硬上限丢弃均为 0，周期重叠分别缩短 8520、8640 点。音长会变，不能据此声称真人语音无损、声卡时延已解决或恢复后立即达到表中数字。

复测用 `ICP_LOOP_PAUSE=delivery` 或 `main`，`ICP_LOOP_PAUSE_MS=1200` 或 `120`，设置 `ICP_LOOP_SIGNAL=noisy`。原件运行 `npm run test:audio -- audio-loop.spec.ts`，候选运行 `npm run test:bridge -- --capture --transfer --wasm=rtp --surface --speech audio-loop.spec.ts`。诊断开关仅用于原件套件的响应替换。结束后清除上述环境变量。追赶条件与退回策略见[学习笔记](video-monitor.md#34-没有数字静音时怎样追赶)。

### 视频显示与软件档

独立宿主创建 16 个真实播放器，每路使用不同亮度的静态 I420 1920 × 1080 帧，每轮克隆新句柄缩放至 320 × 180。目标每 40 ms 一轮，每组约 10 秒。以下首轮按原件、候选顺序测量，每批为同一主线程同步绘制 16 格，P95 为第 95 百分位。最长间隔取两次批次开始时刻之差，含首次绘制、页面调度和计时器偏差。

| 首轮 | 每路实绘 fps | 每批 P95 ms | 最长间隔 ms | 播放器已关闭句柄 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 原件 | 20.08 | 57.8 | 571 | 3216 |
| Chromium 候选 | 22.68 | 43.5 | 499 | 3632 |
| Firefox 原件 | 24.15 | 41 | 146 | 3872 |
| Firefox 候选 | 21.50 | 50 | 142 | 3440 |

Firefox 追加两轮，候选先跑的原件和候选为 21.37 / 21.34 fps，原件先跑为 22.72 / 22.80 fps。首轮的候选回落和后续波动均保留。各路采样亮度均能区分，同尺寸中间画布由 16 个减至 1 个，逻辑像素 33177600 → 2073600。候选最后一位退出后宽度归零，原件未显式归零。该计数没有涵盖浏览器内部缓存、显存或合成副本，未测压缩流、RTP、解码、物理屏幕扫描输出。无法由此认定两浏览器稳定提速。

最终版本另做一次三组同规格短测。单独关闭画布复用的 `candidate-70cd19eac0239da22f75` 对应 `media-531835b6a0e0918fb864`。对照完整候选的 37 项摘要，只有 `msp-plugin.js` 一项不同。下表每格为每路 fps / 每批 P95 毫秒 / 最长间隔毫秒。

| 浏览器 | 原件 | 完整候选 | 候选加 `--no-surface` |
| --- | --- | --- | --- |
| Chromium | 20.88 / 56.8 / 592 | 22.80 / 42.2 / 491 | 20.33 / 58.7 / 479 |
| Firefox | 23.99 / 42 / 143 | 21.95 / 57 / 155 | 23.92 / 41 / 194 |

Firefox 本轮逐路画布的吞吐更接近原件，最长间隔也更大。建议在该浏览器优先交错测两种候选，比较逐路停顿和内存。没有运行时按浏览器名切换。另在 `video-surface.spec.ts` 中用相同绘制历史的原件逐路做 RGBA 全图对照，含透明首帧、90 度旋转、输入宽度 640 → 1280、切直绘和停止。每款共 36 次比较，差异分量 0，36 对句柄均关闭，停后中间画布宽度全部归零。同步重入、绘制异常和上下文丢失使用单测替身验证。

双帧争用时旧、新句柄宽度分别为 0、1920，停后接收和关闭一致。独立软件档另在核对摘要后的解码 Worker 测试响应末尾加探针。两轮各同步发起 16 次复制，每轮只提交一份 3110400 字节的紧凑 I420，输入标记、时间戳与序号对应。两份独占缓冲均在转移后分离，跳过 30 次重复复制，原 130 解除在途限制，Worker 最终退出。该用例没有测 16 个解码器。

### 反复通话、提前释放和业务入口

完整 `test:bridge` 两款浏览器各 22 项通过。`ICP_CALL_ROUNDS=20`、`ICP_CALL_COOL_SECONDS=60`、`ICP_LOOP_PULSES=8`。监控、视频电话和会议各 20 次，每款共 60 次，其中 30 次在出图前挂断。以下含预热，停流后 60 秒复核，无新增画面或线程。另测第三方 `onStop` 同步抛错，错误保留，模拟器额外清理前音频、采集和线程已收回，可原位再入会。

| 浏览器 | 归还 / 到页帧 | 实绘 | 线程结束 / 创建 | 私有端口确认 + 未初始化直接停止 | 音频上下文 / 采集器 / 对象 URL 归还 | 残留线程 / 定时器 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium | 912 / 912 | 859 | 122 / 122 | 92 + 30 | 61 / 40 / 61 | 0 / 0 |
| Firefox | 1069 / 1069 | 988 | 122 / 122 | 92 + 30 | 61 / 40 / 61 | 0 / 0 |

Chromium 实测浏览器进程合计，预热后私有提交 / 工作集约 1543 / 828 MiB，停后 60 秒约 1090 / 979 MiB。工作集未回到预热值。Firefox 缺相同进程计数，历史偶发残留记录仍保留。短期资源归还不足以排除长期泄漏或认定现场崩溃根因。

工作台 `test:bridge-ui` 在带与不带 `--flow` 的两组均为 Chromium、Firefox 各 30 项通过，包含多标签继承、插件模式持续回调、挂断与退会、同号复用、16 格校准图、手机布局和调度通知。最近操作只解释离线样例。会议列表按操作号和会议号匹配，短信不推断送达，切换快捷表单不自动执行请求。

### 目标机仍需完成的验证

最终完整候选与逐路画布候选均通过六文件逐字节比对。完整链重试的 Windows 可提交余量分别为 5998 和 5747 MiB，均返回 2，保留 `wall16-3qyFvZ` 和 `wall16-SWwhQC` 预检记录。

`test:wall16 -- --sdk` 两次可提交余量 4058、5958 MiB，后者可用物理内存 7790 MiB。`--sdk --soak=chromium-1080` 为 3915 MiB，均低于 10240 MiB，预检退出。单独分档用 H.264 1080p25、4 Mbps、无音频，前档 8 秒，末档目标 4 路 20 秒，停后观察 30 秒。Chromium / Firefox 单路实绘 25.54 / 25.47 fps，最长间隔 68 / 72 ms，各收回全部帧和两次线程确认。下一档双路需要 4864 MiB，实际 4306 / 4570 MiB，标为跳过。另有双路媒体短测通过。

现场电脑标称 32 GB。本机未完成 16 路独立 RTP、解码和绘制全链，也未跑满八小时。应保留内存保护，按[分档与长稳入口](build-contract.md#十六路组合压测)在有足够余量的机器上复测，核对逐路停顿、设备解码能力、冷却和真实崩溃记录。真实点呼需比较采集到耳端、连续讲话可懂度与丢音。

## 2026-12-19 十六路同屏与组帧资源回收

现场电脑由使用方说明为 32 GB，本轮实测机为 Windows 10.0.26200 x64，i7-7700K，约 16 GiB，Chromium 159.0.8154.108、Firefox 162 无头。硬件解码状态未知。以下实测均在本机，未用真实设备、账号、服务器或 MSP。

### 同实例重复停流

新增 [RTP 组帧复编](build-contract.md#rtp-组帧候选)与只改初始容量的 64 组分开。新组合含采集、独占输出转移和 RTP 复编，清单 `media-e9d1f907bebbd333594f`。两浏览器的 `test:wasm -- --wasm=rtp` 各 7 项通过。原件与复编件逐包对照的 PCMU、PCMA、AMR、H.264 编码包、PCM、I420 和视频时标相同，增长后可继续，受控 WebCodecs 降级完成。新组与同工具链 64 组的 H.264 聚合、分片、单包和 H.265 片段共 5 次解复用输出逐字节、帧型和时标相同。此处 H.265 只验证组帧，未测真实摄像机解码。

[同实例测试](../ICP-React/tests/e2e/rtp-reuse.ts)每轮送 128 个同时间戳 1200 字节的未结束分片，紧接着停止，同号重开，384 轮共 49152 包。每 32 轮观察一次堆容量。另以每组 17 包连续送入 3000 组，先预热 500 组，再计 5 批，每批 500 组。两组均在下个时间戳提交前一帧，共 2999 次回调、60480833 字节。

| 浏览器 | 旧 64 → RTP 最终线性内存 MiB | 连续 500 组耗时中位 ms | 384 轮停流合计 ms |
| --- | ---: | ---: | ---: |
| Chromium | 92.1875 → 64 | 6.1 → 5.5 | 63.3 → 29.8 |
| Firefox | 92.1875 → 64 | 5 → 4 | 40 → 21 |

补入大帧测试后再跑一轮，最终容量与回调数字不变。Chromium 连续 500 组中位 6.2 → 5.3 ms，384 轮停止合计 57.5 → 31.3 ms。Firefox 分别为 8 → 5 ms、40 → 22 ms。当前本地 `rtp-reuse-*.json` 为此轮数据。

第一版使用动态数组逐包插入，连续组帧对照 Chromium 6.4 → 9.7 ms、Firefox 7 → 8 ms，未采用。最终版使用按需增长的连续缓冲并按字节复制。两次对照各自串行，短计时含 JS 调用、堆写入及统计，存在系统负载、JIT 和时钟分辨率误差。不能把毫秒级差异外推为视频帧率提升。384 轮是在同一模块中观察生命周期，整只线程退出时浏览器还会回收模块，不能把这组数字当作现场每次挂断的泄漏量。

另用 1900 和 3800 个 1200 字节分片分别触发大于 2 MiB 的拼接输出和超过 4 MiB 的输入加索引。首次测试只送预测帧，原 `extractFrames` 等待首个关键帧，得到 0 回调。修正输入后先用 IDR 打开原门限，再跨时标回绕送大帧、恢复 IDR 和预测帧。两组均无超限组或尾部回调，前后合法帧时标、长度与末字节均符合预期。仅测解复用回调，未向图像解码器送人造大帧。

### 完整媒体组合分档

[分档脚本](../ICP-React/tests/e2e/stream-ladder.ts)在 1600 × 1080 视口中分四列，实际接收与最终 DOM 画布绘制分开。合成 H.264 25 fps、4 Mbps、无音频，原 RTP 和解码线程各一路一只，实际六文件候选，模拟页仅调整分辨率、时钟和额外强制终止。每档全出图后短测至少 5 秒，停后观察 3 秒。每个已跑档位都有彩条，最长画间隔小于 80 ms，已收 115 全部关闭，101 私有端口确认齐全，线程归零。短窗口内消化预热期积压可使实绘略高于送入。

| 浏览器与实验编号 | 720p 已跑到 / 最慢一路 fps | 1080p 已跑到 / 最慢一路 fps | 保护性停止 |
| --- | --- | --- | --- |
| Chromium 3 | 1 路 / 25.45 | 1 路 / 25.64 | 双路要求提交余量 4864 MiB，实有 4475 / 4784 MiB |
| Firefox 4 | 2 路 / 25.88 | 2 路 / 25.28 | 四路要求 5632 MiB，实有 4771 / 5018 MiB |

**完整链 16 路未验收。** 本机未降低保护，未修改系统页面文件。以上四项按未到目标标记跳过，未用停用 WASM 的实验替代。现场容量、保护门限、复跑参数见[十六路组合压测](build-contract.md#十六路组合压测)。旧测试中停用 WASM 的纯视频、单改线性内存、组合候选与离线校准墙不能混算。

Firefox 复验 5 将上限定为 2 路。先完成 720p 单路 5 秒，再在同页双路播放两轮各 6 秒，均停后观察 3 秒。双路两轮全部可见分别用时 834、826 ms，最慢一路 25.69、25.71 fps，最大绘制间隔 75、77 ms。各有 9、6 张收到后关闭但未绘制的帧，未关闭帧为零，各 4 次停止确认，线程归零。逐路明细在 `rows`，同档重复的每一轮在 `summary` 各占一行。

[工作站整组命令](../ICP-React/build/wall16.ts)在本机读取到物理内存 16347 MiB。RTP 版预检可用物理 7267 MiB、可提交 6127 MiB，64 对照组分别 7240 和 6086 MiB，都低于 10240 MiB 提交门限，写入未完成摘要后没有启动浏览器。已核对 64 对照组退出码 2。单测以合成记录验证三轮缺项、余量不足、未确认停止、混用浏览器或摘要的拒绝分支。单独验证新目录的 Firefox 1080p 分档时，单路完成后可提交余量为 4629 MiB，双路未启动。用本次六文件摘要读取该报告，汇总函数正确返回双路未达 4864 MiB。四组全量流程仍待更大余量的环境。

### 十六画面离线校准

[工作台用例](../ICP-React/tests/e2e/workbench.spec.ts)在多窗口免插件模式先补满 16 个独立挂载点，隐藏后编码器与解码器归零，恢复后重新出图，放大后用[逐路观察](../ICP-React/tests/e2e/preview-wall.ts)包裹 16 张可见画布的实际绘制。输入为同一份合成校准源，H.264、640 × 360、目标 15 fps、750 kbps，页面共用一个编码器和 16 个独立解码器。

| 浏览器 | 观察 ms | 实绘总数 / 其中解码帧 | 逐路 fps 范围 | 最长间隔 ms | ≥500 ms 次数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium | 30013 | 7268 / 7268 | 15.13～15.19 | 180.6 | 0 |
| Firefox | 30022 | 7168 / 7168 | 14.92 | 376 | 0 |

以页面单调时钟估算，计时器精度、首尾不完整间隔和负载均影响短测。1440 × 920、375 × 812、844 × 390 检查 16 格位置与可见性。单路放大、分组查看、补位、整组早停和同号重开均保留宿主，最后编码器与解码器归零。离线补位只用模拟号码，原版联调没有批量入口。另测语音挂断、退出组呼、查音量、位置订阅及取消，表单与 JSON 互通，既有监控持续。固定通知样例不代表真实呼叫状态或订阅结果。

### 交替开停和构建

`npm run check` 通过 31 个文件共 163 项单测，91 项输入和 3 套组合的 15 份消息表核验通过。`npm run build` 和 `npm run verify:demo` 覆盖 3 个页面、70 个锁定文件和 7 个 UI 资源。两组复编校验及 64 与 RTP 六文件组合构建、核验均通过。两浏览器各通过 29 项工作台回归。

`npm run build:wasm -- --rtp` 重新从临时源码副本编译，胶水以 `a5bd56bd` 开头，WASM 以 `23bf8c10` 开头，完整摘要与既有缓存一致。两浏览器以 `--capture --transfer --wasm=rtp` 各通过 19 项媒体测试。设置 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`、`ICP_LOOP_PULSES=12`。每款浏览器交替开停监控、视频电话和会议各 8 次，共 24 次，其中 12 次提前挂断。含预热各创建并退出 50 个 Worker，38 个收到私有端口确认，12 个解码器未启动即直接终止。音频上下文 25/25、采集器 16/16、播放器 24/24、对象 URL 25/25 已释放，周期定时器剩余 0。Chromium 收到并关闭 373 帧，实绘 340 帧。Firefox 收到并关闭 465 帧，实绘 445 帧。停后 30 秒无新增。不能排除 Firefox 历史偶发退出异常或数小时资源增长。

### 持续音与阻塞恢复

[本机 PCMA 回环](../ICP-React/tests/e2e/audio-loop.ts)用 8 kHz 单声道、每包 160 点、AudioWorklet 录音和 440 Hz 合成音，每组 6 次起音。第二段为 1750 ms，覆盖整个阻塞。分别延迟端口交付和占用主线程，比较原播放器与上述六文件候选。每个条件各一次，16 组均完成，RTP 收发相等、序号与时标连续，解码总点数等于包数 × 160，6 次起音均能匹配，播放和采集侧的两个上下文均已关闭。仅测本地排入 Web Audio 的时刻，未测真实话音、扬声器、网络、对端或 MSP。

| 浏览器 / 阻塞 | 第三次起音到排程 ms，原件 → 候选 | 排程最远提前量 ms，原件 → 候选 | 有效音少播 ms，原件 → 候选 |
| --- | ---: | ---: | ---: |
| Chromium 交付 120 ms | 205 → 259 | 178 → 130 | 0 → 0 |
| Chromium 主线程 120 ms | 224 → 224 | 186 → 130 | 0 → 0 |
| Firefox 交付 120 ms | 274 → 256 | 210 → 130 | 0 → 0 |
| Firefox 主线程 120 ms | 299 → 274 | 226 → 130 | 0 → 0 |
| Chromium 交付 1200 ms | 1330 → 370 | 1306 → 130 | 0 → 940 |
| Chromium 主线程 1200 ms | 1315 → 368 | 1274 → 130 | 0 → 930 |
| Firefox 交付 1200 ms | 1344 → 423 | 1290 → 130 | 0 → 940 |
| Firefox 主线程 1200 ms | 1341 → 401 | 1290 → 130 | 0 → 940 |

短交付暂停实际 120～133 ms，暂存 5～7 包。长交付暂停实际 1200～1216 ms，暂存 60～61 包。主线程忙时不在端口额外扣包。解码与排程分别按连续的 10 ms 窗统计幅值超过满幅 1% 的音调，解码侧各有 2560 ms，边缘存在窗口量化误差。长阻塞时六文件组未排程共 7520～7680 个采样，含尾部不足一块的样本。原件保留了有效音，但下一句仍排在较晚时刻。候选的 350 ms 总待播上限会淘汰较早的有声样本。130 ms 仅为提前排程上限，不能用作端到端延迟。仅核对起音数会漏掉句中缺音，当前不切换默认路径。

#### 保音对照

在同一原件的测试响应内装配与六文件组相同的采集和本地播放适配，单独换用[保音调度](../ICP-React/src/runtime/media/pcm-speech-recovery.ts)。每路总待播硬上限 1500 ms，起播预留 50 ms，已排程最多 130 ms。仅忽略完整、连续且超过保留间隔的数字静音。其余旧接口、编码包、解码副本保持不动。命令与环境变量见[复测入口](../ICP-React/README.md#复测-16-路和语音恢复)。

在同样 6 次起音下复验两浏览器 × 两位置 × 两时长，8 组全部匹配，超预算淘汰为 0，提前量峰值 130 ms，未测到有效音窗损失。120 ms 短阻塞后第三次起音到排程 203～243 ms。下表是 1200 ms 长阻塞的结果，单位毫秒。最后四次起音间隔均为 600 ms。

| 浏览器 / 位置 | 主动略过的静音合计 | 第三次 | 第四次 | 第五次 | 第六次 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 交付 | 1120 | 1010 | 718 | 418 | 190 |
| Chromium 主线程 | 1120 | 984 | 667 | 344 | 187 |
| Firefox 交付 | 1080 | 995 | 683 | 366 | 246 |
| Firefox 主线程 | 1140 | 1051 | 734 | 422 | 232 |

保音对照让恢复后的第一句继续等待，利用随后数段静音追赶。数字静音只认 8 kHz 单声道 Int16 的 160 点整包且绝对值均不大于 8。不能外推到真实话音的清晰度、带底噪的麦克风或长时间连续讲话。没有足够静音时可能维持较高延迟，超过总预算仍会淘汰。该组仅在诊断测试响应启用，不进入候选清单。

## 一、基线和范围

| 对象 | 验证方法 | 已知边界 |
| --- | --- | --- |
| 同级还原目录 | [verify-original.ts](../ICP-React/build/verify-original.ts) 对照还原索引核对 1,392 个文件、373,033,257 字节和 123 个空目录，再复核 100 项样本 | 还原材料仅在本机，构建站点无需原目录 |
| 原运行材料 | [runtime-lock.json](../ICP-React/build/runtime-lock.json) 按相对路径、字节数、完整 SHA-256 核对 81 个原件和 10 份脱敏数据 | 多窗口与独立 UMP 同为 026.100.090，按各自组合保留。内嵌 UMP 026.100.070 单独保存 |
| 调试站点 | 3 个 React HTML、7 个 UI 资源、70 个锁定文件。整站 80 个文件与构建回执匹配，旧资源另对运行锁 | 原媒体模拟器 HTML 属于锁定文件。站点不替换旧 Demo |
| 旧交付 | 用合成目录测试暂存、重验、空目录、字节差异、缺项及拒绝覆盖 | 没有正式 `JS_DEV.zip` 和上级交付基线，未生成 `dist/legacy/`。单窗口缺少配套文件，`explore_one` 仍待验收 |
| 业务样例 | 10 个来源域共 209 条，208 个唯一调用表达式，58 条在资料中标注有实测依据 | 其余为推导样例。重复的 `conf.exitVideoConf` 两条都保留。旧页面轮巡 `video.videoPoll` 不作为 SDK 方法执行 |

### 各层实际测了什么

- **单元与契约**覆盖样例、字段缺省、同步拒绝、重复回调、迟到事件、注销、日志和交付校验。两份 SDK 分别静态核对原型声明。样例的 87 个事件名均有分组映射，其中 32 个找到独立 UMP 的对应转发点。另检查成对的成功和失败通知以及 4 个 MSP 窗口事件。详见 [events.test.ts](../ICP-React/tests/unit/events.test.ts)。
- **原版共享线程**在 [worker-platform.ts](../ICP-React/tests/unit/worker-platform.ts) 中执行两个入口各自锁定的原 `worker.js`，用内存对象替代 XHR、WebSocket、日志发送和 MSP 末端，用受控时钟推进超时。[传输断言](../ICP-React/tests/unit/worker-transport.test.ts)核对登录、事件注册、摄像头 GET、监控 301 的 PUT、挂断 305 的 DELETE 和设备 916 文本。监控请求号在 `param.reqId`，挂断请求号在外层。挂断超时 10 秒，测试覆盖 300、600、1,200 毫秒的重试间隔。这些结果只适用于对应的操作和条件。
- **原版页端**在本机 Chrome 中实际加载配套文件并验证 SDK 与 SharedWorker 握手、未登录 `-3`、双标签和 UMP 别名。带虚构登录参数的流程在浏览器内用 [MessageChannel](../ICP-React/tests/e2e/legacy-port.ts) 替代传输端口，核对两种入口的登录参数、查询、先点释放后收到 3004、只挂断一次和断线处理。插件模式核对通知登记一次后能连续收到多次结果。
- **React 页面**用 [workbench.spec.ts](../ICP-React/tests/e2e/workbench.spec.ts) 检查模式隔离、主标签移交、失败重试、编辑器、四画面、无首帧、断流、释放重开、布局、子路径和 MIME。校准图为浏览器生成的 640 × 360、目标 15 fps 视频。页面只能确认实际提交给画布的时间。真实播放器缺少可靠的首绘信号时保留「—」。
  - 2026-12-19，Chromium 159、Firefox 162 的常规预览与组合候选分别通过 27 项工作台测试，Chromium 开发模式也通过 27 项。构建和 `verify:demo` 核对 80 个文件，`verify:media`、`verify:bridge` 均通过。390 × 844 首屏可启动监控演示。双路离线接通后验证分区跳转、窄竖屏四行、横屏与桌面两列、单画面直切、Esc 焦点及滚动恢复。320、375、390、844、1440 像素宽的页面没有横向溢出。对照放大前后的 `playerDiv1` 和离线画布，节点引用相同，业务记录未增加。活动轮巡和原版联调不显示新放大入口。视口模拟不代表手机实机或原插件窗口验收。
  - Firefox 截图曾暴露恢复时的误判。三路隐藏前的 fps 仍在，测试在新帧画出前就通过了。现在切为单画面后检查三张画布宽度归零、仅余一组统计，恢复后等四路重新显示帧率，并检查每张画布坐标 `(208, 136)` 处的黄色校准条，允许编码色差。Chrome 和 Firefox 均通过，登出后画布数为零。像素检查仅用于本地合成图。

**真实登录风险。** 原免插件 Worker 的 `unifiedLogin` 会把含账号和口令的参数交给 `serverLogger`，后者尝试发送到内置日志地址。新页只对自身的记录脱敏，不能控制旧脚本的网络和控制台。真实联调前需要核实日志去向和授权，使用专门的测试账号。上述测试均未使用真实账号。

## 二、视频和内存实测

Windows 10.0.26200 x64，Intel Core i7-7700K，Chrome 156.0.8078.81 无头模式。原多窗口模拟器生成 H.264 1920 × 1080，标称 25 fps、4 Mbps、无音频。媒体测试使用本地模拟 RTP，除特别说明外选择打包链 `pkg`。实际喂入受模拟器主线程定时器影响。硬件解码状态未知。

### 连续播放 180 秒

每组运行一次，每约 15 秒取样，停流后继续观察 30 秒，不强制回收。工作集与私有提交按「启动前 → 页面计时 180 秒 → 停流 30 秒」排列，单位 MiB。帧计数取停流后最终值，包含最后一次播放采样与点击停止之间到达的消息。

| 路径 | 已接收及释放 | 专用 Worker | 工作集合计 | 私有提交合计 |
| --- | --- | --- | --- | --- |
| WebCodecs 单路 | 收到并关闭 3,939 帧，提交绘制 3,938 帧 | 2 → 0 | 459 → 798 → 682 | 241 → 1,920 → 1,064 |
| WASM 单路 | 收到 YUV 3,686 次，确认 3,686 次 | 2 → 0 | 461 → 815 → 675 | 243 → 1,564 → 937 |
| WebCodecs 双路 | 收到并关闭 5,617 帧，提交绘制 5,616 帧 | 4 → 0 | 458 → 933 → 715 | 239 → 2,617 → 1,161 |

双路在第 180 秒时面板累计分别为 2,782 和 2,822 帧，约每路 15 至 16 fps。页面收到的 `VideoFrame` 都已关闭，停流后没有继续绘制。WASM 走 YUV 渲染，不能用 `VideoFrame` 的 `drawImage` 计数判断其有无画面。

[进程采样](../ICP-React/tests/e2e/process-memory.ts)只读取本次测试 Chromium 的进程。工作集会重复计算共享页，私有提交包含尚未驻留的内存，主页面 JS 堆不含全部 Worker、WASM 和显存。停流后工作集明显回落，仍高于初值。浏览器缓存、源视频、内存池和测试工具都可能影响结果，不能据此排除泄漏或认定某个模块泄漏。

### 慢消费与重复开停

在 [media-flow.spec.ts](../ICP-React/tests/e2e/media-flow.spec.ts) 中给单路 WebCodecs 增加 90 毫秒异步消费延迟。三种条件轮换次序，各 3 轮，页面计时满 3 秒后采样 10 秒。表中为各轮中位数，持有数只统计已到页面且尚未关闭的帧。

| 条件 | 绘制 fps | 全程持有峰值 | 稳定期持有峰值 |
| --- | ---: | ---: | ---: |
| 原链路 | 22.61 | 10 | 4 |
| 每张帧关闭后发 131 | 9.00 | 10 | 1 |
| 至多保留 3 张等待帧 | 22.31 | 4 | 4 |

逐帧确认减少在途帧，同时使该慢消费者的吞吐明显下降。限制等待数更适合继续实验。它仅丢弃已解码帧，仍需测试多个消费者、音画同步、录像和恢复。原链路未改动。

另做三组各 20 轮开停，停流后主动执行一次主页面 GC。每轮两个专用 Worker 均归零，保留一个画布和 24 个监听。原组 DOM 节点从 635 增至 977，逐轮清日志的组首尾均为 605。原组创建 20 个 Blob URL，未观察到主动撤销，测试页在专用线程结束时主动撤销的组为 20/20。清日志后 JS 堆仍从 19,992,060 增至 20,324,720 字节。这些是模拟页现象，不能直接推断真实播放器泄漏。

### 双路禁绘和 WASM 像素传输

Chrome 同机交错各 3 轮，预热至页面计时 3 秒后取约 10 秒。下表为每轮平均值的中位数。输入量由原模拟器的 `feedTick` 计数，接收和绘制量按路数取平均。短采样边界含有在途帧，接收与输入不必严格相等。

| 条件 | 每路输入 fps | 每路接收 fps | 每路绘制 fps | 每帧发送同步耗时 |
| --- | ---: | ---: | ---: | ---: |
| 双路 WebCodecs 正常绘制 | 20.01 | 17.62 | 17.62 | 未测 |
| 双路 WebCodecs 跳过绘制 | 20.11 | 20.21 | 0 | 未测 |
| 单路 WASM 复制 | 21.46 | 21.16 | 未测 | 1.1267 ms |
| 单路 WASM 转移 | 21.84 | 21.74 | 未测 | 0.0536 ms |

禁绘时输入也变化，不能把两组输出的差额全部归因于绘制。双路 WebCodecs 接收到的都是 115，未走 112 的 I420 路径。WASM 实验保留从线性内存到独占像素副本的首次复制，实验组只转移该副本。采样期间 657 个缓冲区在发送端均已失效，接收端宽高和字节数检查通过。参见 [transfer-probe.ts](../ICP-React/tests/e2e/transfer-probe.ts)。

另在同一台机器各运行一次 180 秒，启用相同计时器。复制组和转移组每帧发送同步耗时分别为 0.8006 和 0.0410 ms，接收分别为 21.34 和 20.66 fps，停流 30 秒后工作集合计分别为 662 和 671 MiB。**可以观察到发送端同步开销下降，未观察到稳定的端到端帧率或内存收益。** 这组实验没有替换旧播放器。

### 两种分辨率逐档测量

2026-12-17 同机 Chrome 156.0.8078.81、Playwright Firefox 162.0，无头运行。使用锁定的多窗口 .090、打包链、WebCodecs、H.264 25 fps、4 Mbps、每组 50 帧，无音频。720p 只在测试响应中替换源宽高和 `fmt`，按每路解码尺寸校验。每个分辨率独立文档，从单路开始，同页逐档重建。全路首绘后按 `performance.now()` 采约 10 秒，停止 3 秒检查专用线程、显式关闭的帧、绘制变化与壳 URL。各组都由探针在壳线程结束后撤销其独占 URL。

表中每格为每路实际输入 / 最慢一路绘制，单位 fps。输入按模拟器 `feedTick` 计数，接收按消息 115，绘制按成功的 `drawImage`。跨采样边界的在途帧可使短期输出稍高于输入。最长间隔取最后实测档中从首绘到采样结束的最大画面间隔，含预热。末列为该档播放时 Chrome 各进程私有提交合计，Firefox 缺少同口径进程数据。单次短测不代表容量上限。

| 浏览器 | 尺寸与路径 | 1 路 | 2 路 | 4 路 | 9 路 | 最长间隔 ms | 私有提交 MiB |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| Chrome | 720p 原版 | 22.15 / 22.34 | 25.09 / 25.09 | 17.25 / 15.18 | 16.46 / 12.69 | 2472 | 6697 |
| Chrome | 720p guard | 22.45 / 22.45 | 24.94 / 25.34 | 19.86 / 17.69 | 17.96 / 17.08 | 495 | 6725 |
| Chrome | 720p light | 22.39 / 22.69 | 25.03 / 25.03 | 24.94 / 25.03 | 17.99 / 17.21 | 614 | 2178 |
| Chrome | 1080p 原版 | 21.98 / 22.17 | 25.00 / 25.40 | 19.98 / 19.59 | 17.88 / 17.39 | 517 | 6972 |
| Chrome | 1080p guard | 22.57 / 22.76 | 24.96 / 25.75 | 24.91 / 25.89 | 17.89 / 17.01 | 631 | 6997 |
| Chrome | 1080p light | 22.66 / 22.96 | 25.07 / 25.27 | 25.00 / 25.49 | 17.86 / 16.49 | 532 | 2390 |
| Firefox | 720p 原版 | 24.61 / 24.91 | 25.02 / 25.31 | 23.09 / 23.19 | 16.47 / 13.88 | 713 | — |
| Firefox | 720p guard | 24.70 / 25.00 | 25.05 / 25.34 | 25.05 / 25.74 | 16.03 / 11.86 | 1452 | — |
| Firefox | 720p light | 24.53 / 25.02 | 25.02 / 25.41 | 25.12 / 23.98 | 15.32 / 12.47 | 740 | — |
| Firefox | 1080p 原版 | 23.92 / 24.02 | 25.02 / 25.12 | 20.24 / 13.90，停流失败 | 未启动 | 1215 | — |
| Firefox | 1080p guard | 23.87 / 24.16 | 25.13 / 22.98 | 16.67 / 13.87 | 8.77 / 5.91 | 449 | — |
| Firefox | 1080p light | 23.65 / 23.75 | 25.08 / 23.30 | 20.31 / 13.11 | 9.70 / 6.44 | 495 | — |

`guard` 只增加待绘帧保护，`light` 再加轻量组帧，均沿用原定时器。两种保护路径的已完成档均无线程或帧差。首次 Firefox 轻量组因关键帧起始为类型 9 而无输出，已改为核对完整参数集与 IDR。Chrome 轻量首测另存为 `*-light-first.json`，其中 1080p 九路最慢 13.65 fps、最大间隔 2609 ms，已停止升档。表中 Chrome 轻量列为修正后复测。原组与复测时的可用物理内存有变化，不能用表中单次差异证明长期帧率改进。

### 隔离喂流时基和 WASM 内存

同机 Chrome 单独设置 `ICP_LADDER_CLOCK=aligned`。对照只调整模拟器每轮送包起点，仍用原帧内容和时间戳。九路 1080p 的实测如下，内存单位为 MiB。进程由 CDP 枚举，只统计本次测试浏览器。首绘取最迟出图一路，单位毫秒。

| 路径 | 输入 fps | 各路接收 fps | 最慢绘制 fps | 最迟首绘 | 私有提交，启动前 → 播放 → 停流 | 播放工作集 |
| --- | ---: | --- | ---: | ---: | --- | ---: |
| guard | 24.93 | 19.57 至 20.16 | 17.43 | 2746 | 1235 → 7062 → 1447 | 1361 |
| light | 25.02 | 18.79 至 19.86 | 17.52 | 1372 | 1235 → 2264 → 1548 | 1137 |

校正时基后近似喂足 25 fps，页面接收仍低于 21 fps，绘制还有进一步损失。两组播放私有提交相差约 4798 MiB，工作集相差约 224 MiB，轻量组停流后私有提交反而较高。没有测得显存或硬件解码占用，不能把少申请的线性内存当作等量物理内存节省。模拟器送包、专用线程调度、浏览器内部队列与渲染都可影响结果，需拆分测量。

### 纯视频分档与停止原因

原版、guard 和 light 在启动 16 路前需要至少 5376 MiB 可用物理内存、17408 MiB 提交余量。初测物理内存不足，Chrome 轻量复测物理内存回升但提交余量仅约 15700 至 15900 MiB，均未启动这一档。轻量分支仍可能请求原 WASM 软解，不能直接移除对应预算。

另测 `video-only` 与 `aligned` 组合。在锁定的解码线程响应中移除 WASM 工厂，任何降级或实例化请求都视为实验失败。每路只扣除 512 MiB 初始线性内存预算，仍预留 320 MiB 提交和 192 MiB 物理内存，另外为源和系统留有固定余量。Windows 计数器在独立进程中每 750 ms 取样，页面外每 350 ms 检查余量和心跳。运行中可用物理内存低于 1792 MiB、提交余量低于 3072 MiB、读数无效、页面 8 秒无响应或播放采样发现任一路 3 秒未绘制均判失败。最慢一路低于 5 fps 或出现至少 2 秒绘制间隔时，记录本档并停止升档。保护阈值只约束测试。

以下与上表为同机同规格合成视频，每档实际采样至少 10 秒，观测到的 WASM 请求均为 0。各列是整个档位内的最小值或最大值，可能属于不同画面。内存为 Chrome 私有提交合计，单位 MiB。

| 浏览器与尺寸 | 路数 | 输入 fps | 最低接收 fps | 最低绘制 fps | 最迟首绘 ms | 最长间隔 ms | 启动前 → 播放 → 停流 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Chrome 720p | 9 | 24.96 | 25.74 | 25.35 | 1283 | 267 | 1088 → 2017 → 1467 |
| Chrome 720p | 16 | 25.04 | 17.05 | 15.12 | 1890 | 644 | 1237 → 2676 → 1544 |
| Chrome 720p | 24 | 25.06 | 12.14 | 10.70 | 2497 | 962 | 1310 → 3318 → 1701 |
| Chrome 1080p | 9 | 25.00 | 19.04 | 17.58 | 1316 | 616 | 1236 → 2269 → 1636 |
| Chrome 1080p | 16 | 24.92 | 10.22 | 9.35 | 1962 | 1101 | 1399 → 2987 → 1479 |
| Chrome 1080p | 24 | 24.96 | 4.97 | 4.59 | 2677 | 1990 | 1363 → 3952 → 1916 |
| Firefox 720p | 9 | 25.50 | 19.05 | 15.45 | 1530 | 265 | — |
| Firefox 720p | 16 | 14.54 | 8.84 | 8.17 | 2089 | 453 | — |
| Firefox 720p | 24 | 11.12 | 4.35 | 3.89 | 3249 | 821 | — |
| Firefox 1080p | 9 | 13.75 | 8.32 | 6.83 | 1865 | 561 | — |
| Firefox 1080p | 16 | 8.80 | 4.35 | 3.80 | 2300 | 666 | — |

本组各档停流后专用线程和待关闭帧均归零。Chrome 两种尺寸按表中顺序累计接收并归还 12680、8489 张帧，Firefox 为 6635、3635 张。Chrome 720p 启动 36 路前可用物理内存为 8729 MiB，低于 9216 MiB 的预算。其余三组触发最低绘制帧率保护。**36 路均未实测，Firefox 1080p 未启动 24 路。** 已经出图的档位也可能明显卡顿。报告中 `blocked` 是未启动，`complete` 仅表示执行完该档，须继续看 `reason`。原始报告见 `dist/reports/ladder-*-video-only-aligned.json`。

### 同步绘制对照

同机、同规格、`video-only`、`aligned`，单独切换 `ICP_LADDER_DRAW=immediate`，仅改变 115 进入播放器的调度。各档首绘后采 10 秒，按 1、2、4、9 路顺序，表为 1080p 九路结果。同步绘制组的每路接收和绘制计数一致，停流后无帧差。原定时器组中同一路接收减绘制的最大差值在 Chrome 为 1.95 fps，在 Firefox 为 1.59 fps。

| 浏览器与调度 | 每路输入 fps | 最低接收 fps | 最低绘制 fps | 最长间隔 ms | 最低可用物理内存 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome 定时器 | 25.00 | 19.04 | 17.58 | 616 | 8408 |
| Chrome 同步 | 24.95 | 17.94 | 17.94 | 542 | 8706 |
| Firefox 定时器 | 13.75 | 8.32 | 6.83 | 561 | 7425 |
| Firefox 同步 | 19.41 | 4.12 | 4.12 | 409 | 3889 |

同步绘制减少了消息到页面后的跳帧，但没有稳定提高端到端吞吐。Firefox 同步组还出现整机可用物理内存及提交余量明显下降，实际输入也不同。无法将波动归因于调度一项。当前保留原调度，后续应先测解码器的积压、丢弃与每路输出时刻。报告另加 `-immediate` 后缀。

### 九路 1080p 分段与停流复核

同机同版本，两浏览器各用 `video-only`、`aligned` 和原定时绘制，顺序运行 1、2、4、9 路，各档全路首绘后采约 10 秒。设置 `ICP_LADDER_TRACE=1`，只在锁定的两个脚本响应中启用[分段计数](../ICP-React/tests/e2e/decode-probe.ts)。以下计数为九路稳定期合计。页面与各 Worker 在两端分别取样，各自用单调时钟换算速率。解码等待从原生提交返回到解码回调进入，含调度，不含送包与绘制。均未测实际硬解。除注明复测的条件外各执行一次，系统负载和探针本身都有影响。

| 浏览器与变量 | 每路输入 fps | 帧尾 → 组帧 → 提交 → 输出 → 115 转移 | 解码队列峰值范围 | 各路平均等待 ms | 最慢绘制 fps | 最长绘制间隔 ms |
| --- | ---: | --- | --- | --- | ---: | ---: |
| Chrome 原水位 | 24.95 | 2355 → 2355 → 1917 → 1791 → 1791 | 51 | 1539 至 1748 | 17.69 | 546 |
| Chrome `short` | 24.96 | 2339 → 2339 → 1606 → 1618 → 1618 | 13 至 14 | 343 至 438 | 14.82 | 1341 |
| Firefox 原水位 | 13.53 | 1233 → 1133 → 1133 → 1133 → 1133 | 1 至 2 | 109 至 113 | 6.57 | 386 |
| Firefox `ack` | 16.57 | 1503 → 1134 → 1134 → 1128 → 434 | 1 至 2 | 107 至 113 | 4.96 | 961 |
| Firefox `window2`，超时失败 | 14.81 | 1351 → 1099 → 1099 → 1099 → 611 | 1 至 2 | 116 至 121 | 5.69 | 861 |
| Firefox `window3` 首次，超时失败 | 14.33 | 1302 → 1015 → 1015 → 1014 → 596 | 1 至 3 | 119 至 123 | 5.50 | 778 |
| Firefox `window3` 复测，超时失败 | 15.86 | 1547 → 1175 → 1175 → 1169 → 449 | 4 至 5 | 163 至 176 | 4.01 | 770 |

Chrome 每路约 10.36 秒和 10.27 秒。两次稳定期的期初在途加提交减输出分别为 `107 + 1917 - 1791 = 233`、`94 + 1606 - 1618 = 82`。未匹配输出与淘汰记录为 0，第二次输出多于提交的部分来自预热。原解码队列超过 50 帧开始跳过依赖帧，降到 25 帧以内并遇关键帧时恢复。只把水位调到 12/6 后，队列保护跳过的帧从 438 增至 733，恢复次数从 9 增至 25。关键帧始终放行，所以峰值仍可超过 12。等待下降，但最慢一路绘制减少且最长间隔增大，保留原水位。

Chrome 另设 `ICP_LADDER_COOL_SECONDS=30`，最后一档继续逐秒检查，未主动触发 GC。各组无专用 Worker 残留、无继续绘制，四档累计页面接收和关闭分别为 4556/4556、4286/4286，各组 16 个独占壳 URL 都已撤销。下表为 Chromium 全部测试进程的私有提交 / 工作集，单位 MiB，行内实际停流采样为约 3.0、10.2、20.5、30.8 至 30.9 秒。启动前已经跑完四路。三秒后仍有回落，单次结果不足以判断长时间泄漏或选定水位。

| Chrome 九路 | 启动前 | 播放 | 停 3 秒 | 停 10 秒 | 停 20 秒 | 停 30 秒 |
| --- | --- | --- | --- | --- | --- | --- |
| 原水位 | 1135 / 692 | 2289 / 1144 | 1330 / 758 | 1270 / 705 | 1268 / 703 | 1265 / 702 |
| `short` | 1194 / 695 | 2340 / 1129 | 1435 / 751 | 1148 / 702 | 1148 / 705 | 1148 / 704 |

Firefox 原水位的解码线程观察约 10.03 至 10.06 秒，页面约 10.20 秒。未出现队列超限丢帧，输入和页面接收均偏低。帧尾计数早于实时性保护和组帧器，差额不能直接当作网络丢帧。Worker 记录成功转移 1133 次，页面稳定期处理 737 次，二者采样时间略有差异。页面已收帧全部关闭也无法说明浏览器消息队列中没有等待交付的帧。

Firefox `ack` 组由页面在关闭句柄后给发帧线程回 131。Worker 的原有在途限制开启后，稳定期成功转移降至 434 次，最慢绘制低于 5 fps，停止升档。四档累计收到、关闭和确认都是 2131。各组输入速率不同，页面还可能在本段处理前段积压，所以不能直接把区间计数相减当作丢失帧数。

另用[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)观察协商后每路允许两张或三张未确认帧的表现。1、2、4 路均完成，九路首次均出现超时让位。两张组从首条确认到采样结束共放行 11 次，三张组首次 26 次。即使计数器峰值没有超过窗口，也无法证明超时的旧帧已被消费。**两种设置均未通过九路验收，未采用。** 首次三张组在停流前直接中止，保留 `*-trace-window3-timeout.json` 和同名轨迹，不据此判断停流情况。后续改为保留失败判据并先核实正常停流，两张组最终无线程残留，页面收到、关闭、确认各 2481 次。分段报告在 `dist/reports/ladder-*-1080-video-only-aligned-trace*.json`。

三张组复测共超时放行 29 次。停流后线程归零，页面接收、关闭和确认各 2118 次。两张与三张的复测报告、三张的首测报告和对应轨迹均已单独保存。以上发送窗口数据仅限实验，不改变原交付脚本的超时、事件和通信契约。

**原组帧路径复核。** 同机 Chrome 720p 另跑 `guard`、`aligned` 和 `trace`，保留原 WASM 组帧和解码水位，不发 131。1、2、4 路各采约 10 秒，输入 24.99、25.07、24.95 fps，最慢绘制 25.19、25.17、25.24 fps。四路各计到 256 个帧尾、256 张组帧和 256 次提交。停流 3 秒时三档累计接收和关闭均为 2253，专用 Worker 为 0，7 个壳 URL 全部撤销。见 `ladder-chromium-720-guard-aligned-trace.json`。

### 逐帧交付与首条确认

2026-12-17，Windows x64 10.0.26200、i7-7700K、Playwright Firefox 162.0。每组按 1、2、4、9 路依次启动，本机合成 H.264 1080p25、4 Mbps、无音频。均为 `video-only`、`aligned`、定时绘制、原解码水位，打开分段与逐帧观察。前面每档约 10 秒，表中为九路。下表的 P95 是每一路已配对帧的第 95 百分位在九路中的范围，含预热。帧率、帧尾和组帧取稳态，不能和预热累计量直接相减。

| 队列与稳态时长 | 每路输入 fps | 最慢绘制 fps | 最长绘制间隔 ms | 到页面 P95 ms | 接收到关闭 P95 ms | 截止未收到 | 超时让位 |
| --- | ---: | ---: | ---: | --- | --- | ---: | ---: |
| 原水位 10.16 秒 | 13.09 | 6.69 | 379 | 3219 至 3535 | 140 至 158 | 214 | 未启用 |
| window3 10.38 秒 | 15.71 | 5.49 | 1101 | 506 至 1521 | 129 至 149 | 22 | 17 |
| startup 10.51 秒 | 13.89 | 6.28 | 776 | 470 至 582 | 132 至 149 | 9 | 0 |
| 原水位 30.47 秒 | 14.67 | 6.79 | 681 | 9445 至 9756 | 132 至 142 | 1077 | 未启用 |
| startup 30.42 秒 | 14.79 | 6.71 | 580 | 400 至 433 | 123 至 130 | 16 | 0 |

同一次 `window3` 记录中首批每路 1 至 10 张，出现 17 次超时，仍按失败处理。1458 个帧尾减 247 个入口跳过，恰为 1211 张组帧。两次 30 秒组分别为 4012 减 701 等于 3311，4033 减 569 等于 3464，排水跳过的帧尾均为 0。它们解释了这些样本的差额，不能推断真实网络丢包或 Firefox 送包不足的根因。

30 秒组含预热成功转移 3500、2312 张，按各线程截止时刻未关闭但已到页面各 7 张。限流组每路首条 131 前均只发一张，往返 P95 为 470 至 497 ms。停流 3 秒后四档页面接收与关闭各为 4503/4503、4291/4291，专用 Worker 为 0，两组各撤销 16 个壳 URL。未交付不等于泄漏，页面关闭计数也无法覆盖浏览器内部排队的句柄。此次未采集 Firefox 进程私有提交量。每个时长和配置各一次，负载、送包速率、时钟精度和探针都有影响。观察到交付等待降低，未见吞吐提升，不改交付链路。原始报告为 `dist/reports/ladder-firefox-1080-video-only-aligned-trace-timeline*.json`。

### 九路缩放、主线程和 60 秒回落

2026-12-17 至 18，Windows 10.0.26200 x64、i7-7700K、无头 Chrome 156.0.8078.81 和 Playwright Firefox 162。合成 1080p25 H.264、4 Mbps、无音频，硬件加速未知。固定 video-only、aligned、trace、timeline，1/2/4 路各 5 秒，9 路稳态见表。各浏览器按中间、直接、直接、中间的顺序运行。Chrome 不启用确认窗口，Firefox 固定 startup，首批一张后最多三张未确认。两种浏览器不能横向比较收益。

| 浏览器与缩放 | 稳态秒 | 输入 / 最慢绘制 fps | 渲染总毫秒 / 次 | 打包送入毫秒 | 落后超 40 ms 的轮数 / 总轮数 | 确认超时 |
| --- | ---: | --- | --- | ---: | --- | --- |
| Firefox 中间 1 | 15.05 | 13.56 / 4.45 | 12949 / 611 | 238 | 177 / 204 | 25，失败 |
| Firefox 直接 1 | 15.55 | 16.72 / 7.33 | 13830 / 1044 | 207 | 234 / 260 | 0 |
| Firefox 直接 2 | 15.36 | 17.25 / 7.23 | 13313 / 1007 | 243 | 228 / 265 | 0 |
| Firefox 中间 2 | 15.81 | 15.05 / 5.69 | 13815 / 821 | 241 | 190 / 238 | 4，失败 |
| Firefox 直接 3 | 30.23 | 17.27 / 7.38 | 26529 / 2044 | 413 | 429 / 522 | 0 |
| Chrome 中间 1 | 30.89 | 24.99 / 18.45 | 2271 / 5232 | 515 | 0 / 772 | 未启用 |
| Chrome 直接 1 | 30.75 | 25.01 / 19.32 | 1780 / 5543 | 385 | 0 / 769 | 未启用 |
| Chrome 直接 2 | 30.69 | 24.99 / 19.62 | 1837 / 5493 | 415 | 0 / 767 | 未启用 |
| Chrome 中间 2 | 30.80 | 25.00 / 17.86 | 2203 / 5277 | 507 | 0 / 770 | 未启用 |

Firefox 最后一次直接组延长至停后 30 秒，其余 Firefox 观察 3 秒。两次失败的报告和轨迹 scale-firefox-staged-{1,2}-startup.zip 留在本机，超时判据仍为 1000 ms。渲染是播放器同步段耗时，含浏览器内部等待。计时点不代表屏幕呈现或 GPU 耗时。Firefox 直接组每次约 13 ms，九路仍频繁落后，送入速率也随组别变化。调度、队列、浏览器调用开销和系统负载都会影响结果。

| Chrome 组别 | 九路前 | 播放中 | 停 3 秒 | 10 秒 | 20 秒 | 30 秒 | 60 秒 | 四档接收与关闭各 |
| --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 中间 1 | 1188/747 | 2793/1478 | 1660/898 | 1312/772 | 1312/770 | 1314/771 | 1311/768 | 7294 |
| 直接 1 | 1206/786 | 2198/1476 | 1608/967 | 1353/848 | 1346/837 | 1348/838 | 1351/840 | 7447 |
| 直接 2 | 1161/773 | 2167/1444 | 1563/956 | 1330/846 | 1300/818 | 1301/818 | 1304/822 | 7071 |
| 中间 2 | 1280/744 | 2714/1464 | 1645/865 | 1373/805 | 1321/758 | 1319/757 | 1321/757 | 6957 |
| 未插缩放探针，前档 10 秒、九路 45 秒 | 1192/692 | 2671/1484 | 1562/885 | 1184/738 | 1183/737 | 1182/736 | 1183/735 | 10846 |

每格是浏览器进程组私有提交量 / 工作集，单位 MiB。无强制垃圾回收。直接组播放时私有提交较低，停 60 秒后仍分别超过九路前 145、143 MiB。工作集变化幅度不同。各组停后 Worker 归零，16 个临时 URL 均撤销，插入缩放探针的组另查音频、周期定时器和设备请求。Firefox 不采 Chrome 进程协议。不能用本次回落证明不存在长时泄漏。

单路另测前 5 张 115，在关闭前把同一张帧画到两块 345 × 194 目标。逐像素取 RGB 三通道最大绝对差（0 至 255）。Firefox 五张均为零，Chrome 各帧均值 3.68 至 3.88，P99 为 57 至 60，峰值 143。两图都有彩条。没有参考画质门限，不推断哪张更清晰，不启用默认直接缩放。

### 24 路与 36 路的依据

本次多窗口 `.090` 中的 [MAX_VIDEO_ABILITY](../ICP-React/vendor/sdk/js/huaweiSDK/worker.js#L24913) 是 130 个能力单位。[监控请求](../ICP-React/vendor/sdk/js/huaweiSDK/worker.js#L25339)检查发起前已经使用的能力，[接通与释放](../ICP-React/vendor/sdk/js/huaweiSDK/worker.js#L33442)按实际 `fmt` 增减。[getFmt](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L6564) 给出尺寸映射。

| 实际格式 | 每路权重 | 24 路合计 | 36 路合计 |
| --- | ---: | ---: | ---: |
| `"3"`，1280 × 720 | 2 | 48 | 72 |
| `"4"`，1920 × 1080 | 4 | 96 | 144 |
| `"5"`，2560 × 1440 | 8 | 192 | 288 |

这些数值仅用于解释信令判断。实际接通格式、其他视频业务和并发顺序都会影响计数。代码没有先把下一路权重加上再判断，不能直接除以权重宣布最大路数。模拟器绕过这项业务判断。源码分支的 `maxHardwareDecodeSessions`、插件 `wssflow` 的窗口检查、React 当前四格布局，也都不能说明免插件可稳定播放多少路。24 路和 36 路均未在目标环境验收。

## 三、监控、视频电话、会议反复开停

2026-12-17 在同机 Chrome 156.0.8078.81 和 Playwright Firefox 162.0 无头浏览器分别运行 `test:calls`。初测每个浏览器两组，每组两轮，每轮按监控、视频电话、会议的顺序运行。第一轮正常出图后挂断，第二轮在 3003 处理器已启动、播放器尚未登记时请求本地释放。正常组使用模拟 H.264 下行，提前释放组不喂视频包。电话和会议使用原无设备静默采集分支，未调用物理摄像头或麦克风。

下表为首次本地释放后、测试补充清理前的专用 Worker 数量，顺序为监控 / 视频电话 / 会议。每组 6 次，仅用于复现时序。原版在播放器挂载后再观察约 250 ms，实验组还会轮询等待线程退出。

| 浏览器 | 原版出图后 | 原版提前释放 | 实验出图后 | 实验提前释放 |
| --- | --- | --- | --- | --- |
| Chrome 156 | 0 / 0 / 0 | 2 / 2 / 2 | 0 / 0 / 0 | 0 / 0 / 0 |
| Firefox 162 | 0 / 0 / 0 | 2 / 2 / 2 | 0 / 0 / 0 | 0 / 0 / 0 |

原版 [buildWebsocketCon](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L5324) 先创建 RTP 和解码线程。[异步处理器](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L3176) 等容器、采集和解码探测完成后才写入 `_mediaWssMap`。[closeMspPlayerAndDom](../ICP-React/vendor/sdk/js/huaweiSDK/ICPSDK_ALL.js#L6112) 查不到记录时会直接返回。原版组需要测试额外调用一次本地清理，才能避免残留干扰下一轮。

[installOpeningRelease](../ICP-React/src/runtime/media/opening-release.ts) 仅在隔离测试文档的当前实例上临时记录提前释放意图，等原处理器完成、下一次事件循环检查同一代连接后再调用原本地释放方法。实验没有调用第二次服务器挂断。**已复现一次释放可能错过播放器登记的时序，尚未证明它是用户现场浏览器崩溃的根因。**

观察 `dist/reports/calls-{chromium,firefox}[-guard].json` 中的 `rows[].remaining` 和 `afterRequest`，不能只看最终的 `closed`。每组收尾后 6 个播放器已停止，4 个静默采集器已停止，计数内的 7 个音频上下文均已关闭，页面跟踪的循环定时器为 0。包含预热在内每组 14 个专用 Worker 均已结束。模拟器壳线程的 Blob URL 在两组中均由测试主动撤销。

### 待绘帧与建链保护的独立验证

Firefox 原版 1080p 四路停流后 3 秒，线程为 0，收到 1828 张 VideoFrame，显式关闭 1827 张，保留失败报告 `ladder-firefox-1080.json`。只用外层建链保护复测时，第 7 轮视频电话出图后挂断也出现 1 张差值，已保留含前 19 次成功记录的 `calls-firefox-opening-only-incomplete.json` 和同名轨迹压缩包。后续失败会另记当轮快照。该现象不能用来推定全部浏览器内存泄漏或崩溃来源。

[固定帧时序测试](../ICP-React/tests/e2e/media-flow.spec.ts)在第一个 115 入队与绘制之间停止。两浏览器原版均收到 1、绘制 0、关闭 0，[待绘帧保护](../ICP-React/src/runtime/media/frame-owner.ts)均收到 1、绘制 0、关闭 1，线程均归零。见 `pending-{chromium,firefox}[-guard].json`。多消费者与异常时的句柄关闭另用单测核对。

[受控样本](../ICP-React/tests/e2e/media-fixture.ts)在原异步处理器内部增加连接身份检查，暂停静默采集启动后的解码探测。两款浏览器都通过断链、同号重开后旧探测返回和旧错误与关闭事件迟到、合成 `pagehide` 的用例。60 秒观察从明确请求本地关闭开始，重复点击不续期。初始化异常、一直不返回、返回空播放器、延迟打开和数字与字符串通话号分离用[可控时钟单测](../ICP-React/tests/unit/opening-release.test.ts)验证。真实设备授权、远端重连及上级验收尚缺。

### 8 轮交替开停

同机两种浏览器各跑原版和组合保护两组，每组 8 轮共 24 次，合计 96 次。视频电话与会议另覆盖 3006 无 opt 分支。原版每个浏览器 12 次正常关闭无线程残留，12 次提前关闭均剩 2 个专用 Worker，各需额外清理一次。组合组同时使用建链观察、异步检查和待绘帧保护，全部首次释放后归零。每组最终停止 24 个播放器、16 个静默采集器、25 个音频上下文和含预热的 50 个专用线程，循环定时器为 0。

| 浏览器与路径 | 本地释放次数，含兜底 | 接收 / 显式关闭帧 | 各轮结束 Chrome 私有提交 MiB |
| --- | ---: | --- | --- |
| Chrome 原版 | 36 | 374 / 374 | 1669、1265、1602、1298、1602、1315、1609、1349 |
| Chrome 组合 | 24 | 356 / 356 | 1497、1300、1651、1321、1633、1290、1578、1350 |
| Firefox 原版 | 36 | 441 / 441 | — |
| Firefox 组合 | 24 | 419 / 419 | — |

奇数轮实际喂流，偶数轮不喂流，不能将锯齿波动解释为泄漏或优化收益。计数口径只覆盖本机测试文档和专用线程，未检查所有浏览器内部资源。

### 12 轮交替开停及尾部复核

同机同浏览器，组合保护组各 12 轮，合成 1080p25 H.264、4 Mbps，静默采集。每轮依次监控、视频电话、会议，奇数轮出图后停止，偶数轮在登记前提前关闭，交替覆盖 3003 和 3006。每浏览器 36 次，18 次提前结束，常规兜底前均无剩余专用 Worker。每浏览器播放器 36/36、采集器 24/24，含预热的线程 74/74、音频 37/37、临时 URL 37/37，周期定时器和真实采集请求均为零。Chrome 接收与关闭各 564 张，Firefox 各 640 张。最后 3、10、20、30、60 秒复核未重新创建资源。Chrome 起始、末轮结束及各次复核私有提交量 / 工作集为 1523/822、1395/998、1139/936、1131/920、1112/898、1113/899、1113/897 MiB。

两浏览器另测断线、同号重开和换页。受控单测中第一路 stop 抛错曾导致下一路采集器 stop 被调用零次。现撤销时先还原自己装入的入口，逐路回收后再抛首个异常。不代表抛错的采集器内部已正常停止。原 SDK 与线上行为未改变。

### 标签隐藏时停止离线预览

在 Chrome 156 和 Firefox 162 各对四路离线 H.264 校准源循环隐藏/恢复 5 次。隐藏即同步 close 四个 VideoEncoder 和 VideoDecoder，并把四块画布宽高清零。每次前台恢复重新创建四对实例，从关键帧开始。五轮各保留 4 个编码器和 4 个解码器，累计创建计数从 8 增为 48。全部释放后再恢复页面也没有新建实例。测试中监控会话与挂载点保持稳定，没有再次发送监控请求。实测通过合成可见性事件，不代表真实浏览器标签节流行为已联调。

### 离线调度表单

2026-12-18，Chrome 与 Firefox 各通过 25 项工作台回归。新增语音点呼、加入组呼、发送短信的快捷操作，测试覆盖前导零、三条 voiceNotify、错误组号、moduleNotify、手工 JSON 和快捷输入独立、两次连续发送只生成一次请求和 msNotify、375 像素宽布局与原监控挂载点。对照锁定 Worker 看到短信间隔必须大于 1000 ms，拒绝同样更新时间。原 SDK 对正文逐 UTF-16 码元调用 encodeURI，转义后长度大于 1 计 3。离线表单遇到代理码元提示不支持，防止共享线程抛错。这些界面校验仅用于本地回放，未模拟完整通话状态或真实送达。

### 非插件 PCM 队列候选

静态检查锁定多窗口免插件文件：Worker 的 `handleAudioData` 会把 PCM 与第三个整数一同发出，页面再把它命名为 `pts` 并传给播放器。Chromium 与 Firefox 已用当前锁定的 Worker/WASM 接收本地合成 PCMU 包，第三字段都等于测试 `cid`，不等于包的 RTP 时间戳，PCM 输出 320 字节。可读的 `web_player_wasm.cpp` 也把 `cid` 放在该回调位置；锁定二进制与相邻播放器目录文件哈希匹配，而其 `decoder.cpp` 使用不同的视频回调声明，最终构建来源仍未完全闭合。动态探针验证的是当前锁定哈希组合。相邻源码给压缩包设置的内部 `pts` 是否进入部署二进制仍待确认。现有队列用新 Float32Array 复制拼接历史样本，且没有固定深度上限。页面每 20 ms 定时取出 40 ms PCM 并连续安排 Web Audio BufferSource。主线程忙时积压多久、设备播放延迟多少，仍待实测。上述静态路径为优先排查项，不是 1 至 2 秒实测根因。

新增的 [PcmRingBuffer](../ICP-React/src/runtime/media/pcm-ring-buffer.ts) 是免插件新运行时的内部候选接口，按样率、声道数和最大毫秒数分配定长空间，环形覆盖最旧音频并提供队列时间及可选媒体时间戳。现有合成用例模拟两秒持续输入且消费者停顿，仅保留测试指定的 120 ms；另验证重叠和迟到数据。配套 [MediaTimestampUnwrapper](../ICP-React/src/runtime/media/media-timestamp.ts) 通过显式时钟频率测试 32 位回绕和迟到值锚点保护，未连接到旧回调第三字段。[PcmAudioScheduler](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts) 使用假 Web Audio 节点测试 PCM 队列与排程窗口分开限流、声道转换、播放节点结束断连和销毁。测试配置中的频率、队列时长、块长与排程提前量不是业务默认值。候选没有接入 `MspPlayer`、AudioContext 或旧 Worker，不能据此宣称呼叫延迟改善。后续需闭合锁定 WASM 的构建来源并验证有效时钟，再采真实音频对比。

### 2026-12-18 本轮回归补充

`npm run check` 通过，包含 15 个测试文件、81 项单元测试、类型检查、Lint、格式检查和运行材料校验。`npm run build` 与 `npm run verify:demo` 均通过，生成 3 个页面和 70 个锁定运行文件，整站 80 个文件与构建回执一致。`npm run test:e2e` 在本机 Chromium 159 通过 26 项，包含登录握手、双标签、免插件电话会议提前释放、快捷业务和四路后台释放。

`npm run test:firefox` 在 Firefox 162 通过相同 26 项，四路页面隐藏/恢复后编解码器与画布资源按预期回收。另以 `ICP_BROWSER=firefox npm run test:media` 跑完 4 种锁定媒体链组合，覆盖直连、打包 WebCodecs、打包 WASM 和打包双路。均有模拟输出，停止后专用 Worker 为零。此处不含真实 MSP 或真实码流。

`ICP_MEDIA_CYCLES=12 npm run test:cycles` 在同一 Chromium 页面完成 12 轮原打包媒体链开停。每轮停止后 Worker 数均为 0。该报告在每轮显式请求 V8 回收后读取约 20.7 至 21.0 MB JS Heap，不能代表 GPU、WASM 线性内存或浏览器全进程。

`ICP_STABLE_STREAMS=4`、`ICP_STABLE_SECONDS=180`、`ICP_COOL_SECONDS=60` 的 Chromium 长稳测试使用 H.264 1920 × 1080、25 fps、4 Mbps、无音频的本地合成源。测试机器为 Windows 10.0.26200 x64、Intel Core i7-7700K，Chromium 159.0.8154.59。播放阶段有 8 个专用 Worker，180 秒内收到并关闭 10,210 帧，绘制 10,205 帧。测试 Chromium 进程工作集由启动前 433 MiB 升至采样峰值 1,326 MiB，停止即刻为 924 MiB，停流 60 秒后为 795 MiB。进程私有字节合计由启动前 227 MiB 升至采样峰值 4,129 MiB，停止即刻为 1,684 MiB，停流 60 秒后为 1,230 MiB。JS Heap 从 4.3 MiB 增至约 22.1 MiB，Backing Storage 约 57.9 MiB。停流后 Worker 为 0，所有收到的帧均已关闭，绘制计数保持 10,205。工作集和私有字节都没有回到初值，单次测试不能区分浏览器缓存、图形/解码内存池与累积泄漏，也不能代表真机崩溃风险。报告保存在本机忽略目录 `ICP-React/dist/reports/stability-webcodecs-4-180.json`。

`ICP_BROWSER=firefox`、`ICP_CALL_ROUNDS=6`、`ICP_CALL_COOL_SECONDS=30` 的 Firefox 162 循环回归，每组依次覆盖监控、视频电话和会议共 18 次，两组各有 9 次建链中提前挂断。原版首次本地释放后的 9 次提前关闭均观察到 2 个 Worker，完成测试兜底后资源归零。仅用于隔离验证的组合保护组 9 次均在首次释放后归零，正常出图停止也归零。每组播放器 38/38、采集器 12/12 完成关闭，30 秒尾部没有资源重建。该组使用模拟下行与静默采集，不代表现场网络或设备。

本轮另运行 `npm run verify:original`，仍在只读还原树的 `JS_DEV/Multi-Window/html/css/main.css` 首处差异退出。该差异已在[上游对照](upstream-sync.md)记录；此命令不能报告整树一致。改动范围没有写入 `eSDK_JS/`。

### 2026-12-18 免插件音频回调复核与调度候选

按锁定 Worker、页面处理器和 C++ 解码源码继续追踪 PCM 第三个参数。为解决源码版本映射差异，新增浏览器探针直接加载锁定 Worker 与 WASM，初始化解码器后送入本地合成 PCMU RTP 包并记录首个 PCM 回调。Chromium 159 与 Firefox 162 都返回 `callbackValue=1784007422`，等于输入 `cid`，而输入 RTP 时间戳为 `0x01020304`；输出 PCM 为 320 字节。三份文件摘要为 Worker `e031ddeb72eb5dd49e2678e56dfcf501793c63f3be81d0688d523cbf4d44f0ee`、WASM glue `3fba2762aad8018f46152800578faf8fb84d49adbb45b5c324b7bcbb9097cf1e`、二进制 `fbbbb9ed0e3b33058cec7ecb376dcab6b50fe3dbdf6f9ee20bb2020497630ae7`。这确认当前锁定组合下第三字段是 `cid`，候选 `MediaTimestampUnwrapper` 不会接收它。

相邻源码对 RTP 时间戳的处理还需核对已部署二进制。该源文件把网络序 32 位时间戳以 `htons` 处理，再以 90 kHz 换算至 8 kHz 样率并先截成毫秒。这是潜在字节序和时基问题线索，但不能推定已锁定 `sdk.wasm` 采用了同一内部实现，也不代表真实流时钟。本轮探针没有改只读源码、锁定 WASM、RTP 格式、服务器数据或回调语义，也没有把该线索认定为语音延迟根因。

新增 [PcmAudioScheduler](../ICP-React/src/runtime/media/pcm-audio-scheduler.ts)，以显式配置串接定长 `PcmRingBuffer` 和由上层拥有的 `AudioContext`。候选只在调用方调度时最多创建一个完整播放块，将最大预排时长按“当前时刻到新块结束点”计算，过超前时保留 PCM 在有界环中。它追踪 `AudioBufferSourceNode`，结束后断开，销毁时清队列、停止并断开活动节点，但不关闭共享 `AudioContext`。没有已验证的媒体时间戳时，不传 `timestampUs`。六项假 Web Audio 节点单测覆盖排程上限、队列容量、立体声样本、结束回收、异常处理和销毁行为。按上游 350 ms 总预算补测，8 kHz 单声道、提前 50 ms、块长 40 ms，已预排至 130 ms 后再次突发，环内仅留 1,760 帧即 220 ms，2 ms 淡入不修改输入数组。复用的增益和分析节点交由播放器释放。

本轮 `npm run check` 通过，16 个测试文件、87 项单元测试、类型检查、Lint、格式和运行材料校验均通过。`npm run build` 与 `npm run verify:demo` 通过，3 个页面、70 个锁定运行文件及共 80 个站点文件校验通过。此次候选不在 Demo 实际媒体路径中，也未接真实 `AudioContext`、`MspPlayer`、Worker、MSP 或真实通话，因此没有浏览器设备延迟、回声、音画同步或性能改善的实测结论。测试使用的 1 kHz、40 ms 块、10 ms 起播延迟、50 ms 排程范围与 120 ms 缓冲仅为合成参数。

Chromium 159 与 Firefox 162 的 `npm run test:media` 各 5/5 项通过，包括四种原媒体链短测与锁定 WASM 音频回调探针。探针实际解码本地合成 PCMU，不创建 `AudioContext`，不连接 MSP 或真实设备；只确认当前锁定组合中回调第三字段等于 `cid`。更换 Worker 或 WASM 后应重新运行。

### 2026-12-19 协议静态检查

`npm run check` 通过，17 个文件、91 项单元与契约测试，运行材料 91 个。新增 `verify:protocol` 核对三套 SDK 的版本、15 份消息表及主要收发分支。[反例](../ICP-React/tests/unit/media-protocol.test.ts)在内存中试验混用入口、重复属性、同值字符串、误改编号、未知消息、删除分支和用注释冒充发送，均按预期拒绝。核对结果见[构建规范](build-contract.md)。未更改 vendor 或运行锁。

### 2026-12-19 播放器积压与 WASM 地址复现

Windows 10.0.26200、i7-7700K、Chromium 159.0.8154.108 和 Firefox 162.0 无头浏览器。执行 `npm run test:audio` 各 4 项通过。按原 ESM 动态加载并预热 WASM，在 [exerciseAudio](../ICP-React/tests/e2e/audio-playback.ts) 中分别给页面 `play` 和解码 Worker 喂入 0/8 两种合成 G.711 包。每包 160 个 8 kHz 单声道采样，稳态 20 包按约 20 ms 间隔发送，随后连续送入 100 包模拟 2 秒积压。约 200 ms 后暂停，暂停、恢复和切换默认扬声器各送 2 包。每种组合每组一次，下面是本轮四种输入组合的范围，单位 ms。时钟粒度、Worker 交付、定时器和机器负载均会带来波动。

| 浏览器与路径 | 稳态待播峰值 | 突发后合计待播 | 约 200 ms 后 | 已排程峰值 |
| --- | --- | --- | --- | --- |
| Chromium 原播放器 | 70～102 | 2050～2090 | 1826～1882 | 354～410 |
| Chromium 限制排程 | 94～114 | 334～350 | 126～142 | 130 |
| Firefox 原播放器 | 94～122 | 2050～2082 | 1842～1890 | 490～554 |
| Firefox 限制排程 | 90～106 | 334～350 | 142～158 | 130 |

四种组合每组每路 126 次播放器媒体回调、124 次本地 feed，暂停的 2 个包仍可透传。核对每个采样、顺序、长度和通道无异常，Worker 路另核对 126 次 114 的 `cid`、`pts` 和 PCM 格式。候选稳态没有丢弃，突发后每路只在本地播放侧舍弃 13,600～13,728 个旧采样，约 1.70～1.72 秒，这段不会全部听到。切设备前每路 18 个已启动节点均调用断开，两个上下文先后关闭，切换和挂断后候选活动节点、待播量、Worker 均归零。设备增益为零，没有测真实回声、设备输出、采集、信令或音画同步，也未跑真实上级事件路由。结果只证明播放队列可积压且可限制，不能把 350 ms 当作现场端到端延迟。

另用同一真实播放器单独对照内联 WASM。原流式实例化收到长度 16,181,489 的 data URL，在第一次纯音频同步 PCM 回调中只读取一次 `Error.stack`。Chromium 和 Firefox 的栈分别为 16,182,068 和 16,182,113 个字符，均含 WASM 内联地址。改用原缓冲实例化分支后分别为 599 和 716 个字符，均无该前缀，126 次回调校验相同。没有测持有多条日志时的进程内存，不按字符数估算实际内存或认定崩溃根因。详见[视频笔记](video-monitor.md)和本机 `dist/reports/wasm-url-*.json`。

`npm run check` 通过，18 个文件、95 项单元与契约测试。独立 `build:media` 与 `verify:media` 通过。本批候选播放器摘要为 `2a3f20806005f48992fc22f7bbc6f7ab0f2619be652265f9c9971fd451ff51f0`，16,401,210 字节。两浏览器 `test:candidate` 各通过 5 项，实测子路径响应、更换扬声器、无测试钩子的 PCM 排程与释放，另以 1080p25 H.264、4 Mbps、无音频各跑 6 秒单路 WebCodecs、单路 WASM 和双路 WebCodecs，有画面且停流后 Worker 归零。独立 UMP、原 SDK 与 Worker 保持原摘要。命令和回退见[构建规范](build-contract.md)。

### 2026-12-19 停止确认与四路反复播放

Windows 10.0.26200 x64、i7-7700K、Chromium 159.0.8154.108 与 Firefox 162.0，无头浏览器、原模拟器生成 H.264 1080p25、4 Mbps。用 `npm run test:stop` 在单页依次 WebCodecs、WASM、WebCodecs、WASM，每次各一只 RTP 和解码 Worker。两组都归还待绘帧，都移除模拟器在 SDK 释放之后额外执行的两次 terminate。测试页用共享内存记录**页面投递、Worker 进入、清理分支到达末尾**，即使线程退出也能读到计数。结果依赖调度，下表为首次完整对照的分支末尾计数与投递数。

| 浏览器 | 发 101 后立即终止 | 有界等待本路确认 | 页面签收并关闭的 115 帧，立即 / 确认 |
| --- | --- | --- | --- |
| Chromium | RTP 4/4，解码 4/4 | RTP 4/4，解码 4/4 | 60/60、65/65 |
| Firefox | RTP 0/4，解码 0/4 | RTP 4/4，解码 4/4 | 66/66、72/72 |

诊断早期在 Firefox 复现过建链后很快终止时浏览器仍列出解码线程。部分尝试在监听端口、等待初始化或调整终止时刻后仍失败。本机留有 `stop-firefox-early-*` 的中间报告。最后的组合把明确要求提前挂断且未发送初始化的解码 Worker 单独处理，保留 101、跳过初始化、沿用立即终止，不计入确认数。正常初始化线程用独占端口确认。端口传输的是本地回收结果，未修改 `event.data` 里的 101、服务器协议、错误码或原业务回调。

同机 Chromium 另跑 `test:stability`。每组独立启动一次，在各自同一文档进行 4 轮，每轮所有 4 路出图后再播 45 秒，停流后观察 30 秒，不强制 GC。两组均用待绘帧保护、原模拟时基、原 WASM 和播放器、无音频视频源，模拟器的独占 Blob 由测试在终止时撤销。依次运行 guard、confirmed，间隔约 15 秒采样。两组分开统计，每行单位 MiB，四个值按轮次排列。

| 条件 | 进程私有提交采样峰值 | 停流 30 秒私有提交 | 停流 30 秒工作集 | 累计收帧 / 关闭 / 绘制 |
| --- | --- | --- | --- | --- |
| guard 立即终止 | 3905、3874、3972、3987 | 1168、1137、1174、1228 | 689、708、706、727 | 13177 / 13177 / 13143 |
| confirmed 确认后终止 | 3908、3906、3904、3924 | 997、1137、1072、1157 | 676、705、734、726 | 12105 / 12105 / 12052 |

两组均累计投递 32 次 101，32 只专用线程退出，16 个 AudioContext 关闭，16 个模拟 URL 撤销。每轮冷却时页面周期定时器为 0，绘制不再增加。确认组每轮 8 只都返回成功。主页面 JS 堆停流后约 21～22 MiB，外部存储约 58 MiB。私有提交高于冷启动的 221、222 MiB，逐轮有升有降。两组均出现超过 500 ms 的绘制间隔。顺序、页面生成测试源、浏览器内存池、各轮实际送入量与本机并行开发负载均可影响测量，不能据此判定泄漏、帧率改善或排除现场崩溃。报告在 `dist/reports/stability-webcodecs-4-45-*-r4-cool30.json`。

### 2026-12-19 组合候选的浏览器回归

独立清单 `media-506048bded0c5d8fd8ce` 仅覆盖多窗口页面、播放器和两只媒体线程。常规预览及独立 UMP 保持原件，整站 80 项通过。执行 `npm run check` 通过 20 个文件共 104 项测试、91 项输入和三套组合的 15 份消息表。组合由 `build:bridge` 生成，`verify:bridge` 复算，浏览器 `test:bridge` 在子路径直接加载这组文件。原模拟器仍在本地提供合成下行与静默采集，未改业务文件、未注入测试版停止函数、未使用真实设备。

同机设 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`，每个浏览器依次执行监控、视频电话和会议共 24 次，交替在出图后与建链中释放，覆盖 3003 和 3006。Chromium 与 Firefox 分别收到并关闭 384/384、460/460 张 115 帧。每浏览器共 24 个播放器、16 个静默采集器，含预热 25 个音频上下文、50 个线程和 25 个模拟壳 URL，全部配对回收。每个线程仅发出一次 `{type:101}`。38 个已启动的线程各自确认成功，12 个提前挂断的解码线程在初始化前直接结束。各路第一次主动释放后线程归零。3、10、20 和 30 秒复核均无新增帧和资源。报告为 `calls-*-bridge-rounds8-cool30.json`。

Firefox 首次同号重开检查在新播放器挂载后读到 3 个线程，旧测试立即要求总数为 2 而失败，保留 `bridge-firefox-reuse-01.zip`。这个瞬时总数无法证明是哪一只线程在退出。现按 Worker 实例核对两只旧线程都消失、新 RTP 与解码线程均存活、旧事件未关闭新播放器，再释放新路并检查 101、确认及音频关闭。Firefox 独立重复三次通过。另存 `reuse-*-bridge.json`，其中 `overlapping` 是重放旧事件后仍可见的旧角色，`elapsedMs` 是重开到测试完成观察的时间，含浏览器调度与测试轮询，不当作精确退出延迟。

复核时两浏览器 `test:bridge` 各 8 项、`test:stop` 各 3 项、`test:bridge-ui` 各 26 项通过。第二次 Firefox 立即终止组有一只解码线程进入了停止分支，仍没有到达末尾。确认组 8 只均完成。初次进度报告另存 `stop-*-initial.json`。UI 回归覆盖工作台、多标签与插件模拟端口，不包含正式上级应用或真机 MSP。

## 四、交接时的验证范围

2026-12-19 再次同步后的还原索引有 15 个文件差异，未改变校验锁或发布产物。详情见[上游对照](upstream-sync.md)和[评估复核](refactor-review.md)。下表保留历次验证时的实际结果。

| 验证 | 结果 |
| --- | --- |
| 2026-12-17 同步后 `npm run check`、`build`、`verify:demo` | 通过。12 组 61 项单元与契约测试，91 个工程输入，构建 3 页和 70 个锁定文件，整站 80 个文件 |
| 同步后 `verify:original` | 未通过。上游修改了还原工程的 9 个文件，首处为旧页面 main.css。另按索引逐个核对 1392 个文件，差异范围与[上游清单](upstream-sync.md)一致。同步前曾通过整树及 100 项入口样本检查 |
| 同步后 `test:e2e`、`test:firefox` | Chrome 与 Firefox 打包站点各 24 项通过。含轮巡两轮实际像素检查、切换面板、普通监控隔离、手机端提前停止、电话和会议断流与重开。16 路错峰用可控时钟验证，未做 16 路真机轮巡。同步前 Chrome 开发站点 22 项通过 |
| 2026-12-17 `test:media` | Chrome 和 Firefox 各 4 项原媒体短测通过。直连、打包 WebCodecs、打包 WASM 和打包双路均有输出并停止。隔离实验另测 |
| 2026-12-17 `npm run test:calls` | 两个浏览器分别完成两个待绘帧用例、原版和组合保护各 8 轮开停、异步中断与复用。Firefox 仅建链保护时的失败轨迹单独保存 |
| 2026-12-17 `npm run test:ladder` | 各档以第二节记录为准。原版 Firefox 1080p 四路出现停流失败，隔离的两帧和三帧发送窗口均出现九路确认超时。已分别保留结果，未采用这些设置 |
| `npm run report:api` 对应的静态盘点 | 三套页端各识别 262 个挂载原型方法，207 个有样例，另 55 个含内部辅助方法。按各自挂载名和行号生成 `api-coverage.json`，不能直接视为上级业务接口清单 |

在 `ICP-React/` 内完成 `npm run build` 后，按需运行 `npm run test:e2e`、`npm run test:firefox`。媒体短测使用 `npm run test:media`，Firefox 需要单独在 PowerShell 设置 `$env:ICP_BROWSER = 'firefox'`，结束后恢复浏览器选择。当前机器在项目的 `.cache/browsers/` 安装了 Playwright 配套 Firefox。新环境如缺少该浏览器，可在工程目录执行 `npx playwright install firefox`。

长测可设置 `ICP_STABLE_MODE` 为 `webcodecs` 或 `wasm`，`ICP_STABLE_STREAMS` 为 1、2 或 4，`ICP_STABLE_SECONDS` 和 `ICP_COOL_SECONDS` 默认为 180 和 30。限单路 WASM 的 `ICP_WASM_DELIVERY` 可选 `original`、`copy` 和 `transfer`。设置后运行 `npm run test:stability`。Firefox 仅记录页面和线程计数，无法读取 Chromium 调试协议的堆和进程数据。`test:cycles` 仍限 Chromium。不要并发运行占用同一报告目录的浏览器套件。

反复开停另设 `ICP_STABLE_ROUNDS` 为 1～12、`ICP_STABLE_STOP` 为 `original`、`guard` 或 `confirmed`。默认单轮原版。新长测从本轮出图样本开始按单调时钟计时，避免重开时沿用模拟器还没刷新的上一轮秒数。旧结果从页面计时开始，两种统计范围不能直接相减。

## 2026-12-19 四路合成源时钟与绘制停顿

Windows 10.0.26200 x64，i7-7700K，16 GiB，Chromium 159.0.8154.108、Firefox 162.0 无头。锁定 .090 多窗口打包链，四路 1920 × 1080 H.264 标称 25 fps、4 Mbps，无音频，WebCodecs 实际硬件加速未知。两组均启用帧归还、停止确认和相同观察点。每组独立文档，一次稳态 45 秒、自然停流 10 秒。浏览器顺序分别为原时钟后校时、校时后原时钟。各次独立生成合成视频，循环 50 帧。所有组 8 只专用线程确认后退出。

| 浏览器与送包时钟 | 每路送入 / 到页 / 绘制 fps | 单次同步渲染 ms | 最长绘制间隔 ms | ≥500 ms 单路合计 / 全路同时 | 解码入口跳过帧尾 | 到页且关闭 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 原时钟 | 19.66 / 18.05 / 18.05 | 0.35 | 2507 | 12 / 0 | 289 | 3419 |
| Chromium 校时 | 24.99 / 25.01 / 25.01 | 0.39 | 231 | 0 / 0 | 0 | 4718 |
| Firefox 原时钟 | 18.11 / 15.41 / 14.37 | 14.49 | 1037 | 27 / 6 | 497 | 2891 |
| Firefox 校时 | 24.86 / 25.14 / 17.57 | 13.60 | 161 | 0 / 0 | 0 | 4668 |

帧率、同步段和入口跳过量取各自稳态区间。绘制间隔含首绘之后的预热，关闭数含停流。不同采样边界和在途帧会让接收速率略高于输入。原时钟下各次长间隔内最长送包静默仅 58 和 86 ms。排水阶段与解码队列保护跳过均为 0。校正模拟器的累积漂移后两组均未重现长停顿。Firefox 仍有到页未绘制的帧，播放器同步段包括浏览器内部等待，不能推定 GPU 耗时。合成源结果不能推断真实网络负载或取消生产入口保护。

复测时设置 `ICP_STABLE_STREAMS=4`、`ICP_STABLE_STOP=confirmed`、`ICP_STABLE_SECONDS=45`、`ICP_COOL_SECONDS=10`，分别用 `ICP_STABLE_CLOCK=original` 和 `aligned` 运行 `npm run test:stability`，看 `dist/reports/stability-*-clock-*.json` 的 `continuity`。默认 `off` 不加观察点。在常规、校时、组合加校时三种预览上另核对子路径 GET、HEAD、内容摘要和脚本类型。校时参数只影响本机内存响应，去掉 `--aligned` 恢复原校验文件。

### 四轮延长观察

同机 Chromium 再以 `aligned`、`confirmed`、`ICP_STABLE_ROUNDS=4` 运行，单轮 180 秒、停后 60 秒，共用同一文档，约 15 秒采样一次，不强制回收。包含建链约 16.4 分钟，使用校时纯视频与停止保护的测试响应。以下为每轮稳态数据，内存取整个浏览器进程组，不单指 JS 堆。

| 轮次 | 每路绘制 fps | 最长绘制间隔 ms | 累计收帧并归还 | 停后工作集 MiB | 停后私有提交 MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 25.00 | 190 | 18228 | 759 | 1233 |
| 2 | 25.03 | 272 | 36404 | 776 | 1102 |
| 3 | 25.01 | 179 | 54585 | 771 | 1234 |
| 4 | 25.03 | 233 | 72758 | 777 | 1261 |

冷启动工作集 430 MiB，私有提交 225 MiB，播放期间私有提交采样峰值 4153 MiB。累计绘制 72679 张，收到并关闭 72758 张，32 只线程确认退出。各轮停后周期计时器归零，入口、排水和队列保护未跳帧，没有单路绘制间隔达到 500 ms。私有提交没有回到冷启动值。该观察不能排除长时间泄漏，也不能确认为现场崩溃根因。

### 绘制分段与移到解码线程的反例

同机四路校时 WebCodecs，每组稳态 30 秒、停后 5 秒。用 `ICP_STABLE_CLOCK=aligned`、`ICP_STABLE_STOP=confirmed`、`ICP_STABLE_DRAW` 分别设为下表条件。Firefox 先跑 staged、opaque、direct，Chromium 逆序，随后分别跑 worker。每组只跑一次，机器负载和浏览器异步合成可能影响结果。两段为页面同步 `drawImage` 返回时间的均值，每次渲染以毫秒计。direct 只有一步。原图、队列水位、分辨率及平滑选项保持一致。

| 条件 | Chromium 每路 fps | Chromium 原尺寸 / 缩放 ms | Firefox 每路 fps | Firefox 原尺寸 / 缩放 ms |
| --- | ---: | --- | ---: | --- |
| staged 原分支 | 24.98 | 0.262 / 0.018 | 17.45 | 12.642 / 0.919 |
| opaque 中间画布关闭透明 | 25.21 | 0.272 / 0.020 | 17.15 | 12.827 / 0.940 |
| direct 直接缩放 | 25.01 | 单次 0.245 | 23.65 | 单次 9.614 |
| worker 离屏画布后交付新帧 | 25.00 | 0.205 / 0.015 | 16.83 | 6.688 / 2.118 |

[离屏实验](../ICP-React/tests/e2e/worker-surface.ts)用现有解码线程先做原尺寸转换再生成新帧，沿原 115 交给页面。另执行 `npm run test:compare -- --grep '离屏转换同帧'`，每浏览器前 5 对 480 × 270 合成缩略图 RGB 差为零，尺寸、时间戳与持续时间一致。Chromium 从 NV12 变为 RGBA，Firefox 从 BGRX 变为 BGRA，不能证明所有格式和截图一致。

Chromium 每路线程额外消耗平均 0.24～0.29 ms，吞吐无明显收益。**Firefox 的 worker 组失败。** 各路平均 41.02～42.55 ms，队列峰值 51，队列保护跳过 929 张，解码提交到输出回调平均约 2 秒。停止时 4 只线程确认，4 只超时被终止，页面已收 2174 张全部关闭。保留本机失败轨迹，不延长 500 ms 兜底来换通过。此路径可能同时阻塞下行音频。普通、播放器和组合候选均不纳入这项变换。direct 曾改变 Chromium 的同帧像素，仍保留原缩放路径。

### 2026-12-19 先到语音、直接转移和建链中断

`test:audio` 的[首句对照与上游判断](upstream-sync.md#2026-12-19-提前直送音频的隔离复核)覆盖 0、8、114、首次建链和同号换解码器。提前直送会在未初始化时丢失先到 10 包，就绪分派的实验会改变通知时机。两者都没并入组合。

Firefox 最初的转移组合 `media-8a844496feee90e6f3ab` 在会议等待能力探测时断开，首次完整测试有 1 项失败。加上只在失败后运行的诊断再跑，5 次中出现断开和离页各一次失败。两次均已发出全部 101、收到全部确认、调用全部 terminate，9 秒后浏览器仍列出一只旧解码线程，在 500 ms 内没有响应独立求值。此时尚未发出解码初始化和传输 112/114，不能把原因归到传输列表或认定系统线程仍在运行。轨迹和计数留在本地 `firefox-transfer-reuse-first`、`firefox-reuse-repro-*` 和 `exit-firefox-*.json`。

[取消建链](../ICP-React/src/runtime/media/opening-release.ts)现在覆盖未登记的断线、同号覆盖、换页与创建失败。原 onclose 可能当场回收连接，调用它之前必须标记未启动。只对未发 1 或 2 的解码器保留 101 和立即终止，RTP 与已经启动的解码器仍等独占确认。两份清单更新为 `media-42a5862779271823d269` 和 `media-82b9716dbaee04df6cb4`。Firefox 独立重复 12 次，断线、同号重开、离页均通过。每次含预热共 10 只专用线程，3 只解码器未启动，另外 7 只各自确认。检查新旧 Worker 身份、实际投递的初始化命令及退出，不增加超时。

两份新清单用实际 HTTP 响应再测单路 1080p25 H.264、4 Mbps、WASM、无声，环境同上。原时钟各 5 秒，按默认组合、转移组合顺序，分别测 Chromium 与 Firefox。均值是 `postMessage` 同步返回时间，计时从收到首帧后开始。最后一列含预热与停止前的额外帧。

| 组合 | 采样发送 / 发送后脱离 | 每帧发送 ms | 送入 / 收到 fps | 全程 112 / 130 |
| --- | ---: | ---: | ---: | ---: |
| Chromium 默认 | 111 / 0 | 0.7613 | 22.12 / 22.12 | 129 / 129 |
| Chromium 转移 | 109 / 109 | 0.0404 | 21.75 / 21.75 | 129 / 129 |
| Firefox 默认 | 124 / 0 | 0.8871 | 24.67 / 24.47 | 148 / 148 |
| Firefox 转移 | 125 / 125 | 0.0320 | 24.45 / 24.65 | 147 / 147 |

每份 112 为独占 3,110,400 字节，实际收到的长度和分辨率无异常。另对每个条件的 114 分别送入四批各 32 个 20 ms PCMA 包，包含未请求透传及 dataType 为 0、1、2 的字符串。每批两个页面监听器读同一包，解码器终止后逐样本核对全部副本及字段。仅转移组发送端底层缓冲脱离。两浏览器均通过。送入、接收和渲染是独立采样边界，短测波动大，不能宣称端到端提帧或真机降延迟。

两份清单、两个浏览器各 10 项媒体回归通过。各条件仍按 8 轮、24 次业务、末轮后另观察 30 秒执行。每组含预热各 50 只专用线程退出、25 个音频上下文关闭、16 个静默采集器停止、周期计时器归零，38 只线程确认，12 只未启动解码器直接终止。普通与转移组合分别收帧并归还 Chromium 382、372 张，Firefox 453、438 张，停后无增长。未请求设备。命令为 `npm run test:bridge` 与 `npm run test:bridge -- --transfer`，均设置 `ICP_CALL_ROUNDS=8` 和 `ICP_CALL_COOL_SECONDS=30`。

### 2026-12-19 同页四路校时后两种停流策略

上节的转移组合另用 `npm run test:bridge-ui -- --transfer` 验证 Chromium 与 Firefox 工作台，各 27 项通过。

Chromium 159.0.8154.108 无头，Windows 10.0.26200 x64、i7-7700K、16 GiB。每路 1920 × 1080 H.264、25 fps、约 4 Mbps、无声，WebCodecs，四路合成流采用首次送包校时，默认绘制。每组同页四轮，每轮播放 180 秒，停后自然等待 60 秒。复测用 `npm run test:stability`，设 `ICP_STABLE_STREAMS=4`、`ICP_STABLE_ROUNDS=4`、`ICP_STABLE_SECONDS=180`、`ICP_COOL_SECONDS=60`、`ICP_STABLE_CLOCK=aligned`，切换 `ICP_STABLE_STOP=guard` 或 `confirmed`。两组都归还待绘帧，前者发 101 后立即终止，后者等专用端口确认。这是逐项对照，未启用采集、解码输出转移或离屏转换。

| 观察值 | guard | confirmed |
| --- | ---: | ---: |
| 到页 / 归还 / 绘制 | 72851 / 72851 / 72798 | 72758 / 72758 / 72679 |
| 稳态每路绘制 fps | 25.00～25.02 | 25.00～25.03 |
| 每轮最长绘制间隔 ms | 212 / 146 / 178 / 199 | 190 / 272 / 179 / 233 |
| 启动 / 峰值私有提交 MiB | 226 / 4288 | 225 / 4153 |
| 四轮冷却后私有提交 MiB | 1231 / 1245 / 1248 / 1251 | 1233 / 1102 / 1234 / 1261 |
| 冷却后最大 renderer 私有提交 MiB | 775 / 785 / 789 / 791 | 778 / 786 / 790 / 791 |
| 冷却后 GPU 进程私有提交 MiB | 341 / 342 / 341 / 343 | 341 / 201 / 330 / 355 |
| 关闭专用线程 / 其中收到独立确认 | 32 / 0 | 32 / 32 |

两组均关闭 16 个音频上下文，最后专用线程和周期定时器均为零。页面 JS 堆约 22 MiB，外部存储约 58 MiB。不强制垃圾回收，进程数据为离散采样，部分时段同机有代码检查，未锁定 GPU 后端或系统负载。各策略只有一次完整四轮记录，最后冷却时最大渲染进程占用接近，不能据此证明哪一种更省内存，也不能外推出长时间无泄漏。确认的价值在于知道原清理分支是否完成。

### 2026-12-19 采集挂断和设备切换

[采集复现](../ICP-React/tests/e2e/capture-race.ts)和[合成上行](../ICP-React/tests/e2e/capture-input.ts)都由锁定的多窗口 ESM 导出进入。Chromium 159.0.8154.108 与 Firefox 162 无头，运行 `npm run test:audio -- capture-race.spec.ts` 和 `npm run test:bridge -- --capture capture-race.spec.ts`，每组 3 项通过。每次只在本页屏蔽设备入口，以内存媒体流、延时 Promise、编码器计数替身重放时序。页面网络限制为本机，未请求真实设备。

| 重放时机 | .090 锁定版 | 采集保护 |
| --- | --- | --- |
| 通话中音轨结束，再挂断并重放已排队的 ended | 真实掉线逻辑能启动静默，挂断后仍有 1 个监听，再分配并编码一次 | 掉线仍启动静默，挂断后监听和新增编码均为 0 |
| 录音处理模块在挂断后成功或失败 | 两种情况均再建 1 个上下文 | 均为 0 |
| 旧 WAV 拒绝时已经打开新广播 | 旧节点与处理函数仍在，新广播被关闭并改为零音 | 旧节点及处理函数清空，新源继续持有 |
| 设备枚举中结束，或权限获批前结束 | 仍请求并挂回旧设备，迟到流的两条轨道活跃 | 枚举中结束不再请求，已请求的音视频两轨均结束 |
| 连续换麦克风，第一路最后才返回 | 第一路覆盖第二路 | 第二路保持活跃，迟到的第一路归还 |
| 非 live 轨道等待 300 ms 时挂断 | 再建 1 个录音器和 1 个上下文 | 两者均为 0 |
| 等待设备或等待 WASM 时先停 | 停后再初始化 1 次编码器，重新挂回设备 | 旧请求返回 false，不再初始化或挂流，先到的轨道无需等模块就能结束 |
| 编码模块不可用或挂断后才报告找不到设备 | 返回失败时流仍活跃，另一个场景再发单独视频请求 | 已领到的流结束，已取消的请求不再继续回退 |

每个条件还核对了正常初始化、切换、设备参数与结束时的回调指针注销。440 Hz 内存源通过真实 AudioWorklet 采集，以及让模块拒绝后进入 ScriptProcessor 回退。分别观察到 8000 和 48000 Hz 的上下文，输出均为 8000 Hz 单声道。每块编码输入 160 个 Int16 样本，ssrc 与格式保持不变。逐样本对比完整录音中对应的前缀，差异 0，尾部可读取，释放后无新增包。两种模式都检查了按键音返回值、块编号、时长和分配回收匹配。此处只比较本地处理，未测编码质量、设备驱动延迟或听感。

[声卡契约用例](../ICP-React/tests/unit/device-switch.test.ts)直接在 Node VM 运行原查询和切换函数，按相同顺序执行候选。覆盖数字 0 与字符串 `'0'`、两种 -1、单向及无效设备、枚举途中同号重开、定时器前挂断、原连接换权和操作中同步断线。正常回执、对象删除、查询结果和全局配置一致，候选不再产生 `undefined` 键。上述修正仅在[采集组合](build-contract.md#采集保护与设备切换)启用。

初版采集清单为 `media-b7a8a80845691a64a8f7`，叠加独占转移为 `media-9527d2530b126715b757`。两份清单在两个浏览器各通过 13 项媒体回归，使用 `ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`。每组含预热共关闭 50 只专用线程、25 个音频上下文、16 个采集器，38 只线程确认、12 只未初始化解码器直接终止，周期计时器归零。24 次模拟业务后收到与归还帧数相同，Chromium 两组为 385、370 张，Firefox 为 461、479 张，最后 30 秒无新增。

两份采集清单另用 `test:bridge-ui` 在两个浏览器各 27 项通过，覆盖工作台、原接口调用、主从页面、插件与 UMP。追加的合成 WAV 仍走浏览器文件解码，正常组循环读取至少两次且有非零样本，模拟文件失败组一次后进入原有零音保活。停止后再等 350 ms 无新增编码。原版和采集保护均复测通过。

### 2026-12-19 播放器空载与自动预热

`npm run test:memory` 在 Chromium 159.0.8154.108 本机空白页加载 .090 原版，`npm run test:memory -- --player` 取播放器候选 `media-94f43d4fdab8e2b53c47`。环境同四路校时组，未建通话、未开设备或 Worker。每段自然等待 10 秒。首测曾错把动态导入视为不加载 WASM，导入时已经读到 536870912 字节，失败轨迹单独保存在本机。实际模块在顶层安排了 `requestIdleCallback`，超时上限 5 秒，浏览器空闲时可能立刻运行。没有该接口时原模块另有 3 秒定时器，本次 Chromium 没走该分支。

[测试](../ICP-React/tests/e2e/player-memory.spec.ts)中 `ICP_MEMORY_PRELOAD=auto` 让浏览器自然执行，`hold` 只在空白页暂缓该唯一任务，显式调用 `loadWasm` 后再交还浏览器。记录所有测试进程私有提交量，单位 MiB。

| 条件 | 空白 | 导入后 10 秒 | 显式加载 | 再调后 10 秒 | 同源换页即刻 | 换页后 10 秒 | 关页后 10 秒 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 原版 hold | 205 | 244 | 841 | 841 | 845 | 221 | 129 |
| 原版 auto | 200 | 815 | 815 | 815 | 822 | 220 | 127 |
| 播放器 hold | 200 | 250 | 792 | 792 | 796 | 231 | 128 |
| 播放器 auto | 204 | 799 | 799 | 799 | 803 | 234 | 128 |

每项只请求一次模块，二次加载与首次实例身份相同。显式加载后页面线性内存均为 512 MiB，原版 hold 组私有提交增加约 597 MiB，同时进程工作集合计只从 439 增至 530 MiB。不能将容量、私有提交、工作集或 GPU 显存混用。同源换页后新页面读不到旧全局对象，但进程数值还需等待回落。四路测试结束后页面仍在，不能拿空白页的冷启动数作为唯一回收判据。整个实验没有修改模块自动加载或 `preparePlayer` 的原路径。

## 2026-12-19 语音换权、停麦与本机回环

Windows 10.0.26200 x64、i7-7700K、16 GiB，Chromium 159.0.8154.108 与 Firefox 162 无头，本页以下各组均用本机合成材料。A/B 组按相同包、相同采集技术比较。没有使用设备、真实网络和服务器，单次测量会受系统调度和浏览器时钟粒度影响。原始报告只在本机 `ICP-React/dist/reports` 留存。

[停麦复现](../ICP-React/tests/e2e/mic-resume.ts)让原 VideoCapture 真正建立和关闭两次录音器，在量化回调给第一代 319 个同值样本，下一代 160 个不同值样本。两浏览器原件第二次编码前的首包都是 **159 旧 + 1 新**，采集候选均为 **0 旧 + 160 新**。每组两次申请、两次归还、两个上下文关闭，轨道结束。Firefox 中关闭请求和状态更新异步完成，探针改为等待 SDK 原生 close 的 Promise，避免测试清理重复关闭。只测分包输入，不保存音频正文。每次挂断仅清未编码尾部，不删完整录音。

[本地回环](../ICP-React/tests/e2e/audio-loop.ts)每组 12 个起音，440 Hz 音调 150 ms，间隔 600 ms。合成麦克风 → 原采样与 8 kHz 单声道编码 → 私有端口 → 原解码 → 静音播放节点。下表为从合成源计划起音到播放节点对应样本排程的中位数，单位 ms。顺序为 Worklet 的 PCMU / PCMA / AMR-NB 与降级 ScriptProcessor 的 PCMA。原始数据在本地 `pre-resume-*` 存档，对应早期四文件候选，不能和后续组合混算。

| 浏览器 | 锁定原件 | 采集组 `142eff6520e0d574c458` | 采集和转移组 `4a49f6006d4d8622e1fe` |
| --- | --- | --- | --- |
| Chromium | 139 / 133 / 154 / 179 | 123 / 140 / 139 / 198 | 140 / 123 / 146 / 207 |
| Firefox | 162 / 171 / 176 / 151 | 154 / 170 / 175 / 151 | 181 / 172 / 169 / 151 |

RTP 序号、采样时标每包加 160、SSRC 和 PCM 长度符合预期。无网络、没有对端设备播放缓冲，**未复现现场 1～2 秒，也没有各条件都更低的延迟**。计时包含主线程调度，不能据此判断各个解码器的纯计算时间。时长计算另以 225000 个各含 128 个样本的块模拟一小时历史，追加一块只读取最多 3 块，直接录音导出保留全段。没有据此宣称录音占用恒定。

## 2026-12-19 单线程解码内存与停流

用[复编方法](build-contract.md#单线程解码-worker-离线复编)对照锁定原件、同源复编 512 MiB 和 64 MiB。新模块各 12141592 字节，仅偏移 10627 的初始页数不同，最大均为 2 GiB。旧件与复编的底层导入导出不同，必须成对装配胶水与二进制。两浏览器各三种条件下，合成 320×192 H.264 连续编码 16 帧回解 15 帧，旧组帧要等后一时间戳。另测音频 0、8、114 共 48 包，逐批长度、时标和字节摘要与锁定原版相同。64 MiB 条件在受控申请后增长至 87425024 字节，旧视图脱离，新堆的标记和后续编解码仍正确。

稳态短测共 24 组，浏览器 × 原件/512/64 × 纯 WASM/WebCodecs × 1/4 路。每组确认停止，播放 20 秒，停后 5 秒。H.264 1080p25、4 Mbps、无音频。WebCodecs 使用校时模拟源，软解沿用原喂入时钟。仅在同一模式内比较，WebCodecs 计实际绘制，WASM 计到页 112，**后者无法代表绘制速率**。以下四路数值依次为锁定原件 / 复编 512 / 复编 64，内存为浏览器进程树合计峰值 MiB。Firefox 无同口径 CDP 进程统计。

| 模式 | Chromium 私有提交 | Chromium 工作集 | Chromium 每路 fps | Firefox 每路 fps |
| --- | --- | --- | --- | --- |
| WebCodecs | 4092 / 4135 / 2235 | 1049 / 1080 / 1017 | 25.04 / 25.24 / 25.12 | 19.71 / 20.25 / 19.15 |
| WASM 软解 | 3607 / 3771 / 1847 | 1422 / 1557 / 1344 | 13.74 / 13.97 / 12.73 | 16.53 / 17.15 / 16.82 |

四路复编 512→64 在 WebCodecs 下私有提交峰值相差 1900 MiB，工作集差 63 MiB。两者不可等同。测试期间部分组有本机工具负载，每个条件仅一次，不足以量化小幅帧率差异。所有组停流后到页 115 与 close、112 与 130 均配对。较早一次单路软解在挂断时 425 张到页仅 424 次确认，补上[已摘链线程的迟到 112 确认](../ICP-React/src/sdk/bridge/worker-stop.ts)后重跑为 420/420。这里只给旧线程回原 seq，不绘制或访问新路。

复测时使用 `ICP_STABLE_SECONDS=20`、`ICP_COOL_SECONDS=5`、`ICP_STABLE_STOP=confirmed`、`ICP_STABLE_ROUNDS=1`、`ICP_STABLE_STREAMS=1` 或 `4`。按模式设置 `ICP_STABLE_MODE=webcodecs` 配 `ICP_STABLE_CLOCK=aligned` 或 `ICP_STABLE_MODE=wasm` 配 `ICP_STABLE_CLOCK=off`。逐次运行 `npm run test:stability -- --wasm=original`、`--wasm=512`、`--wasm=64`。查看 `stability-*-worker-*.json` 的 `workerFiles`、`linear`、`frames` 和 `processes`。常规站点、页面内联模块和多线程目录没有切换。

### WebCodecs 软件档与 WASM 降级

Chromium 原打包解码逻辑在隔离响应中第一次降级后持续报 `[handleFrame] get error`，12 秒内 115 绘制数停在 25，112 也没有送出。单独构造带可见区裁剪的 I420，Chromium 与 Firefox 的显式 I420 格式选项均抛出 `NotSupportedError`，改用原生格式后 Y、U、V 每个字节均吻合。Firefox 另一次实际降级返回 1920×1080 BGRX，旧逻辑会直接丢弃。这些是本机可复现的定格原因，尚无证据指向现场崩溃。

[测试](../ICP-React/tests/e2e/media-flow.spec.ts)在本机响应装配软件帧保护、停止和观测点。用 `test:wasm` 选择原件、512、64 **只区分胶水与 WASM**，三组均使用同一软件帧修正。两浏览器每组各 5 项共 30 项通过。每次预热后主动触发 WebCodecs 软件档，确认至少 5 张新画面，再触发一次原 128 降级。保持同一 RTP 线程、cid 和 2D 容器，换解码线程后实际再画至少 10 帧，最终两只线程均确认退出。Chromium 软件档发 I420 的 112，Firefox BGRX 复用原生 115。六次的 112 与 130、115 与 close、页面为 I420 新建的 VideoFrame 与 close 全部配对。详见[原理](video-monitor.md#26-解码器仍在出帧为什么画面会定住)。故障由测试触发，不能推断实际故障发生率。

### 未开始解码就挂断

早期四文件采集转移组 Firefox 的第 6 轮会议 3003 中，38 只专用 Worker 均已调用 terminate，29 次确认，9 只未初始化。浏览器在 9 秒后仍列出一只解码线程，另等 600 ms 读取单调时钟无响应，保留 `pending-firefox-transfer-capture-voice-*`。仅有模块和消息 3、101 时，Firefox 的立即终止、等待确认、确认后 self.close 三组各 96 次通过。改用完整的离线监控、视频电话和会议建链再次测试，立即终止组 72 次通过，含预热 146 次创建和结束、74 次确认、72 只未初始化。等待确认和 self.close 实验组均在首次监控时收到全部确认，仍有一只线程超过 9 秒且时钟读取无响应。两个失败现场在 `retire-calls-fail-*`。

**保留当前策略。** 未投递编码与解码初始化的线程继续发原 101 后立即 terminate，其余线程用原 500 ms 私有确认兜底。没有采纳等待确认或自行关闭的试验变更。浏览器调试接口的列表残留、线程能否执行任务、是否占用内存分别观察。没有放宽原断言，也不能断言已解决全部 Firefox 残留。用 `npm run test:retire -- media-flow.spec.ts` 复测业务，另用 `worker-retire.spec.ts` 比较独立线程。

## 2026-12-19 六文件候选本机回归

工程 `npm run check` 通过类型、lint、格式、29 文件 152 项单测、91 份原始输入和 3 套共 15 份消息表。常规 `build`、`verify:demo`、单播放器的构建及核验、`verify:wasm` 通过。多窗口四文件组无附加项、仅转移、仅采集、转移加采集均构建和核验，另在转移加采集组分别搭配复编 512 和 64。各项用不同内容清单。仅本地，不发布。锁定原树的 15 项上游差异继续单列，不更新运行锁。

六文件回归使用 `media-72dfbded7f970c0322d2`，源码为 `0d50952` 和 `1dfcf7a`，同一时期的 512 MiB 复编清单为 `media-ee976d05ec9a7327d4be`，退回锁定单线程 Worker 的四文件清单为 `media-7bfa4ca0e12e8a05d616`。配对文件分别对照完整摘要、响应长度及 MIME，另外核对 UMP 和共享线程保持原件，不经页面路由再次替换。每次离线测试按[同一组选项](build-contract.md#六文件组合与回退)启动独立站点，`ICP_CALL_ROUNDS=8`、`ICP_CALL_COOL_SECONDS=30`、`ICP_LOOP_PULSES=12`，串行切换 `ICP_BROWSER=chrome` 和 `firefox`。

- 两浏览器的 `test:bridge-ui` 均为 27/27。覆盖普通与窄屏布局、原件资源加载、SDK 与 UMP 页端、主从标签、插件 window / wssflow 重复通知、电话与会议重开、四路后台释放和恢复。旧接入以本机隔离端口模拟，未连接真实 MSP。
- 两浏览器的 `test:bridge` 均为 19/19。各 24 通监控、视频电话与会议，含 12 次未出图先挂断。含预热各 50 次创建和终止，38 次实际确认、12 次未初始化直接终止。25 个音频上下文、16 个采集器全部停止，周期定时器归零。末轮另观察 30 秒无新增，Chromium 394 张到页帧全部归还，Firefox 448 张全部归还。实际绘制分别为 370 和 428 张，归还数包含正常跳过的帧。
- 纯语音另验 1006 仅采集、1011 换权、2003 提前挂断、2007 同号重开与 2045 再开麦。各 4 路连接关闭，采集器依次启动 1/0/0/0/2 次、停止 1/1/1/1/2 次，旧代错投为 0。两款浏览器都未申请真实设备权限或连接远端服务。
- 当前六文件组的普通 12 起音回环，按 PCMU、PCMA、AMR-NB 和 PCMA 降级的顺序，Chromium 排程中位数为 131/129/146/170 ms，Firefox 为 168/153/157/152 ms。纯音频播放器走页面共享模块，此结果不能算作改变解码 Worker 初始内存带来的收益。

### 受控音频暂停与主线程阻塞

在 8 kHz PCMA、8 个起音、相同合成源下补了两种延迟定位实验。delivery 让私有交付端口暂停约 1.2 秒，main 在页面线程忙循环约 1.2 秒。浏览器音频线程继续产声，实验只保存阶段时刻和计数。

- 收包暂停时，Chromium 和 Firefox 的原件排程前方约 1.3 秒，候选固定为 130 ms。候选仍收到、解码和排程全部 8 个起音，暂停期间暂存 60 个包，恢复后按原顺序交付，没有修改 RTP 字节。
- 主线程阻塞时，Chromium 和 Firefox 的原件、候选均保留 8 个起音。候选的排程前方仍为 130 ms。此条件只证明页面任务阻塞时没有额外积累，不能代表扬声器和网络端到端延迟。
- 这些实验是单机私有端口和静音 Web Audio 输出。现场 1～2 秒还可能来自设备、网络、RTP 重排、解码选择和声卡缓冲。下一步应在批准的真实环境用相同阶段时间戳核对。
