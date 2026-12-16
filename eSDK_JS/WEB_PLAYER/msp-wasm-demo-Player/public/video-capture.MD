# VideoCapture 类文档

## 简介

VideoCapture 类提供了一个方便易用的接口，用于访问用户的摄像头和麦克风，并对获取的媒体数据进行处理和编码。它支持 YUV 和 H.264 两种数据格式，并提供了预览功能和多种错误处理机制。该类依赖于 WebAssembly (Wasm) 进行底层处理，需要预先加载 Wasm 模块。

## 方法

### `constructor(options: VideoCaptureOptions)`

构造函数，用于创建 VideoCapture 实例。

**参数:**

- `options`: 一个对象，包含以下可选参数：
  - `lang`: 语言配置 ('zh' 或 'en')，默认为 'zh'。
  - `onError`: 错误处理回调函数。
  - `onSuccess`: 成功回调函数。
  - `onData`: 媒体数据回调函数。
  - `dataFormat`: 数据格式 (`VideoCapture.COVERT_DATA_FORMAT.YUV` 或 `VideoCapture.COVERT_DATA_FORMAT.H264`)，默认为 `VideoCapture.COVERT_DATA_FORMAT.YUV`。
  - `ssrc`: SSRC 值，默认为 1。
  - `preview`: 是否启用预览，默认为 false。
  - `previewElement`: 预览视频的容器元素 ID。
  - `renderConverterYUV`: 是否渲染转换后的 YUV 数据，默认为 false。
  - `renderConverterYUVBox`: 渲染转换后的 YUV 数据的容器元素 ID。
  - `debugH264AndPcm`: 调试选项，包含 `debug` (是否开启调试), `containerBox` (调试播放器容器 ID), `downloadPCMAndH265` (是否下载 PCM 和 H264 文件)，`rtpARMDataChunks`(是否缓存 RTP 数据)

### `init(options: VideoCaptureInitOptions)`

初始化媒体流。

**参数:**

- `options`: 一个对象，包含以下可选参数：
  - `video`: 是否启用视频，默认为 true。
  - `audio`: 是否启用音频，默认为 true。
  - `videoConstraints`: 视频约束，例如宽度、高度、帧率等。
  - `facingMode`: 摄像头方向 ('user' 或 'environment')，默认为 'user'。

**返回值:**

- `Promise<boolean>`: 初始化是否成功。

### `start(options: object = {})`

开始处理媒体流。

### `stop()`

停止处理媒体流，并清理资源。 包括停止媒体流，关闭编码器和音频上下文，下载保存的 PCM,H264,AMR 数据。

### `handleMediaError(error: Error)`

处理媒体错误。

### `handleError(messageKey: string, error: Error = null)`

处理错误，并调用 `onError` 回调函数。

### `handleSuccess(messageKey: string)`

处理成功，并调用 `onSuccess` 回调函数。

### `defaultErrorHandler(message: string, error: Error)`

默认的错误处理函数。

### `defaultSuccessHandler(message: string)`

默认的成功处理函数。

### `defaultDataHandler(data: any)`

默认的媒体数据处理函数。

### `setWasmLog(logType: number = 102, switchValue: number = 1)`

设置 Wasm 日志打印开关。

### `getDevices()`

获取可用的媒体设备列表。

### `pauseAudio()`

暂停或恢复音频捕获。

### `pauseVideo()`

暂停或恢复视频捕获。

## 静态属性

| 属性名               | 类型   | 说明                    |
| -------------------- | ------ | ----------------------- |
| `MESSAGES`           | object | 多语言错误消息          |
| `COVERT_DATA_FORMAT` | object | 支持的数据格式          |
| `MEDIA_TYPE`         | object | 媒体类型 (VIDEO, AUDIO) |

## 使用示例

```javascript
import { VideoCapture } from './video-capture.js';

const videoCapture = new VideoCapture({
  lang: 'zh',
  dataFormat: VideoCapture.COVERT_DATA_FORMAT.YUV,
  preview: true,
  previewElement: 'preview-box',
  renderConverterYUV: true,
  renderConverterYUVBox: 'yuv-canvas-box',
  debugH264AndPcm: {
    debug: true,
    containerBox: 'yuv-canvas-box-1',
    downloadPCMAndH265: true
  }
});

videoCapture
  .init({
    video: false,
    audio: true,
    // audio: {
    //   sampleRate: 8000,
    //   channels: 1
    // },
    // 注意：此处的宽高因为受限摄像头的影响，所以建议使用`const supportedConstraints = await VideoCapture.getSupportedConstraints();`获取最佳分辨率然后按照自己的宽高比进行设置。不能大于得到的最大宽、高
    videoConstraints: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 }
    },
    facingMode: 'user' // 使用前置摄像头
  })
  .then(() => {
    videoCapture.start();
  })
  .catch(error => {
    console.error('VideoCapture initialization failed:', error);
  });

// 停止捕获
// videoCapture.stop();
```

请确保在你的 HTML 文件中包含一个 id 为 `preview-box`, `yuv-canvas-box`, `yuv-canvas-box-1` 的容器元素。

`preview-box` 用于视频预览，`yuv-canvas-box` 用于显示 YUV 数据，`yuv-canvas-box-1` 用于调试 H264 和 PCM 数据的播放。

你需要根据实际情况调整这些 ID。

这个例子展示了如何初始化和启动 VideoCapture，以及如何处理错误。

`stop()` 方法用于停止捕获并释放资源。 记得在合适的时候调用 `stop()` 方法。

这个文档详细描述了`VideoCapture`类的使用方法，包括构造函数、方法、属性和静态属性。

它还提供了一个完整的代码示例，方便用户快速上手。 请注意，这个类依赖于`video-player.js`, `constants.js`, `webgl.js` 和 `uuid`库。 你需要确保这些库已正确引入。
