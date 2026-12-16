我将为您编写一个详细的 Markdown 文档，介绍这个播放器库的使用方法。

# MSP Player SDK 使用文档

## 目录

- [安装](#安装)
- [基础使用](#基础使用)
- [API 参考](#api-参考)
  - [构造函数](#构造函数)
  - [实例方法](#实例方法)
  - [静态属性](#静态属性)

## 安装

```javascript
import { MspPlayer, loadWasm } from 'msp-player';
```

## 基础使用

```javascript
// 创建播放器实例
const player = new MspPlayer({
  containerBox: document.getElementById('player-container'),
  onLoadingSuccess: () => console.log('加载成功'),
  onLoadingFailed: () => console.log('加载失败')
});

// 挂载播放器
player.mount();

// 播放视频流
player.play(videoData); // videoData 需要是 ArrayBuffer 类型
```

## API 参考

### 构造函数

#### 参数对象属性

| 参数名           | 类型           | 必填 | 默认值 | 说明                         |
| ---------------- | -------------- | ---- | ------ | ---------------------------- |
| containerBox     | Element/String | 是   | -      | 播放器容器元素或元素 ID      |
| onLoadingSuccess | Function       | 否   | ()=>{} | Wasm 加载成功回调            |
| onLoadingFailed  | Function       | 否   | ()=>{} | Wasm 加载失败回调            |
| onPlay           | Function       | 否   | ()=>{} | 播放回调                     |
| onPause          | Function       | 否   | ()=>{} | 暂停回调                     |
| onStop           | Function       | 否   | ()=>{} | 停止回调                     |
| isMock           | Boolean        | 否   | false  | 是否使用模拟数据             |
| canvasWidth      | Number         | 否   | 1920   | 画布宽度                     |
| canvasHeight     | Number         | 否   | 1080   | 画布高度                     |
| showControls     | Boolean        | 否   | true   | 是否显示控制栏               |
| rtpConfig        | Object         | 否   | {}     | RTP 配置                     |
| videoFormat      | String         | 否   | 'h264' | 视频格式，支持'h264'或'h265' |

#### playerConfig 配置

```javascript
{
  lang: 'zh-CN',  // 语言设置
  playConfig: {
    forceWasm: false,  // 是否强制使用Wasm解码
    renderMode: MspPlayer.RENDER_MODE.CANVAS  // 渲染模式
  },
  audioConfig: {
    inputCodec: 'Int16',  // 音频编码
    channels: 1,  // 声道数
    sampleRate: 8000,  // 采样率
    flushTime: 100,  // PCM缓冲时间（注意：不要太短，否则PCM数据跟不上可能会导致卡顿。不要太长，太长的话会有延迟）
    audioVolume: 0.5  // 音量
  },
  mediaMode: {
    video: true,  // 是否启用视频
    audio: true   // 是否启用音频
  }
}
```

### 实例方法

#### mount()

挂载播放器到容器元素。必须在实例化后第一个调用，且只需调用一次。

```javascript
player.mount();
```

#### play(videoOriginData)

播放视频流数据。

参数：

- videoOriginData: ArrayBuffer - 视频流数据

```javascript
player.play(videoData);
```

#### pause()

切换播放/暂停状态。

```javascript
player.pause();
```

#### stop()

停止播放并释放资源。停止后需要重新实例化才能继续播放。

```javascript
player.stop();
```

#### volume(audioVolume)

设置音量。

参数：

- audioVolume: Number - 音量值（>=0）

```javascript
player.volume(0.5);
```

#### getVolume()

查询音量。


```javascript
player.getVolume();
```

#### scan(width, height)

修改视频帧渲染尺寸。

参数：

- width: Number - 宽度
- height: Number - 高度

```javascript
player.scan(1280, 720);
```

### 静态属性

#### RENDER_MODE

渲染模式枚举：

- CANVAS: 使用 Canvas 渲染
- VIDEO: 使用 Video 标签渲染（当前不支持）

```javascript
MspPlayer.RENDER_MODE.CANVAS;
MspPlayer.RENDER_MODE.VIDEO;
```

Would you like me to explain any specific part in more detail?
