/**
 * 单线程页端解码复编实验。播放器沿用原来的当前消费者与恢复顺序。这里只管理 FFmpeg 分配，
 * 不修改解码模式、上级接口、时标或上行编码器。原件和独占 Worker 均不包含此段。
 */
#pragma once

namespace {
// FFmpeg 的查找结果由库持有。每轮独占的帧、压缩包、音频解析器和五个上下文必须成对释放。
struct PageDecoder {
  WasmDecoder state{};
  bool active = true;

  PageDecoder() = default;
  PageDecoder(const PageDecoder &) = delete;
  PageDecoder &operator=(const PageDecoder &) = delete;

  /** 部分初始化失败也会经过此处。视频帧由解码器提供引用计数缓冲，不能再按相机的原始像素方式释放。 */
  ~PageDecoder() {
    av_frame_free(&state.VideoFrame);
    av_frame_free(&state.AudioFrame);
    av_packet_free(&state.AVPkt);
    if (state.AudioParserCtx) av_parser_close(state.AudioParserCtx);
    if (state.AudioParserCtxPCMU) av_parser_close(state.AudioParserCtxPCMU);
    if (state.AudioParserCtxPCMA) av_parser_close(state.AudioParserCtxPCMA);
    avcodec_free_context(&state.VideoCtx);
    avcodec_free_context(&state.HevcCtx);
    avcodec_free_context(&state.AudioCtx);
    avcodec_free_context(&state.AudioCtxPCMU);
    avcodec_free_context(&state.AudioCtxPCMA);
  }
};

std::shared_ptr<PageDecoder> currentPageDecoder;
PageDecoder *readingPageDecoder = nullptr;

/**
 * 每次 PushVideoRTPPacket 进入时固定本次解码器。上级可在 PCM 回调内挂断并立即恢复上一窗口，
 * 此时旧栈仍需对旧帧执行 av_frame_unref。嵌套调用退出后恢复外层指针，最后一份引用离开才真正析构。
 * 只适用于此单线程模块。跨线程共享本结构会破坏栈顺序。
 */
struct PageDecodeCall {
  std::shared_ptr<PageDecoder> owner = currentPageDecoder;
  PageDecoder *previous = readingPageDecoder;

  PageDecodeCall() { readingPageDecoder = owner.get(); }
  PageDecodeCall(const PageDecodeCall &) = delete;
  PageDecodeCall &operator=(const PageDecodeCall &) = delete;
  ~PageDecodeCall() { readingPageDecoder = previous; }
};

/**
 * 原页端按 cid 维护尚未遇到下一时间戳的尾包。正常组帧逐个消耗，停止时可能仍有剩余。
 * 在交付过程中停止，本次输入的局部引用会让队列活到回调结束，不会误写重开的同号队列。
 */
struct PageRtpQueue {
  std::deque<buffer_data *> packets;
  bool active = true;

  ~PageRtpQueue() {
    for (auto *packet : packets) delete packet;
  }
};
}

/** 只在换代或最后一个当前消费者离开时调用。先失效回调，释放的实际时机由在途调用决定。 */
extern "C" int RetirePageDecoder() {
  if (!currentPageDecoder) return 0;
  currentPageDecoder->active = false;
  currentPageDecoder.reset();
  return 1;
}
