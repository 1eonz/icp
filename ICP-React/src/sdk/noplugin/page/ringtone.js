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

  // 连接声源
  const source = audioContext.createMediaElementSource(audioElement);
  // 连接到扬声器
  source.connect(audioContext.destination);

  // 播放
  if (audioContext.state == 'suspended') {
    audioContext.resume();
  }
  audioElement.play();
  const ringstoneObj = {
    cid: param.cid,
    audioElement: audioElement,
    audioContext: audioContext,
  };
  ringingList.push(ringstoneObj);

  // 非振铃音和回铃音，循环播放两遍后挂断
  if (param.stoneType != 'In' && param.stoneType != 'ringback') {
    const loopCount = 2;
    let duration = null;
    audioElement.addEventListener('loadedmetadata', () => {
      duration = audioElement.duration;
      let timeoutId = setTimeout(
        () => {
          cloudICP.dispatch.noplugin.closeRingtone(param.cid.toString());
          clearTimeout(timeoutId);
        },
        duration * loopCount * 1000,
      );
    });
  }
};

// 删除提示音
ICPSDK_Dispatch_NoPlugin.prototype.closeRingtone = function (cid) {
  if (undefined == cid || null == cid) {
    cloudICP.util.log({ logLevel: 'error', closeRingtone: 'cid is invalid' });
    return;
  }
  // 停止并清理该 cid 的所有条目（先同步收集再逐个关闭，避免异步清理导致的死循环）
  const targets = ringingList.filter((e) => e.cid == cid);
  targets.forEach((item) => {
    // 暂停播放，销毁音频上下文
    item.audioElement.pause();
    item.audioContext
      .close()
      .then(() => {
        item.audioElement.remove();
        const index = ringingList.indexOf(item);
        if (index > -1) {
          ringingList.splice(index, 1);
        }
      })
      .catch((err) => {
        item.audioElement.remove();
        const index = ringingList.indexOf(item);
        if (index > -1) {
          ringingList.splice(index, 1);
        }
        cloudICP.util.log({ logLevel: 'error', closeRingtone: 'Failed to stop ringing' });
      });
  });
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
