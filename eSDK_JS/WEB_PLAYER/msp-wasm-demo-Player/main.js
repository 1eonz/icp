import { MspPlayer, VideoCapture } from './lib/main';

const appDiv = document.querySelector('#app');
const createPlayerBtn = document.getElementById('createPlayer');
const mountPlayerBtn = document.getElementById('mountPlayer');
const scanBtn = document.getElementById('scan');
const setVolumeBtn = document.getElementById('setVolume');

let mymspPlayer = null;
const playerBox = document.querySelector('#video-player-box');
playerBox.style.display = 'block';
const captureBox = document.querySelector('#video-capture-box');
captureBox.style.display = 'none';

const toggleBtn = document.getElementById('toggle-btn');
toggleBtn.onclick = () => {
  if (playerBox.style.display == 'block') {
    playerBox.style.display = 'none';
    captureBox.style.display = 'block';
  } else {
    captureBox.style.display = 'none';
    playerBox.style.display = 'block';
  }
};

document.addEventListener('DOMContentLoaded', function () {
  const playerBtnsBox = document.querySelector('.btn-box');
  playerBtnsBox.style.pointerEvents = 'all';
});

createPlayerBtn.onclick = () => {
  mymspPlayer = new MspPlayer({
    containerBox: 'app',
    showControls: true, // 传入参数决定是否显示播放控制栏
    rtpConfig: { cid: 1 },
    videoFormat: 'h264', // h264 或 h265，目前仅支持这两个
    playerConfig: {
      playConfig: {
        forceWasm: false,
        videoResizeMode: '0'
      },
      // 可以指定播放音频/视频，二者至少指定一个
      mediaMode: {
        video: true,
        audio: true
      }
    }
  });
  console.log('mymspPlayer',mymspPlayer)
};

const checkMspPlayer = () => {
  if (mymspPlayer) {
    appDiv.style.display = 'block';
  } else {
    appDiv.style.display = 'none';
  }
};
mountPlayerBtn.onclick = () => {
  mymspPlayer?.mount();
  checkMspPlayer();
};

const audioBtn = document.getElementById('getAudio');
const audioBtnClose = document.getElementById('getAudioClose');
let playerWs = null;
audioBtn.onclick = () => {
  playerWs = new WebSocket('ws://localhost:9999');
  playerWs.binaryType = 'arraybuffer';
  playerWs.onmessage = event => {
    // 处理接收到的视频流数据
    const videoData = event.data;
    // ... 进行视频处理和播放
    mymspPlayer.play(videoData);
  };
};

audioBtnClose.onclick = () => {
  playerWs?.close();
  mymspPlayer.stop(1);
  mymspPlayer = null;
  checkMspPlayer();
};

scanBtn.onclick = () => {
  console.log('mymspPlayer',mymspPlayer)
  if(mymspPlayer && mymspPlayer.glHeight > 500)
  mymspPlayer.scan(mymspPlayer.glWidth/2, mymspPlayer.glHeight/2);
}

setVolumeBtn.onclick = () => {
  console.log('设置音量')
  const volume = document.getElementById('playerVolume').value;
  mymspPlayer.volume(Number(volume));
}

// -------------------------------------录像设置
const captureStartBtn = document.getElementById('capture-start');
const captureStopBtn = document.getElementById('capture-stop');
const captureMuteMicBtn = document.getElementById('capture-muteMic');
const captureUnmuteMicBtn = document.getElementById('capture-unmuteMic');

let videoCapture = null;
captureStartBtn.onclick = async () => {
  // 获取最佳分辨率，以防止摄像头不支持传入的分辨率
  const supportedConstraints = await VideoCapture.getSupportedConstraints();
  const deviceList = await VideoCapture.getDevices();
  console.log('Supported constraints:', supportedConstraints);
  console.log('Supported 1:', deviceList);
  console.time('videocapture');
  videoCapture = new VideoCapture({
    // 设置语言为中文
    lang: 'zh',
    // 设置数据格式（可选 YUV 或 H264）
    dataFormat: VideoCapture.COVERT_DATA_FORMAT.H264,
    // 处理错误
    onError: (message, error) => {
      console.error('采集错误:', message, error);
    },
    // 处理成功
    onSuccess: message => {
      console.log('操作成功:', message);
    },
    // 处理媒体数据
    onData: videoData => {
      console.log('收到视频数据1:', typeof videoData);
      // mymspPlayer.play(videoData);
    },
    previewElement: 'media-capture-box',
    preview: true,
    renderConverterYUV: true,
    renderConverterYUVBox: 'yuv-canvas-box',
    debugH264AndPcm: {
      // 是否开启调试，如果是的话，就会自动将编码获取到的RTP用MSPPlayer播放，含音频、视频
      debug: true,
      // 调试播放器要用的容器
      containerBox: 'yuv-canvas-box-1',
      // 是否下载JS转换的PCM和H264/H265,，下载后可以用ffplay播放
      // H264: ffplay -i recorded_video_1733384015610.h264
      // PCM: ffplay -ac 1 -ar 8000 -f s16le recorded_audio_1733384015607.pcm 注意采样率和通道数必须对
      downloadPCMAndH265: true,
      // 是否下载WASM返回的AMR数据
      rtpARMDataChunks: false
    },
    ssrcVideo: 1,
    ssrcAudio: 1
  });
  console.timeEnd('videocapture');
  const { audioDevices, videoDevices } = deviceList;
  // const { frameRate, width } = supportedConstraints;
  // console.log('wj  ', {
  //   width: width.max, // 使用支持的最大宽度
  //   height: (width.max * 9) / 16, // 使用支持的最大高度
  //   frameRate: { ideal: frameRate?.max || 30 }
  // });
  // 初始化并开始采集
  console.time('videocapture2');
  await videoCapture.init({
    video: videoDevices.length > 0,
    audio: audioDevices.length > 0,
    // audio: {
    //   sampleRate: 44100,
    //   channels: 1
    // },
    videoConstraints: {
      width: {ideal: width.max || 1280}, // 使用支持的最大宽度
      height: {ideal: (width.max * 9) / 16 || 720}, // 使用支持的最大高度
      frameRate: { ideal: frameRate?.max || 30 }
    },
    facingMode: 'user' // 使用前置摄像头
  });
  videoCapture.setWasmLog();
  console.timeEnd('videocapture2');

  videoCapture.start();
};

captureStopBtn.onclick = () => {
  videoCapture.stop();
};

captureMuteMicBtn.onclick = () => {
  console.log('麦克风');
  videoCapture.muteMic();
};

captureUnmuteMicBtn.onclick = () => {
  console.log('麦克风');
  videoCapture.unmuteMic();
}
