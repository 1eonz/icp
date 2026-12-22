/** 根据历史配置与浏览器能力选择解码偏好。配置值不代表设备实际使用了硬件解码。 */
// 归一化上层 decodeType 配置：0→false(webcodecs)、1→true(wasm)、缺省→undefined（按浏览器能力自动决策）
function resolveDecodeType(decodeTypeCfg) {
  if (0 == decodeTypeCfg) return false;
  if (undefined == decodeTypeCfg) return undefined;
  return true;
}

// 检测浏览器 webcodecs 解码能力并决策解码方式（H264/H265 通用）：
// - decodeType=true（强制 wasm）→ 不探测
// - 其余（缺省或显式 webcodecs）→ 探测：支持则用 webcodecs，不支持回退 wasm
//   （未探测直接走 webcodecs 时，解码 worker 初始化失败会导致黑屏）
ICPSDK_Dispatch_NoPlugin.prototype.checkVideoDecodeSupport = async function (mspPlayConfig) {
  if (
    undefined == mspPlayConfig ||
    null == mspPlayConfig ||
    undefined == mspPlayConfig.videoFormat ||
    undefined == mspPlayConfig.playerConfig
  ) {
    return;
  }
  const playConfig = mspPlayConfig.playerConfig.playConfig;
  if (undefined == playConfig || null == playConfig) {
    return;
  }
  const isH265 = 'h265' == mspPlayConfig.videoFormat;
  // 上层已强制指定 wasm 解码(decodeType=true)时无需探测
  if (true == playConfig.decodeType) {
    return;
  }
  // Firefox 的 isConfigSupported 对 H265 误报支持，实际解码必失败并陷入 error→重建死循环，故直接走 wasm 软解。
  // 必须在播放器创建前决策：页面侧 WebGL YUV 渲染器只在 wasm 模式下才会创建。
  if (isH265 && navigator.userAgent.toLowerCase().includes('firefox')) {
    playConfig.decodeType = true;
    cloudICP.h265WebcodecsSupported = false;
    return;
  }
  // 探测结果缓存：同一浏览器能力不变，避免多路视频重复探测
  const codecStr = isH265 ? WEBCODECS_CODEC_H265 : WEBCODECS_CODEC_H264;
  const cacheKey = isH265 ? 'h265WebcodecsSupported' : 'h264WebcodecsSupported';
  if (undefined == cloudICP[cacheKey]) {
    let supported;
    try {
      const probeSw = await icpMediaLifecycle.browserProbe(VideoDecoder.isConfigSupported({ codec: codecStr }));
      supported = probeSw && probeSw.supported;
    } catch (e) {
      // 浏览器没有在本次开通窗口内答复，立即使用 I420。瞬时超时不能永久写入浏览器能力缓存。
      if (e?.name === 'TimeoutError') {
        playConfig.decodeType = true;
        return;
      }
      supported = false;
    }
    if (!supported) {
      try {
        const probeHw = await icpMediaLifecycle.browserProbe(
          VideoDecoder.isConfigSupported({
            codec: codecStr,
            hardwareAcceleration: 'prefer-hardware',
          }),
        );
        supported = probeHw && probeHw.supported;
      } catch (e) {
        if (e?.name === 'TimeoutError') {
          playConfig.decodeType = true;
          return;
        }
        supported = false;
      }
    }
    cloudICP[cacheKey] = supported;
  }
  if (!cloudICP[cacheKey]) {
    // 当前浏览器 webcodecs 不支持该格式解码，强制 wasm 解码(页面侧 MspPlayer 会自动创建 WebGL YUV 渲染器)
    playConfig.decodeType = true;
  } else if (undefined == playConfig.decodeType) {
    // 缺省且 webcodecs 可用 → 显式落为 webcodecs，避免下游对 undefined 的二次解释
    playConfig.decodeType = false;
  }
};
