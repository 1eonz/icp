# ICP React 工程架构决策

2026-12-20 · 免插件 SDK 和调试工具 · [独立工程使用说明](../ICP-React/README.md)

**React 工程位于 `ICP-React/`，与只读还原目录 `eSDK_JS/` 同级。** 单工程统一管理适配层、会话、业务、Demo、原运行文件和媒体实验。React 负责调试页面，原 SDK 继续负责业务和通信，原播放器负责真实媒体。上级应用继续按原路径引入原文件，无需安装 React、npm 或改调用方式。

首版已打通多窗口的离线登录、摄像头查询、监控、事件、释放和重开。原 SDK 与独立 UMP 有各自的联调入口，已分层验证页端、共享线程与原媒体样本，仍需真实接口和设备验收。具体文件和命令见[构建与交付规范](build-contract.md)，测试边界见[验证记录](validation.md)。

### SDK 与调试台的职责

1. 媒体优化沿着 `src/sdk/` 和 `src/runtime/media/` 进入页端、播放器、RTP 与解码 Worker。共享来源是 [compileMedia](../ICP-React/build/media-candidate.ts)。独立 SDK 从运行锁取全量文件，工作台组合只覆盖改件，两者均以同一组源码生成。原件继续提供业务入口、信令、旧回调与未拆出的编解码实现。当前仅适配已核验的多窗口 .090。
2. [独立构建](../ICP-React/build/sdk-runtime.ts)不读取 React 页面或 Demo 回执。空白宿主测试覆盖相对路径、握手、ES 模块、WASM 和渲染。业务验证可使用 Demo，媒体实现不得依赖 Demo 注册、登录回放、React 生命周期或隐藏的脚本补齐。`msp-plugin.js` 是此免插件链路的播放器文件名，外部安装的 MSP 插件仍走旧链。
3. Demo 提供可复制的调用参数、回执与事件。仅离线回放在 [dispatch-progress](../ICP-React/src/session/dispatch-progress.ts) 中按操作号保留五类最近进展，退出清空。会议成员数只取本次已接通的入会调用、同会议号且顶层 `statustype === '39'` 的列表行数。消息通知不代表送达，组呼 `ObjId` 不能替代 `cid`。真实入口保留原回调，不从离线规则推断状态。

独立构建在写出文件前比对多窗口 .090 的 314 项 `dispatch` 静态签名，包括 262 个常规方法及 52 个 `noplugin` 内部方法。独立宿主再从旧全局对象发起 12 项调用，隔离端口只负责回送合成响应。SDK 无需知道 Demo 的回放状态，也不依赖 React 卸载来释放媒体。

