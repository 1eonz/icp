---
name: icp-sdk-compat
description: 在 ICP 工程中追踪或验证 ICPSDK、UMP、SharedWorker、服务器与 MSP 通信、免插件解码、React 接入和旧交付物兼容性。适用于分析、改动和回归计划，纯文案或无关通用 React 问题可跳过。
---

# ICP 兼容性检查

从实际加载的 HTML 或上级接入示例开始。下面路径相对 `eSDK_JS/`。只检查本次变更影响的链路。只读任务结合源码说明原理和待验证项，不修改业务文件。

## 选定基线

- 多窗口调试入口 `JS_DEV/Multi-Window/html/index.html`，参数样例 `js/datasets/`，调用与注册在 `js/script.js`。单窗口入口 `JS_DEV/src/index.html` 配合 `JS_SDK/ICPSDK.js`，并非所有文件都已就位。
- UMP 源入口 `JS_UMP_SDK/ump-demo/html/index.html` 和 `js/huaweiSDK/UMP_JS_SDK.js`。分别核对 `JS_DEV/ump`、`JS_DEV/Multi-Window/html/ump`，不要按同名或显示版本判定相同。README 和实现有分歧时查实际调用方。
- 记录当前入口实际加载的 SDK、Worker、播放器、WASM、样式、语言和辅助脚本的相对路径、版本、长度及 SHA-256。有正式交付样本时以该样本验证兼容。若只有备份，标为候选基线。

## 追踪一次调用及后续事件

1. 页面 API 在 `JS_SDK/JSSDK_interface/ICPSDK_ALL.js`。从 `dispatch.<域>.<方法>` 追到 `ReqEnum` 和 `sendMsg2ShareWorker`。同时检查参数预处理、原对象写入、同步失败和直连路径。某些本地操作不经 Worker。
2. 查 `JS_SDK/ICPSDK_Worker.js` 的页面握手、`treatmentList` 实际 action 和对应业务实现 `ICPSDK_Auth.js`、`ICPSDK_Dispatch_*.js`。核对 `type/operateId/tabPageId/value/funcId`、主页面登录限制、事件订阅与页面退出后的路由。注册时区分同名回调覆盖、持续订阅和一次响应。
3. 多窗口传输看 `ICPSDK_UMP.js` 的 URL、XHR 和 MSP 通知，`ICPSDK_Dispatch_WebSocket.js` 的远端通知与本地服务，`ICPSDK_Dispatch_Event.js` 的业务转换，`ICPSDK_Util.js` 的呼叫状态。区分 SDK Server 的通知、本机 MSP 命令和免插件媒体 WSS。保留 `reqId`、`cid`、`rsp` 的位置和类型，按事件核对真实载荷，不套统一响应模板。
4. 例如 `monitorVideo` 的多窗口常规路径为操作 301，服务端 `PUT /sdkserver/v1/video/{isdn}`，`opt` 为 `monitor`，`reqId` 在 `param` 内。接口回执、接通通知和视频首帧是不同时间点。重复容器本地拒绝和多窗口重复监控拒绝分别验证。不可把这些结果折成一次成功。
5. 涉及播放、采集、监控、解码、内存或重连时，再读 [媒体专项检查](references/media.md)。

## 注释与学习验收

- 维护代码时，从调用方沿正常、异常和释放路径检查中文注释。解释协议字段的单位、枚举含义、默认值、回调次数及兼容原因。代码只读任务用源码位置和原理说明代替编辑。
- 媒体链路改动按 [媒体专项检查](references/media.md) 核对数据形态、所有权和时间单位。对外讲解可从工作区的 [视频学习笔记](../../../docs/video-monitor.md) 起步，选与本次改动有关的一段展示输入、处理、输出和验证。

## 配套验证

- React 接入时，让一个页面级桥接器负责原生注册，组件只退订自己的监听。确认初始化就绪时机、SDK 对配置和请求对象的写入。检查 `isDemo`、`registerEvent`、jQuery、`ump-demo-version`、语言表和容器依赖。不要假设 UMP 与裸 SDK 可随意重复构造。
- 原脚本入口加载 `js/huaweiSDK/ICPSDK_ALL.js` 和 `js/huaweiSDK/worker.js`。播放器是 **`js/msp-plugin.js`**，与 `huaweiSDK` 目录同级。检查 `js/worker/`、`wasm/sdk.js`、`wasm/sdk.wasm` 及原包中的多线程目录、AMR、YUV、UMP 的 CSS 和语言资源。按实际 HTML 基址和模块相对路径验证子路径部署、MIME、加载顺序与 Worker 类型。
- `JS_SDK/build_ump.bat` 说明多窗口页面拼接及资源复制关系。区分 `ICPSDK_Worker.js` 源和 `worker.js` 产物。文件重新生成前对比入口与产物，不把 Demo 临时实验或拼接文件当成唯一源码。
- 只选适用用例。服务改动比较脱敏前后样本的 URL、方法、字段类型、缺省、错误及事件顺序。页面改动检查旧 HTML 加载、切换、双标签、关闭与重新进入。UMP 改动检查新旧别名和自定义样式。验证结果列出基线、受影响文件、已测行为、剩余风险与回退点。
