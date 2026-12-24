/**
 * 专用解码 Worker 从直播中段加入时，最前面的切片可能早于第一组视频参数。
 * 每次 InitDecoder 只为新建的软解上下文开启一次检查。原统计已看见整包，音频和 WebCodecs 不经过筛选。
 * 不保存堆输入、压缩数据或跨调用指针，不在暂停、丢帧或普通停流时重新假设解码器丢失了参数。
 */
#pragma once

namespace {
class WorkerVideoStart {
  bool active = false;
  bool hasSkipped = false;
  uint32_t startedMs = 0;
  uint32_t skippedTimestamp = 0;
  // 与专用线程既有追赶上限一致。设备持续发送未知内容时，仍由原解码器决定如何恢复。
  static constexpr uint32_t maxWaitMs = 5000;

  /**
   * 仅识别固定 12 字节 RTP 头后的 1 号切片及其分片，二者均依赖尚未收到的 PPS（图像参数集）。
   * H.264 FU-A 的原类型在第二字节，H.265 FU 在第三字节。扩展头、聚合、参数、未知和短包
   * 都可能与普通切片不同，从当前包起恢复完整的旧组帧流程。
   */
  static bool isSlice(const uint8_t *packet, int length, int type) {
    if (length < 14 || packet[0] != 0x80 || (packet[12] & 0x80)) return false;
    if (type == RTP_PAYLOAD_TYPE_H264) {
      const int nal = packet[12] & 31;
      return nal == 1 || (nal == 28 && length >= 15 && (packet[13] & 31) == 1);
    }
    if (type != RTP_PAYLOAD_TYPE_H265 || length < 15 || !(packet[13] & 7)) return false;
    const int nal = (packet[12] >> 1) & 63;
    return nal == 1 || (nal == 49 && length >= 16 && (packet[14] & 63) == 1);
  }

 public:
  /** 一路 Worker 独占一个解码器。重新注册时连同软解上下文一起重置，模式 1 仍按原规则解复用。 */
  void reset(int mode) {
    active = mode == 0;
    hasSkipped = false;
  }

  /**
   * 仅在首个确定缺参数的包到达后开始计时。时刻来自本包统计所用的单调毫秒钟，
   * 借用无符号差值跨越回绕。期限跨在一帧中间时继续跳过它的尾片，避免单独送入残片。
   * 参数和其它布局随时放行，哪怕与前一个切片使用同一个 90 kHz 时标。
   */
  bool skip(const char *data, int length, int type, uint32_t timestamp, const RTPVideoStatistics &stats) {
    if (!active) return false;
    if (isSlice(reinterpret_cast<const uint8_t *>(data), length, type) && !stats.bitrate_window.empty()) {
      const uint32_t nowMs = stats.bitrate_window.back().timestamp_ms;
      if (!hasSkipped) startedMs = nowMs;
      if (nowMs - startedMs <= maxWaitMs || timestamp == skippedTimestamp) {
        hasSkipped = true;
        skippedTimestamp = timestamp;
        return true;
      }
    }
    active = false;
    return false;
  }
};

WorkerVideoStart workerVideoStart;
}
