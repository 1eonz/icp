/** 只认可已读过的 .090 多窗口输入。即使运行锁后续升级，也需人工核对装配位置后再调整本清单。 */
export const bridgeFiles = {
  page: {
    path: 'sdk/multi/js/huaweiSDK/ICPSDK_ALL.js',
    input: '6f8cada74af27c64ee4f995107ed8927a68b85b12655729398d12024cd1e121e',
  },
  transport: {
    path: 'sdk/multi/js/worker/rtp.handle.worker.js',
    input: '03016dba42af96683bdbc54a13e5ae20c32d69910f00e76547081026889ac634',
  },
  decoder: {
    path: 'sdk/multi/js/worker/video.play.worker.js',
    input: 'e031ddeb72eb5dd49e2678e56dfcf501793c63f3be81d0688d523cbf4d44f0ee',
  },
} as const;