在播放端，[软件帧 112](../ICP-React/src/sdk/bridge/yuv-draw.ts)和 [VideoFrame 115](../ICP-React/src/sdk/bridge/video-draw.ts)共用连接的待绘位置，取消和归还按类型分开。前者按原序号回复 130，后者关闭当前句柄，不增加 131。定时任务开始后由同步绘制代码接管资源，清理不再按可复用的 `cid` 查找。音频短尾与断档补包由[每路播放队列](../ICP-React/src/sdk/audio/adaptive-output.ts)按设备时钟处理，未改变媒体通知字节或服务器时钟。见[实测与边界](validation.md#待绘撤销与断档恢复)。

### 页端播放器持有的资源

多窗口 .090 有两条解码路径。纯语音可在页面共享的内联 WASM 处理 G.711。音视频通道通过解码 Worker 回送 112、114 和 115，两者使用不同模块。更换 Worker 的单线程复编件不会改变页端内联模块。

- [共享回调](../ICP-React/src/sdk/bridge/decoder-callbacks.ts)按模块持有三枚函数表编号，保持原 `pA`、`wI` 的选择和恢复顺序。每次 `_InitDecoder` 成功才换消费者，原回调仍同步借读堆内数据。绝不将这些登记号退给采集池。透传中挂断后，旧调用只做必要的 RTP 内存归还。
- [页端解码器](../ICP-React/src/sdk/bridge/page-decoder.ts)先按对象身份标记退出，再等待浏览器排空。过期能力查询、输出和错误恢复不能重建该路，未配置的早停也适用。上级仍同步收到原 `onStop`，退出过程中出现的首个同步异常原样抛出。`audioDecodedInWorker` 为真时不再配置页端原生解码器，画布选择和回传给 Worker 的模式保持原值。
- [播放器视图](../ICP-React/src/sdk/bridge/player-view.ts)独立持有提示定时器和画布监听。SDK 节点按独立标记区分所属实例，允许上级在停止回调中重用容器。逐路画布也在退出时归还像素。
- [长周期匹配](../ICP-React/src/sdk/audio/long-period.ts)只在积压至少 500 ms 时为播放副本补充候选。设备状态切换、持续缺包或停止都会断开历史，录音、业务透传和采集上行均不读缩短后的副本。原理和观察方法见[视频学习笔记第 39～41 节](video-monitor.md#39-关掉-audiocontext-后为什么还能找到旧播放器)。

[连续弱音速率实验](video-monitor.md#46-已经保留所有弱音包为什么还是不能直接启用提速)只由完整组合显式编入。独立 SDK 不提供此选项，预览站点拒绝开启。整块的输入副本与实际播放时长分开校验，保留常速组合用于对照。播放时长变化可能带来音调变化，不能仅凭末包计时决定切换。

## 一、确定的边界

| 决策 | 这样做的原因 | 后续什么时候重新评估 |
| --- | --- | --- |
| 一个根工程、一个新锁文件、多个 HTML 入口 | 统一依赖、类型、测试和命令。现有 SDK、Worker、C++ 的运行环境不同，可以分别构建 | 有独立发布、独立依赖版本或多个产品复用的真实需求时，再拆 npm workspaces |
| 多窗口 SDK 与 UMP 分页面运行 | [UMP 初始化](../eSDK_JS/JS_DEV/ump/js/huaweiSDK/UMP_JS_SDK.js#L1143)会把 `window.ICPSDK` 改为实例，也会管理焦点和 DOM。同页切换可能让下一次构造失败 | 需要同屏调试时再验证隔离文档、权限和窗口通信 |
| 首期原样加载已配套的 SDK、Worker、播放器、WASM | 同版本号存在不同字节内容，源码与页面副本也有差异。先把可对照的组合固定下来 | 找到实际交付包并能复现构建后，再分模块替换 |
| 新旧 Demo 并行，旧包不多带一个文件 | 保住上级接入和测试入口，也为故障复现保留参照 | 新页面逐项覆盖旧能力、完成接入验收后，单独决定是否替代旧 Demo |
| 旧通信逻辑只有一个实现 | SDK 已处理认证、请求、MSP 顺序、媒体协商、回调与跨页路由。再实现一套容易造成双登录、重复事件或参数变化 | 任何协议变更另立需求，React 迁移不包含协议调整 |

**交付文件内容必须完全相同期间，媒体优化只能在隔离实验包中验证。** 如果以后允许改变内部实现，才可以保留原文件名与调用方式、更新获准文件的内容。先确认使用方接受的兼容范围，再切换整套版本。

## 二、工程布局与依赖方向

以下树以 `ICP-React/` 为根。开发和构建只读取新工程内的文件。只有首次提取运行材料和全量复核原件时才读取同级旧工程或还原索引。

```text
ICP-React/
├─ package.json、package-lock.json    私有工程，统一开发、测试、构建命令
├─ vite.config.ts、tsconfig*.json     页面、浏览器逻辑、Node 工具各自的类型范围
├─ demo/                             Vite 多页入口
│  ├─ index.html                     选择调试入口，默认不初始化 SDK
│  ├─ sdk/multi/index.html           多窗口 SDK
│  └─ ump/standalone/index.html      独立 UMP
├─ src/
│  ├─ app/                           每个页面的启动、依赖装配及离开时清理
│  ├─ contracts/                     旧接口类型、事件、配置、回调、数据样例定义
│  ├─ sdk/                           独立免插件候选，常规 Demo 不装配
│  │  ├─ protocol/                   消息编号基线，按入口和角色核对扩展
│  │  ├─ audio/                      播放器 PCM 适配，不参与上级媒体通知
│  │  └─ bridge/                     建链对象、代次和专用线程的本地停止确认
│  ├─ runtime/                       原脚本加载、浏览器环境与 DOM 适配
│  │  ├─ sdk/                        ICPSDK 和 cloudICP 的访问入口
│  │  ├─ ump/                        UMPSDK 和 ICPUISDK 的访问入口
│  │  ├─ mock/                       目录解析、离线 SharedWorker、多标签分发
│  │  └─ media/                      本地 H.264 编解码、Canvas 回退与资源回收
│  ├─ session/                       页面会话、事件分发、订阅清理、通话关联
│  ├─ services/                      auth、query、video 快捷操作及目录调用
│  ├─ hooks/                         React 订阅和跨页面复用逻辑
│  ├─ components/                    跨页共用组件
│  ├─ pages/                         home 与 workbench，表单、播放墙、日志就近放置
│  └─ diagnostics/                   脱敏、限长日志、性能摘要，限新 Demo
├─ build/                            Node 工具、各入口文件清单、装配与校验
├─ tests/                            脱敏样例、契约、浏览器、交付和媒体回归
├─ mock/data/                        10 组脱敏后的业务样例
├─ vendor/{sdk,ump,nested}/          旧 SDK、Worker、播放器、WASM 配套文件，按入口区分
└─ dist/                             独立站点与报告，旧包另行暂存
```

**依赖方向**为 `页面 / 组件 → Hooks → 业务服务 → 页面会话 → SDK 或 UMP 适配器 → 原运行时`。`app` 创建并注入会话，`contracts` 可被各层引用。通用组件只接收 props 与 `onXxx`。简单页面可直接调用已注入的服务，无需给每个 SDK 方法再写一个 Hook。

- `contracts`、`session`、`services` 不导入 React、Ant Design 或页面代码。`runtime` 可以访问浏览器全局与挂载节点，不依赖 React。SDK 与播放器继续独立工作。
- `diagnostics` 是可选的观察者。只向它提供筛选后的摘要。日志异常不得中断 SDK 回调，也不能替 SDK 做重试、修改请求或截断事件。
- `build` 负责文件来源、路径、顺序和摘要。浏览器不读取本机目录。开发与打包共用同一份入口清单，避免开发能播放、部署后缺 Worker。
- 不移动旧目录，不把 `JS_DEV/package.json` 和播放器临时依赖并入根依赖树。根项目使用 `.ts` / `.mjs` 明确新工具的模块类型，保留旧脚本的执行语义。类型检查、格式化和自动修复只覆盖新代码。

**免插件候选的装配边界。** [构建工具](../ICP-React/build/media-candidate.ts)从已核对的多窗口入口读取同名原件，在隔离目录拼入自有代码。单项候选只接管播放器的本地排队及内联 WASM 加载，组合候选同时接入本地建链、待绘帧归还和线程停止。原页面信令、SharedWorker 和上级事件仍由旧实现负责。候选以端口确认本次 101，状态按实例及具体连接隔离。切换和撤回见[构建规范](build-contract.md)。本地有相同路径不代表正式包经过验证。

### 业务模块如何划分

免插件媒体演进可以拆解内部实现，但按兼容适配器与协议传输分层。对外的全局名、方法签名、参数类型/省略规则、回调次数和事件顺序保持由原协议约束。插件入口继续原实现。替换前在 ICP-React 的独立候选中按阶段复刻解包、组帧、音视频队列、解码、绘制和释放，再通过锁定原件的回归与双浏览器对照验收；真机媒体和实际上级部署路径另行分级。

| 业务 | 新层负责 | 保留的原实现 |
| --- | --- | --- |
| 会话与认证 | 环境、模式、初始化状态、主从页提示、登录登出与异常恢复 | `ICPSDK_Auth.js`、`ICPSDK_Worker.js`、SDK 页端接口 |
| 查询与设备 | 摄像头、用户、组织、设备选择与参数编辑 | `Query`、`Device`、`GIS` 对应的 Dispatch 模块 |
| 视频与监控 | 稳定窗口、监控、视频呼叫、释放、每路状态和错误 | `Video`、`NoPlugin`、播放器、RTP 与解码 Worker |
| 语音、群组与会议 | 呼叫控制、半双工、群组、会议和事件呈现 | `Voice`、`Group`、`Conf` |
| 消息与其他业务 | 短信、广播、AI 等按原方法及参数提供调试入口 | `SMS`、`BroadCastInfo`、`AI`、`Event` 等 |
| UMP | 组件调用参数、容器、展示与独立联调入口 | `UMP_JS_SDK.js`、配套 CSS、语言包和 SDK |
| 通信与底层能力 | 仅显示状态和错误 | 原 HTTP、WebSocket、MSP、校验、日志、密钥与媒体协商逻辑 |

[JS_SDK/ICPSDK_UMP.js](../eSDK_JS/JS_SDK/ICPSDK_UMP.js) 是多窗口共享线程使用的 SDK 核心。面向上级的 UMP 界面入口在 [JS_UMP_SDK](../eSDK_JS/JS_UMP_SDK/ump-demo/html/js/huaweiSDK/UMP_JS_SDK.js)。保持两者职责清晰，避免按文件名把界面和线程一起打包。

工作台入口为 [pages/workbench/index.tsx](../ICP-React/src/pages/workbench/index.tsx) 和同级 `index.module.less`。私有的连接表单、目录、参数编辑器、播放墙和记录面板放在同级 `components/`。表单和日志更新时保留原播放节点，列表的 key 使用稳定的窗口标识。新增代码与测试按[工程约定](../AGENTS.md)写详细中文注释，视频代码还需解释线程、输入输出、时间单位、数据所有权、释放责任和观测方法。

## 三、运行时与数据流

### 页面怎样启动和退出

1. **选入口和环境。** 导航页只展示入口。开发优先使用模拟数据。选择真实联调后再加载对应组合、请求必要权限和连接。保留原配置的缺省规则，页面不要猜测服务器、端口或账号。
2. **准备运行环境。** 先提供原脚本需要的挂载点、全局依赖和语言环境，再按入口加载。新 SDK 页由一个启动函数负责构造，不同时执行会自动构造的旧 `script.js`。UMP 页让 UMP 完成自己的内部初始化。具体依赖见[交付规范](build-contract.md#三资源解析与加载)。
3. **建立页面级会话。** 一个文档、一个运行组合、一个初始化过程。并发调用复用同一次初始化。把“脚本就绪、SDK 握手、登录状态、通话状态”分开。新标签可能继承登录态，不自动重登。失败后先辨明已创建的对象，再决定重试或整页重载，避免定时重复构造。
4. **分发事件。** 先挂本地监听，再按该版本握手时机向 SDK 注册。[注册逻辑](../eSDK_JS/JS_SDK/JSSDK_interface/ICPSDK_ALL.js#L2709)在初始化前可能直接返回，并按 `eventType + eventName` 保存回调。同一事件保留一个底层订阅，向多个组件分发。原 Demo 的直接注册路径及媒体专用回调要分别核对，避免重复注册或覆盖内置处理。
5. **结束与清理。** 组件卸载只清理自己的订阅、定时器和视图资源。活动窗口跨面板切换保持挂载。用户明确停止时调用原释放接口，等释放事件或按原失败路径处理后再回收节点。页面关闭遵循原握手和移交逻辑。主窗口登出、关闭标签、隐藏面板是三种动作。

会话由 [app/main.tsx](../ICP-React/src/app/main.tsx) 在 React 树外创建，以 props 传递稳定引用。[useWorkbench](../ICP-React/src/hooks/use-workbench.ts) 用 `useSyncExternalStore` 订阅低频状态快照。播放器、DOM 用稳定的 ID 和 ref 对接。页面离开时解绑观察者、撤销延迟任务，后退缓存恢复时重新握手。原 SDK 自己处理注销。开发模式的严格检查和返回重进已纳入测试，真实业务会话中的热更新仍应避免。

[主从页判断](../eSDK_JS/JS_SDK/ICPSDK_Worker.js#L468)沿用原 SharedWorker。首个登记的页面成为主页，统一登录和登出有主页限制，关闭时按原逻辑转移。不要用本地存储再选一个主页。同一组合的标签要在相同浏览器分区、同源、相同 Worker URL 和名称下验证共享。新旧 Demo、不同组合的 Worker URL 不同，不能承诺跨入口共享登录态。若业务必须跨入口共享，需要单独验证部署映射和版本匹配。

### 怎样选择入口、编辑和切换画面

[首页](../ICP-React/src/pages/home/index.tsx)分开提供手动 SDK 调试、自动监控演示、独立 UMP 和媒体实验。[工作台](../ICP-React/src/pages/workbench/index.tsx)按旧多窗口 Demo 默认选中统一登录，主动运行演示或已继承登录的次标签页可直接进入监控。PC 左侧查接口或设备，中间按顺序显示接口、输入、执行、输出和监控墙，右侧查日志。窄屏先显示当前表单，通过分区按钮定位目录、画面和记录。使用方式见[操作指南](demo-quick-start.md)。

[目录](../ICP-React/src/pages/workbench/components/api-menu.tsx)按来源域 `sourceDomain` 还原 10 个分组，中文标题仅供检索和展示。业务始终传原始 `ApiEntry`，跨域查询、调用签名、同名样例编号不变。离线支持 Ctrl+K，非鉴权 JSON 按样例编号在当前文档内保留，切换运行时不继承。真实登录只经原连接表单，手动选项不会启动登录或开流。

[页面会话](../ICP-React/src/session/index.ts)发起时把样例编号对应到本地操作号，随后才做同步拒绝判断或交给运行时。[输出](../ICP-React/src/pages/workbench/read-output.ts)只从现有脱敏日志匹配最新一次调用的回执或错误，不再缓存回调对象。旧调用逆序到达、多次回调和持续通知都能从时间线核对。原 UMP 的监控、释放、登出没有传入单次回调，仅标注请求已记录。清空日志同时清除输出索引，保留通话、请求路由与播放器。

`query.queryCameras` 和 `query.queryCamerasV1` 各自保留参数、回执与操作号。设备列表只采用最后发起的查询，分页接口在缺少 `_listTotal` 时可读取 `totalNum`，均只用 `list` 的实际明细。[自动演示](../ICP-React/src/hooks/use-demo.ts)只接受本次查询的结果，手动新查询或登出后不再代为打开第一路。

[监控墙](../ICP-React/src/pages/workbench/components/monitor-wall.tsx)将离线画布和本轮播放分开管理。`Sample` 随通话保留画布，`PreviewRun` 只在窗口可见时持有测试源和帧率统计。切回多画面后重新采样，页面会话仍保留首次接通和首绘时间。`explore_more` 多窗口 SDK 可在 16 个稳定挂载点之间选择 1、4 或 16 个同时显示，插件与 UMP 保留原范围。补满按钮仅在离线且没有轮巡或演练占用时使用。一个页面共用一份校准图和编码器，各窗口独立解码、绘制和释放，最后一个订阅退出才销毁源。

放大和切路是两个独立操作。放大仅用 CSS 改变现有布局，退出恢复触发按钮焦点和滚动位置。单画面选路保留所有宿主和原有画布，只运行选中路的离线预览。原版联调和活动轮巡不提供新放大入口，避免隐藏真实组件或整组停止操作。窄屏导航通过分区焦点和滚动定位，不修改地址、浏览器历史或页面会话。

### 轮巡的业务边界

多窗口 SDK 的免插件页面将 `video.videoPoll` 解析为面板入口。调度器 [VideoPolling](../ICP-React/src/session/video-polling.ts) 由页面会话创建，单个计时器依次拉起独立的 `pollCell`、等回执、倒计时、等释放，再确认播放器映射和容器清空。UI 只展示低频状态，重渲染不会重复启动。停止和登出取消待执行任务，切换业务保留活动宿主。普通监控墙的全部释放只作用于常规窗口。重复目标、主席退会以及配套 Worker 版本差异见[上游对照](upstream-sync.md)。

### 离线电话和入会如何退出

[业务服务](../ICP-React/src/services/index.ts)基于样例另建窗口参数。仅离线 `explore_more` 的快捷参数使用单路演练，点呼为 `video.dialVideo`，入会为 `conf.joinConf`。本地共享线程按样例定时派发进度。页面等待通话号再调用一次对应的 `video.release` 或 `conf.exitVideoConf`。结束时共享线程取消这一路尚未发送的通知，离页时按端口清理，主标签登出才清理整个离线会话。模拟断流以本次接通时刻为起点，避免在振铃中就跳过播放。演练与监控互斥仅为本地演示限制，手工样例和原 SDK 保持各自调用入口。

### 原监控请求与媒体链

调试菜单按入口维护，登记原方法名、适用模式、参数样例、参数类型、调用条件、回调类型及关联事件。参考原 [query 数据集](../eSDK_JS/JS_DEV/Multi-Window/html/js/datasets/query-dataset.js#L88)和 [video 数据集](../eSDK_JS/JS_DEV/Multi-Window/html/js/datasets/video-dataset.js#L3)。首版优先提供可编辑参数和分类型结果，监控等有容器或持续事件的业务另配专用组件。模拟与真实适配器遵守同一组契约，页面明确显示当前数据来源。

```text
监控参数 → video 服务 → 原 dispatch.video.monitorVideo
    → 页端检查 → SharedWorker 路由 → 原 SDK 业务逻辑 → 服务器 / MSP
    ← 接口回执、接通和释放事件分别回到对应页面

免插件媒体 → RTP 包处理 → WASM 组帧 → WebCodecs 或 WASM 解码
    → 播放器绘制与释放 → 页面只观察每路状态和统计
```

- [页端方法](../eSDK_JS/JS_SDK/JSSDK_interface/ICPSDK_ALL.js#L1379)可能同步拒绝重复容器，返回 `rsp: "-2"`。进入 Worker 后，[多窗口免插件重复监控同一目标](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_Video.js#L405)可返回 `"-5"`。单窗口 `explore_one` 有自己的重复监控处理和数量限制。不能合并成通用去重规则。
- [多窗口样本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/worker.js#L25358)和[请求构造源码](../eSDK_JS/JS_SDK/ICPSDK_Dispatch_Video.js#L449)均由 SDK 发起 `PUT /sdkserver/v1/video/{isdn}`。`opt`、`to`、`param` 及 `fmt`、`mute`、`confirm`、`camera`、`videooffer`、`reqId` 按原始类型和省略规则传递。`reqId` 由原逻辑关联标签页。表单尤其要区分字符串 `"0"`、数字 `0`、空串和未提供。原生 SDK 和 UMP 的入参分别建模。
- SDK 会改写部分参数，例如[保存并删除配置回调](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L835)。每次调用按契约构造独立参数，包含会被改写的嵌套对象。保留函数、文件、二进制引用。禁用 JSON 序列化式深拷贝。
- 普通 Promise 请求优先扁平的 `.then()`、`.catch()`、`.finally()`。只有已验证单次结束的操作才在新内部服务适配为 Promise。原接口保留同步返回和回调时序。状态通知、持续事件、媒体流各走原有通道。组件用本地操作序号忽略过期展示结果，不能吞掉释放事件或改变对外返回。
- 记录“发起、回执、接通、首包、首个解码输出、首次绘制、释放”各自的时刻。只展示实际能观察到的阶段，缺少观测点时显示未知。事件可能交错或晚到，按页面、窗口、通话标识及本地会话代次关联，不给原协议加字段。

## 四、依赖选型

以下为本机 2026-12-16 已安装并用于构建、类型检查和浏览器验证的组合。新根工程使用 npm，设置 `private: true`，直接依赖固定版本并使用一个 [package-lock.json](../ICP-React/package-lock.json)。后续用 `npm ci` 复现。现有 Demo 的锁文件保留。

| 范围 | 推荐组合 | 选择依据 |
| --- | --- | --- |
| 开发环境 | Node.js 26.8.1、npm 11.19.0 | Node 直接执行工程内可擦除类型的 TS 脚本。上级部署静态文件无需 Node |
| 新 Demo 运行依赖 | `react`、`react-dom` 同为 19.3.1，`antd` 6.7.4、`@ant-design/icons` 6.3.4 | 用函数组件和 Hooks。表单、选择和图标复用成熟组件。自定义播放容器，禁止弹窗销毁、虚拟滚动等机制回收活动画面 |
| 构建及样式 | `vite` 8.4.4、`@vitejs/plugin-react` 6.3.1、`less` 4.9.1 | 多页构建、局部 Less、静态部署。新样式使用 CSS Modules，UMP 保留原 CSS 顺序和选择器，不引入全局重置 |
| 类型 | `typescript` 6.0.3，`@types/react` 19.3.4、`@types/react-dom` 19.3.0、`@types/node` 26.6.12 | 新代码启用严格模式，浏览器和 Node 分开检查。编译与 `tsc --noEmit` 分开执行 |
| 静态检查与格式 | `eslint` 10.17.0、`@eslint/js` 10.0.1、`typescript-eslint` 8.76.0、`eslint-plugin-react-hooks` 7.1.1、`prettier` 3.10.3 | 检查类型、Hooks 与依赖数组。`typescript-eslint` 的 TypeScript 范围为 `>=4.8.4 <6.1.0`，首期采用 6.0.3 |
| 测试 | `vitest` 5.1.2、`@playwright/test` 1.66.0 | 纯逻辑和契约用 Vitest。多标签、DOM、真实 Worker、资源路径和交互用 Playwright，设备能力另做真机验证 |
| 文件校验 | Node 内置 `fs`、`path`、`crypto` | 复制及 SHA-256 校验无须额外运行库。归档工具待原包格式确认后再确定 |

候选依据包括 [Node 发布记录](https://nodejs.org/dist/index.json)、[React DOM](https://registry.npmjs.org/react-dom/19.3.1)、[Vite React 插件](https://registry.npmjs.org/@vitejs%2fplugin-react/6.3.1)、[typescript-eslint](https://registry.npmjs.org/typescript-eslint/8.76.0)、[Vitest](https://registry.npmjs.org/vitest/5.1.2) 的版本及依赖声明。浏览器支持范围按现有上级环境和真机矩阵确定，工具链的 Node 版本不能用来推断浏览器能力。

**先控制直接依赖。** 新 Demo 用多页入口加页内标签，避免路由改变相对路径。状态优先组件 state 和稳定会话引用。首期不引入 Umi、路由库、MobX、Redux、Axios、请求缓存库、事件总线或通用视频播放库。旧 jQuery、YUV、编解码及 UMP 配套文件按原清单加载，禁止混用 npm 新版。

## 五、视频与内存优化顺序

**首轮先查积压和释放。** React 管理界面，解码器与 WASM 的问题需要在媒体链单独验证。离线慢消费对照中，逐帧确认会明显降低绘制吞吐，有界等待队列更值得继续验证。以下是各项的源码依据，实测数值、条件和未测范围见[验证记录](validation.md)，原理和源码练习见[从一帧视频读懂免插件监控](video-monitor.md)。

| 顺序 | 现有证据与待验证问题 | 隔离实验与判断依据 |
| --- | --- | --- |
| 1. 核对每路在途帧 | 多窗口 [Worker](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L1366)支持消费确认 `DEMUX_DATA_ACK`，对应[页面副本](../eSDK_JS/JS_DEV/Multi-Window/html/js/huaweiSDK/ICPSDK_ALL.js#L5652)未看到配套发送。[另一份源码](../eSDK_JS/JS_SDK/NoPlugin/ICPSDK_Dispatch_NoPlugin.js#L1161)有发送逻辑 | 先确认实际走的是 `VideoFrame` 还是 YUV 分支，记录发送、消费、确认、超时与丢帧。获准后对照同版本配套确认机制，核对慢绘制、迟到确认、旧页无确认时的行为 |
| 2. 收齐资源生命周期 | 画面停止后，帧、解码器、音频、定时器、事件和 Worker 可能仍有持有方 | 逐路跟踪创建与销毁，覆盖绘制失败、丢帧、切流、断流和重进。由最后持有者释放或转移 `VideoFrame`，停止单路不得终止其他页仍依赖的共享线程 |
| 3. 减少复制与排队 | [多窗口解码线程](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L688)含临时 I420 像素复制分支。解码可用不等于硬件加速已生效 | 用同一输入比较直接转移帧与复制像素的延迟、CPU 和内存。优先限制已解码待绘制帧，拥塞时处理过期画面。压缩帧有参考依赖，丢弃前要设计关键帧恢复和音画同步 |
| 4. 降低每路线性内存 | 当前多窗口胶水代码中单线程初始线性内存配置为 512 MiB，多线程为 1,024 MiB。WebCodecs 路径也会加载 WASM 处理 RTP | 区分 WASM 线性内存容量、进程常驻内存、JS 堆和显存。先测使用峰值和实例数，再评估拆分轻量组帧模块、延迟加载软解或调整初始内存。需要覆盖内存不足、增长、回退与长稳 |
| 5. 评估更大改动 | [C++ 的 DECODER](../eSDK_JS/WEB_PLAYER/jssdk_media_wasm/web_player_wasm.cpp#L12)及时间戳等有共享状态 | 评估线程复用前先做逐流状态隔离、乱序和串流测试。绘制成为瓶颈再试 OffscreenCanvas。多线程 WASM 单独验证跨源隔离和嵌入影响，默认配置保持不变 |

数据流中，`VideoFrame.close()` 释放当前持有的帧资源，ACK 通知发送方本次消息已消费。二者各有职责。即使确认数正常，也要结合绘制结果和画面延迟判断流畅度。

[隔离实验](../ICP-React/tests/e2e/media-fixture.ts)仅匹配测试页指定的脚本路径、原始 SHA-256 和唯一逻辑片段。建链观察器记录每代连接，异步检查阻止失效采集器和播放器进入同号新通话。待绘帧保护在断链前清空暂存并关闭句柄。轻量组帧仅处理指定的合成 H.264 视频，纯视频压力对照另禁用 WASM 工厂，遇到降级请求即停止。注入点、实验回执和测量工具不进入站点。关闭测试文档后仍然加载整套原文件。

[解码分段计数](../ICP-React/tests/e2e/decode-probe.ts)通过 Playwright 在稳定期首尾读取每个解码线程的数字快照。分别计量解码请求队列、已提交但尚未输出的任务、115 成功转移和页面收帧及绘制。浏览器内部排队只能结合多项数据推断。解码水位、消费确认和[发送窗口](../ICP-React/src/runtime/media/frame-window.ts)是独立对照，默认都关闭。

**怎样判断解码方式。** 当前多窗口 [Worker 的首次初始化](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/video.play.worker.js#L423)只传三个参数，[解码器初始化](../eSDK_JS/JS_DEV/Multi-Window/html/js/worker/webcodecs.js#L50)支持的第四个参数 `forceAcceleration` 在这里没有传入。调试页应分别标出用户选择、实际传给解码器的偏好、浏览器能力探测和实测证据。`prefer-hardware` 仅表达偏好。没有底层证据时，实际硬件加速状态显示未知。

**建议首轮测试口径**为同机、同浏览器、同编解码格式、分辨率、帧率和输入源，固定 1、2、4、9、16 路逐级测量。现场电脑标称 32 GB，**16 路同时监控是常用场景**。同屏与轮巡分别验收，不能用平均帧率替代最慢一路。每个分辨率在相同设备上分别测初始线性内存、播放期进程占用与停流后回落。按[十六路组合压测](build-contract.md#十六路组合压测)先做有内存保护的短测，无法升档时记录缺口。每组预热 5 分钟，稳态 30 分钟，另做 20 轮开停和停止后 5 分钟观察，每组至少复测 3 次。长稳候选再做 8 小时验证。此处是测试设计，未承诺可同时播放的路数。

比较首帧耗时中位数与 P95、实际绘制帧率、积压时长、解码队列、丢帧和恢复时间、CPU/GPU、内存走势与停止后残留。样本不足时列原始值，测不到的指标说明原因。时间差用同一时钟或已校准的时基。模拟页可定位吞吐瓶颈，真实画面、MSP 和设备还需实测。先建立基线和波动范围，再定性能门槛。功能、事件顺序、资源释放任一回归都不能靠帧率提升抵消。

### 免插件候选与原件的组合边界

[组合构建](../ICP-React/build/media-candidate.ts)校验多窗口 .090 后，把页端、RTP 线程、解码线程和播放器作为一组。语音上行必须同时核对本路连接与本次采集器，不能仅凭 cid 判断。组呼换权、点呼重开和同号替换在桥接层决定归属，采集层只管理本代录音与设备。原回调的先后与可重复语义仍由 SDK 持有，React 页面不接管媒体字节。

下行音频沿用原播放器的设备、增益、分析节点和 20 ms 定时器。[PCM 输出](../ICP-React/src/sdk/audio/pcm-output.ts)只接管已核对配置的播放副本。环形队列和浮点工作区按播放器独立，工作区只在同步填充声道时借用。浏览器持有的已排程音频块按次创建，不同路或同号重开都不共用。设备变化清理追赶历史，挂断先摘掉调度器引用再释放节点，最后由原播放器回收设备和定时器。工作区寿命及 [Web Audio 排程](video-monitor.md#43-可以复用哪一段播放内存)与上级媒体透传分别验证。

解码线程继续各自持有独立的 WASM 映射。可选的六文件组合另把同一版本的胶水和 WASM 同时加入清单。初始 64 MiB 对照只改变单线程 Worker，默认页面的内联 WASM 没有缩小。WebCodecs 自身的软件档和 WASM 降级是两条不同路径。前者检查实际像素格式，I420 才能按 112 发紧凑平面，其它原生格式走 115。后者沿用原 128 重建解码线程，保留 RTP 线程和业务连接。详见[本机回退步骤](build-contract.md#六文件组合与回退)和[实测](validation.md#2026-12-19-单线程解码内存与停流)。

[RTP 组帧候选](../ICP-React/src/sdk/wasm/rtp-frame.h)在上述 64 MiB 单线程基础上，改用每路自有的连续输入缓存、分片偏移和可复用输出。停流时清理未成帧尾包，不更改 JS 入口和各路 Worker 的所有权。保留原音频路径与降级。与只改初始内存的对照分开登记，边界与恢复策略见[视频笔记](video-monitor.md#28-还没拼完一帧就停流最后几个包归谁)。

## 六、实施次序与完成条件

| 阶段 | 工作与交付 | 通过条件 |
| --- | --- | --- |
| 0 · 固定样本 | 分入口登记文件、摘要、加载顺序、参数、事件和原 Demo 操作路径，收集可用的脱敏调用样例 | 三套已有组合可区分。单窗口和正式包缺口单独列出。缺正式包不阻塞新 Demo 开发 |
| 1 · 最小可用链路 | 建根工程和多窗口 SDK 页。先模拟，再用配套 `explore_more` 依次调试 `unifiedLogin`、`queryCameras`、`monitorVideo`、`video.release`、`unifiedLogout`，展示请求、响应、持续事件和清理结果 | 原样加载运行文件，首路监控可关闭并重新启动。覆盖拒绝、黑屏定位、双标签主从切换、重复挂载。记录第一组性能数据 |
| 2 · 补齐入口与模式 | 增加独立 UMP 页，核对 `window`、`wssflow` 及各自适用模式。取得单窗口成套基线后增加单窗口页与 `explore_one` 测试 | 各入口互不污染，旧页面照常访问，真实 SDK 与 MSP 链路按模式分别回归 |
| 3 · 扩展业务 | 补齐语音、群组、会议、消息、设备、GIS 等。用旧 Demo 菜单、真实全局方法、事件和上级用例交叉建立覆盖表 | 每项标记已验证、待联调或不适用，并附依据。不能用枚举数量代替 API 覆盖率 |
| 4 · 媒体专项 | 阶段 1 有基线且允许改内部文件后，可与业务迁移分开推进。每次实验只变一个因素 | 输出对照数据、兼容差异、回退结果。合格后再决定是否纳入新运行组合 |
| 5 · 正式交付 | 对照真实交付包，确认构建来源、归档结构、部署路径和上级回归 | 满足[分级验收](build-contract.md#五验收与回退)后才可进入原发布流程 |

已完成样本固定、独立工程、离线监控和单路视频电话与入会演练，独立 UMP 可加载原组件。语音点呼和挂断、加入和退出组呼、发送短信、音量查询、位置订阅和取消已有离线专用表单，参数规则见 [dispatch.ts](../ICP-React/src/services/dispatch.ts)。真实入口仍使用原调用和事件，未逐项验收。后续接入验收需要实际发给上级的完整包、对应部署路径、目标浏览器和典型设备规格。媒体实验与原 SDK 分开，未替换生产算法。
