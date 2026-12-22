/** 多窗口铃声的起停、音量和文件选择。相对路径与原音效表保持一致。 */
ICPSDK_Dispatch_NoPlugin.prototype.playRingtone = function (param) {
  if (undefined == param || null == param) {
    cloudICP.util.log({ logLevel: 'error', playStone: 'param is invalid' });
    return;
  }
  if (undefined == param['cid']) {
    cloudICP.util.log({ logLevel: 'error', playStone: 'cid is invalid' });
    return;
  }
  if (undefined == param['stoneType']) {
    cloudICP.util.log({ logLevel: 'error', playStone: 'stoneType is invalid' });
    return;
  }
  // 同 cid 重复播放前，先清理旧条目
  this.closeRingtone(param.cid);
  // 创建音频上下文
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const audioContext = new AudioContext();

  // 创建音频元素
  const audioElement = document.createElement('audio');
  audioElement.id = 'audio' + param.cid;
  audioElement.src = buildStoneList()[param.stoneType];
  audioElement.loop = true;
  audioElement.dataset.cid = param.cid;
  if (
    cloudICP.ringVolume == undefined ||
    isNaN(Number(cloudICP.ringVolume)) ||
    cloudICP.ringVolume == '' ||
    cloudICP.ringVolume == null
  ) {
    cloudICP.ringVolume = 50;
  }
  audioElement.volume = cloudICP.ringVolume / 100;

  const item = { cid: param.cid, audioElement, audioContext };
  ringingList.push(item);
  try {
    item.source = audioContext.createMediaElementSource(audioElement);
    item.source.connect(audioContext.destination);
    if (param.stoneType != 'In' && param.stoneType != 'ringback') {
      // 音频时长单位为秒。保留两遍播完的旧时长，旧元数据和已排队的定时器只允许关闭原对象。
      item.loaded = () => {
        if (!ringingList.includes(item) || item.timer != null) return;
        item.timer = setTimeout(() => stopRingtone(item), audioElement.duration * 2 * 1000);
      };
      audioElement.addEventListener('loadedmetadata', item.loaded, { once: true });
    }
    const failed = () => stopRingtone(item);
    if (audioContext.state === 'suspended') audioContext.resume()?.catch?.(failed);
    audioElement.play()?.catch?.(failed);
  } catch (error) {
    stopRingtone(item);
    throw error;
  }
};

/** 先从活动列表摘除，再断开该次播放的定时器、监听和声卡。close 尚未完成时也可以安全重拨。 */
function stopRingtone(item) {
  const index = ringingList.indexOf(item);
  if (index < 0) return;
  ringingList.splice(index, 1);
  clearTimeout(item.timer);
  const failed = () => cloudICP.util.log({ logLevel: 'error', closeRingtone: 'Failed to stop ringing' });
  try {
    icpMediaLifecycle.finishMediaCleanup([
      () => {
        if (item.loaded) item.audioElement.removeEventListener('loadedmetadata', item.loaded);
      },
      () => item.audioElement.pause(),
      () => item.source?.disconnect?.(),
      () => item.audioContext.close()?.catch?.(failed),
      () => item.audioElement.remove(),
    ]);
  } catch {
    failed();
  }
}

/** 按旧规则同时支持数字及字符串通话号。快照避免清理回调里同号重开后误关新铃声。 */
ICPSDK_Dispatch_NoPlugin.prototype.closeRingtone = function (cid) {
  if (cid == null) {
    cloudICP.util.log({ logLevel: 'error', closeRingtone: 'cid is invalid' });
    return;
  }
  ringingList.filter((item) => item.cid == cid).forEach(stopRingtone);
};

/**
 * 设置振铃音量
 * @param {String} cid
 * @param {String} volume
 * @returns
 */
ICPSDK_Dispatch_NoPlugin.prototype.setStoneVolume = function (volume) {
  if (undefined == volume || null == volume) {
    cloudICP.util.log({ logLevel: 'error', setStoneVolume: 'volume is invalid' });
    return;
  }
  if (Number(volume) <= 100 && Number(volume) >= 0) {
    ringingList.forEach((item) => {
      item.audioElement.volume = Number(volume) / 100;
    });
  } else {
    cloudICP.util.log({ logLevel: 'error', closeRingtone: 'The volume setting is not within the correct range.' });
  }
};

/** 将原分辨率档位映射为宽高像素，未登记的标识仍返回 undefined。 */
ICPSDK_Dispatch_NoPlugin.prototype.getFmt = function (fmt) {
  const rMaps = {
    0: { width: 176, height: 144 },
    1: { width: 352, height: 288 },
    2: { width: 640, height: 480 },
    3: { width: 1280, height: 720 },
    4: { width: 1920, height: 1080 },
    5: { width: 2560, height: 1440 },
    6: { width: 4096, height: 2160 },
    7: { width: 640, height: 480 },
  };
  return rMaps[fmt];
};
