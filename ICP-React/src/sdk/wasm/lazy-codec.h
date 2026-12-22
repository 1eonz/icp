/**
 * 复编媒体模块的按需解码入口。只改变 FFmpeg 资源取得时机，复用原有 RTP 解析、PCM 转换、
 * H.264/H.265 解码和回调。页端只使用当前送包实例的 state，专用 Worker 使用本线程独占的 state。
 * 不在收包时预建未用到的解码器。解复用给 WebCodecs 的视频不经过 prepareVideoCodec。
 */
#pragma once

namespace {
/** 专用线程极少二次调用 InitDecoder。显式重新登记时先归还上一代按需建立的解码器，函数表由 JS 持有。 */
void resetWorkerCodecs(WasmDecoder &state) {
  av_frame_free(&state.VideoFrame);
  av_frame_free(&state.AudioFrame);
  avcodec_free_context(&state.VideoCtx);
  avcodec_free_context(&state.HevcCtx);
  avcodec_free_context(&state.AudioCtx);
  avcodec_free_context(&state.AudioCtxPCMU);
  avcodec_free_context(&state.AudioCtxPCMA);
  state = WasmDecoder{};
}
/**
 * 原 .090 入口每次登记五种解码器。实际音视频包均已按 RTP 边界送至 avcodec_send_packet，
 * 旧 AVCodecParserContext 和全局 AVPacket 从未参与读包。这里仅在真正解码前申请目标种类的上下文。
 * 分配或打开失败时清空半初始化对象，后续合法输入仍可尝试。FFmpeg 持有 codec，调用方拥有 context。
 */
bool openMediaCodec(AVCodecContext *&context, AVCodecID id) {
  if (context) return true;
  const AVCodec *codec = avcodec_find_decoder(id);
  if (!codec) return false;
  AVCodecContext *next = avcodec_alloc_context3(codec);
  if (!next) return false;
  if (id == AV_CODEC_ID_PCM_ALAW || id == AV_CODEC_ID_PCM_MULAW) {
    // PCMA 和 PCMU 均为 8 kHz 单声道，目标输出为 16 位有符号采样。沿用原通话参数。
    av_channel_layout_default(&next->ch_layout, 1);
    next->sample_fmt = AV_SAMPLE_FMT_S16;
    next->sample_rate = 8000;
    next->bit_rate = 64000;
  }
  if (avcodec_open2(next, codec, nullptr) < 0) {
    avcodec_free_context(&next);
    return false;
  }
  context = next;
  return true;
}

/** 每路一个接收帧，音频负载类型切换时复用它。AMR 的预测历史只在同一播放器内延续。 */
bool prepareAudioCodec(WasmDecoder &state, int payload) {
  if (!state.AudioFrame) state.AudioFrame = av_frame_alloc();
  if (!state.AudioFrame) return false;
  switch (payload) {
    case RTP_PAYLOAD_TYPE_AMR:
      return openMediaCodec(state.AudioCtx, AV_CODEC_ID_AMR_NB);
    case RTP_PAYLOAD_TYPE_PCMU:
      return openMediaCodec(state.AudioCtxPCMU, AV_CODEC_ID_PCM_MULAW);
    case RTP_PAYLOAD_TYPE_PCMA:
      return openMediaCodec(state.AudioCtxPCMA, AV_CODEC_ID_PCM_ALAW);
    default:
      return false;
  }
}

/** 只在实际调用软件解码器且已有完整压缩输入时执行。两种格式不共用参考图像。 */
bool prepareVideoCodec(WasmDecoder &state, int payload) {
  if (!state.VideoFrame) {
    state.VideoFrame = av_frame_alloc();
    if (!state.VideoFrame) return false;
    state.VideoFrame->format = AV_PIX_FMT_YUV420P;
  }
  if (payload == RTP_PAYLOAD_TYPE_H264) return openMediaCodec(state.VideoCtx, AV_CODEC_ID_H264);
  if (payload == RTP_PAYLOAD_TYPE_H265) return openMediaCodec(state.HevcCtx, AV_CODEC_ID_HEVC);
  return false;
}
}
