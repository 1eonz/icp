/**
 * WebSocketManager
 * @param {string} url - WebSocket URL
 */
export class WebSocketManager {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.handlers = {
      onmessage: null,
      onerror: null,
      onclose: null
    };
  }

  connect() {
    this.ws = new WebSocket(this.url);
    // 设置 binaryType
    this.ws.binaryType = 'arraybuffer';

    // 使用箭头函数保持 this 指向
    this.ws.onmessage = event => this.handleMessage(event);
    this.ws.onerror = error => this.handleError(error);
    this.ws.onclose = () => this.handleClose();
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
    }
  }

  handleMessage(event) {
    if (this.handlers.onmessage) {
      this.handlers.onmessage(event);
    }
  }

  handleError(error) {
    if (this.handlers.onerror) {
      this.handlers.onerror(error);
    }
  }

  handleClose() {
    if (this.handlers.onclose) {
      this.handlers.onclose();
    }
  }

  setOnMessageHandler(handler) {
    this.handlers.onmessage = handler;
  }

  setOnErrorHandler(handler) {
    this.handlers.onerror = handler;
  }

  setOnCloseHandler(handler) {
    this.handlers.onclose = handler;
  }
}

/*
使用示例
const wsManager = new WebSocketManager('ws://127.0.0.1:9999');

wsManager.setOnMessageHandler(event => {
  // 处理接收到的视频流数据
  console.log('WebSocket 接收到消息:', event.data);
  const videoData = event.data;
  // ... 进行视频处理和播放
});

wsManager.setOnErrorHandler(error => {
  console.error('WebSocket 错误:', error);
});

wsManager.setOnCloseHandler(() => {
  console.log('WebSocket 连接已关闭');
});

wsManager.connect();
 */
