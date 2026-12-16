# 使用示例

```js
import { MspPlayer, loadWasm } from './msp-plugin.js';
// 使用示例
const mymspPlayer = new MspPlayer({
  canvasBox: 'app',
  showControls: true, // 传入参数决定是否显示播放控制栏
  canvasWidth: 2560,
  canvasHeight: 1440
});
console.log('mymspPlayer:', mymspPlayer);

setTimeout(() => {
  mymspPlayer.mount();
}, 2000);

const ws = new WebSocket('ws://localhost:9999');
ws.binaryType = 'arraybuffer';
ws.onmessage = event => {
  // 处理接收到的视频流数据
  const videoData = event.data;
  // ... 进行视频处理和播放
  mymspPlayer.play(videoData);
};
```
