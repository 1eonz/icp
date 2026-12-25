/**
 * 在独立上级页走组合版 3003/3006 入口和原播放器，检查合成图的真实像素范围。
 * 只替代采集器和已打开的连接，不申请终端设备或连接平台。传入白色 I420，测量上下黑边。
 */
interface ConferencePlayer {
  canvas: HTMLCanvasElement;
  mount(): void;
  stop(): void;
}

interface ConferenceHost {
  localConfig: { videoResizeMode: number; decodeType: number };
  localDispatch: {
    noplugin: {
      hanndleData_3003_3006(owner: object, message: object, config: object): Promise<ConferencePlayer | null>;
    };
  };
  VideoCapture: unknown;
  drawWindow(owner: object, player: ConferencePlayer, packet: object, frame: null): boolean;
  releaseMediaSdkServerWs(owner: object): void;
}

/** 1920×1080 白图以 927 CSS 像素显示时应约高 521 像素。同步读取画布，避免浏览器合成后丢弃绘图缓冲。 */
export async function measureConferenceWindow() {
  const host = window as unknown as ConferenceHost;
  const { localConfig, localDispatch, VideoCapture } = host;
  const saved = { videoResizeMode: localConfig.videoResizeMode, decodeType: localConfig.decodeType };
  const data = new Uint8Array((1920 * 1080 * 3) / 2);
  data.fill(235, 0, 1920 * 1080);
  data.fill(128, 1920 * 1080);
  const packet = { data, size: data.length, pts: 0, width: 1920, height: 1080 };
  const target = document.createElement('canvas');
  target.width = 927;
  target.height = 640;
  const context = target.getContext('2d', { willReadFrequently: true })!;
  const results = [];
  // 与现场相同的全局铺满设置。采集方法只满足真实开通流程，不使用麦克风、摄像头或上传通道。
  localConfig.videoResizeMode = 1;
  localConfig.decodeType = 1;
  host.VideoCapture = class {
    init() {}
    start() {}
    stop() {}
  };
  try {
    for (const scenario of [
      { rsp: 3003, callType: 8 },
      { rsp: 3006, callType: 8 },
      { rsp: 3003, callType: 8, mode: '1' },
      { rsp: 3006, callType: 8, mode: 0 },
      { rsp: 3003, callType: 4 },
    ]) {
      const cid = 601 + results.length;
      const box = document.createElement('div');
      box.id = 'conference-host-' + cid;
      box.style.cssText = 'width:927px;height:640px';
      document.body.appendChild(box);
      const owner = { cid, readyState: 1, busnessType: 'audioAndVideo', videoPlayers: [] as ConferencePlayer[] };
      const windowInfos: { playerContainerID: string; videoResizeMode?: string | number } = {
        playerContainerID: box.id,
      };
      if (scenario.mode !== undefined) windowInfos.videoResizeMode = scenario.mode;
      try {
        const player = await localDispatch.noplugin.hanndleData_3003_3006(
          owner,
          {
            cid,
            rsp: scenario.rsp,
            call: { callType: scenario.callType },
            callStatusMgr: { VIDEO: 1, MONITOR: 4, VIDEOCONF: 8 },
            fmt: '4',
            videopttype: '102',
            audio: '0',
            video_ssrc: 510000,
            audio_ssrc: 510001,
            windowInfos,
          },
          {},
        );
        if (!player) throw new Error('合成会议窗口未开通');
        owner.videoPlayers.push(player);
        player.mount();
        await new Promise(requestAnimationFrame);
        if (!host.drawWindow(owner, player, packet, null)) throw new Error('会议画布未绘制');
        // 归一到 CSS 尺寸。两个边缘都必须有白色内容，排除缩小后仅居中显示一块白图的错误实现。
        context.fillStyle = 'black';
        context.fillRect(0, 0, 927, 640);
        context.drawImage(player.canvas, 0, 0, 927, 640);
        const column = context.getImageData(463, 0, 1, 640).data;
        const lit = Array.from({ length: 640 }, (_, y) => column[4 * y]! > 128);
        results.push({
          top: lit.indexOf(true),
          bottom: 639 - lit.lastIndexOf(true),
          height: lit.filter(Boolean).length,
          edges: [1, 925].every((x) => context.getImageData(x, 320, 1, 1).data[0]! > 128),
        });
      } finally {
        host.releaseMediaSdkServerWs(owner);
        box.remove();
      }
    }
  } finally {
    Object.assign(localConfig, saved);
    host.VideoCapture = VideoCapture;
  }
  return results;
}
