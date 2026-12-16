const WebSocket = require('ws');
const dgram = require('dgram');

// 创建 WebSocket 服务器，监听 9999 端口
const wss = new WebSocket.Server({ port: 9999 });

// 创建 UDP 服务器接收 RTP 流
const udpServer = dgram.createSocket('udp4');

// 存储所有连接的 WebSocket 客户端
const clients = new Set();

// 处理 WebSocket 连接
wss.on('connection', ws => {
  console.log('新的 WebSocket 客户端连接');

  // 将新客户端添加到集合中
  clients.add(ws);

  // 处理客户端断开连接
  ws.on('close', () => {
    console.log('客户端断开连接');
    clients.delete(ws);
  });

  // 处理错误
  ws.on('error', error => {
    console.error('WebSocket 错误:', error);
    clients.delete(ws);
  });
});

// 处理 UDP/RTP 数据
udpServer.on('message', (msg, rinfo) => {
  // 验证是否是有效的 RTP 包 (假设 RTP 包最小为 12 字节)
  if (msg.length >= 12) {
    // 向所有连接的 WebSocket 客户端广播数据
    clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(msg);
        } catch (err) {
          console.error('向客户端发送数据失败:', err);
          clients.delete(client); // 如果发送失败，则移除客户端
        }
      } else {
        clients.delete(client); // 移除断开的客户端
      }
    });
  } else {
    console.warn('收到无效的 RTP 数据包');
  }
});

// 启动 UDP 服务器，监听 1234 端口
udpServer.bind(1234, () => {
  console.log('UDP 服务器监听在端口 1234');
});

// 处理 UDP 错误
udpServer.on('error', err => {
  console.error('UDP 服务器错误:', err);
  udpServer.close(); // 关闭服务器
});

// WebSocket 服务器启动信息
console.log('WebSocket 服务器运行在 ws://localhost:9999');
