/**
 * 多窗口联调文档的模拟视频源。仅在用户打开开关后接管本页设备请求。
 * 视频由页面线程绘制为 640×360 彩条，浏览器每秒最多采集 15 帧，后续编码、预览和发送仍由 SDK 持有。
 * 音频按原约束申请真实设备，既不伪造麦克风，也不把单纯的视频请求变成麦克风权限弹窗。
 */
const width = 640;
const height = 360;
const fps = 15;

/** 每个页面独占一份设备入口。异步授权期间关闭再打开时，旧请求不能借用新一代画布。 */
export function createFakeCamera() {
  let restore: (() => void) | undefined;
  let timer: number | undefined;
  const videos = new Set<MediaStreamTrack>();

  /** 只停止本页的绘制。浏览器主动 stop 不发送 ended 事件，绘制前还要检查轨道的真实状态。 */
  function stopPainting() {
    window.clearInterval(timer);
    timer = undefined;
  }

  /** 同一代的各路调用各自领取独立视频轨，复用画布；最后一条轨道退出后暂停刷新。 */
  function enable() {
    if (restore) return;
    const devices = navigator.mediaDevices;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function' || typeof devices?.getUserMedia !== 'function')
      throw new Error('浏览器缺少视频采集能力');
    const original = devices.getUserMedia;
    const descriptor = Object.getOwnPropertyDescriptor(devices, 'getUserMedia');

    /** 合成画面附本地时钟，便于判断远端看到的是持续变化的视频还是旧帧。 */
    const paint = () => {
      for (const track of videos) if (track.readyState === 'ended') videos.delete(track);
      if (!videos.size) return stopPainting();
      const seconds = performance.now() / 1000;
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = 'hsl(' + ((i * 30 + seconds * 60) % 360) + ', 85%, 50%)';
        ctx.fillRect(Math.floor((i * width) / 12), 0, Math.ceil(width / 12), height);
      }
      ctx.fillStyle = '#fff';
      ctx.fillRect(130, 156, 380, 48);
      ctx.fillStyle = '#111';
      ctx.font = '26px monospace';
      ctx.fillText('ICP DEMO ' + new Date().toISOString().slice(11, 23), 146, 189);
    };

    /** 纯音频请求直接转发。授权迟到或画布创建失败时归还尚未交到 SDK 手中的全部轨道。 */
    const capture = async (constraints?: MediaStreamConstraints) => {
      if (!constraints?.video) return original.call(devices, constraints);
      const stream = constraints.audio
        ? await original.call(devices, { video: false, audio: constraints.audio })
        : new MediaStream();
      let track: MediaStreamTrack | undefined;
      try {
        if (devices.getUserMedia !== capture) throw new DOMException('模拟摄像头已关闭', 'AbortError');
        track = canvas.captureStream(fps).getVideoTracks()[0];
        if (!track) throw new Error('未取得模拟视频轨道');
        stream.addTrack(track);
        videos.add(track);
        paint();
        timer ??= window.setInterval(paint, 1000 / fps);
        return stream;
      } catch (error) {
        if (track) {
          videos.delete(track);
          track.stop();
        }
        for (const audio of stream.getAudioTracks()) audio.stop();
        throw error;
      }
    };
    devices.getUserMedia = capture;
    restore = () => {
      // 开启后若宿主另行接管过入口，不能用旧引用覆盖它。原方法来自原型时删除本页覆盖即可。
      if (devices.getUserMedia !== capture) return;
      if (descriptor) Object.defineProperty(devices, 'getUserMedia', descriptor);
      else Reflect.deleteProperty(devices, 'getUserMedia');
    };
  }

  /** 关闭和离页共用。只停止模拟视频轨，已经移交的真实麦克风仍由 SDK 的挂断流程归还。 */
  function disable() {
    if (!restore) return;
    restore();
    restore = undefined;
    stopPainting();
    for (const track of videos) track.stop();
    videos.clear();
  }

  return { enable, disable };
}
