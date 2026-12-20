/**
 * .090 页端上行编码的独立复编对照。只由 build/wasm-rebuild.py 插入核验过的临时 WasmEncoder.cpp。
 * 仍使用原来的单个当前编码器。初始化顺序、音视频编码和 RTP 分片算法由旧实现提供。
 * 解码工作线程、原内联模块、插件和正式接入均不编译本文件。
 */
#pragma once

#include <malloc.h>

// prepareEncoder 由原 InitEncoder 的函数体生成。新一代的上下文、帧与压缩包均从空指针开始。
extern "C" int prepareEncoder(WasmEncoder &state, EncoderCallback callback, int width, int height, int framerate);

namespace {
// 同一编码器只拥有一套资源。禁止按值复制，否则原生指针会被多个析构函数重复释放。
struct CameraEncoder {
  WasmEncoder state{};
  bool active = true;

  CameraEncoder() = default;
  CameraEncoder(const CameraEncoder &) = delete;
  CameraEncoder &operator=(const CameraEncoder &) = delete;

  /**
   * 分片发送仍是同步调用。第一包里发生 stop 或重新初始化时，旧编号即使已被复用也不可再调用。
   * 传递的是 WASM 堆或栈上的临时地址，原 JS 接收端仍须在回调返回前复制数据。
   */
  void send(unsigned char *data, int bytes) const {
    if (active && state.Callback) state.Callback(data, bytes);
  }

  /**
   * 初始化失败、下一代替换、最后一个同步调用离开时都落到这里。
   * VideoFrame 的原始图像由 av_image_alloc 申请，没有挂到 AVBufferRef。
   * 正常路径原有 av_freep 已将 data[0] 清空，异常或未用完时才在这里收尾。
   * avcodec_find_encoder 的返回值属于 FFmpeg，不归当前会话释放。
   */
  ~CameraEncoder() {
    if (state.VideoFrame && state.VideoFrame->data[0]) av_freep(&state.VideoFrame->data[0]);
    av_frame_free(&state.VideoFrame);
    av_frame_free(&state.AudioFrame);
    av_packet_free(&state.AVPkt);
    avcodec_free_context(&state.VideoCtx);
    avcodec_free_context(&state.AudioCtx);
  }
};

// 原模块是单线程。每个实际编码函数在入口取得一份局部引用，不能在 JS 同步挂断时销毁栈上仍在用的对象。
std::shared_ptr<CameraEncoder> currentCamera;
}

/** 原公开入口。成功后再交接，构造到一半返回错误时只销毁本次申请，错误值沿用原函数。 */
extern "C" int InitEncoder(EncoderCallback callback, int width, int height, int framerate) {
  auto next = std::make_shared<CameraEncoder>();
  const int result = prepareEncoder(next->state, callback, width, height, framerate);
  if (result != 0) return result;
  if (currentCamera) currentCamera->active = false;
  currentCamera = std::move(next);
  return result;
}

/** 仅当前回调编号可退还编码器。关闭旧会话、重复注销或旧基础回调退场不影响其余会话。 */
extern "C" int RetireCameraEncoder(EncoderCallback callback) {
  if (!currentCamera || currentCamera->state.Callback != callback) return 0;
  currentCamera->active = false;
  currentCamera.reset();
  return 1;
}
