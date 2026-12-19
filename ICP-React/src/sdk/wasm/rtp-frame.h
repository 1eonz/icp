/**
 * 仅用于单线程解码 Worker 的独立复编。每个 cid 自己持有尚未交付的 RTP 负载和组帧空间。
 * 沿用 .090 的 H.264/H.265 拼接、关键帧判断、软解和回调。单个 Worker 仍然独占解码器，
 * 不允许仅凭缓存按 cid 分开就跨线程共享 DECODER、ENCODER 或它们绑定的 JS 回调。
 */
#pragma once

// 原编译单元在文件后部提供这些同步函数，复用原有分片、聚合与输出规则。
void assemble_avc_nalu(unsigned char *, int *, unsigned char *, int);
void assemble_hecv_nalu(unsigned char *, int *, unsigned char *, int);
void extractFrames(const vector<uint8_t> &, uint32_t);
void extractFramesH265(const vector<uint8_t> &, uint32_t);

class RtpFrame {
  uint32_t timestamp = 0;
  // 输入只活到 _PushVideoRTPPacket 返回。本路按需扩展一块连续内存，保留真实长度，
  // 避免 vector 逐包增长时重复填零和逐字节类型转换。下一帧可复用空间，停止时由 unique_ptr 归还。
  unique_ptr<uint8_t[]> payload;
  size_t used = 0;
  size_t allocated = 0;
  vector<size_t> ends;
  vector<uint8_t> output;
  // 原组帧空间为 2 MiB。为分片头和索引额外保留空间，异常流长期不换时间戳时仍须有上限。
  static constexpr size_t maxFrame = 2 * 1024 * 1024;
  bool skipping = false;

  /**
   * 解码侧仍在下一时间戳到来时提交上一组，沿用触发包携带的负载号和 90 kHz 时标。
   * H.264 聚合包内每个两字节长度最多换为四字节起始码，普通包和分片起点最多多四字节。
   * 按本帧负载推导临时写入容量。resize 到实际长度后直接交付，省去每帧 2 MiB 申请和整帧复制。
   */
  void deliver(int type, uint32_t nextTimestamp) {
    const size_t capacity = used * 2 + ends.size() * 4;
    output.resize(capacity);
    int bytes = 0;
    size_t begin = 0;
    for (size_t end : ends) {
      auto part = payload.get() + begin;
      const int length = static_cast<int>(end - begin);
      if (type == RTP_PAYLOAD_TYPE_H264) {
        assemble_avc_nalu(output.data(), &bytes, part, length);
      } else {
        assemble_hecv_nalu(output.data(), &bytes, part, length);
      }
      begin = end;
    }

    // 拼不出起始码和 NAL 头时没有可交付画面。释放本轮包索引，不能重复送出前一帧。
    used = 0;
    ends.clear();
    output.resize(bytes);
    if (bytes < 5 || output.size() > maxFrame) return;
    if (DECODER.DecodingMode != 1) {
      decode_buffer(output.data(), bytes, type, nextTimestamp);
    } else if (type == RTP_PAYLOAD_TYPE_H264) {
      extractFrames(output, nextTimestamp);
    } else {
      extractFramesH265(output, nextTimestamp);
    }
    // 原回调同步结束前由当前实例持有输出。JS 侧若需异步解码，仍须在回调返回前取得独立副本。
  }

 public:
  /**
   * 输入已由原入口完成音视频分流和统计。复用旧固定头偏移，只复制本包的有效负载。
   * 发送方在本次调用返回后释放堆内输入，不能跨包保留其指针。停流时 map.erase 析构持有的存储，
   * 即使最后一组从未等到下一时间戳，也不会遗留逐包 new 出来的尾包。
   */
  void push(const char *data, int length, int type, uint32_t current) {
    if (timestamp != current) {
      if (!ends.empty()) deliver(type, current);
      skipping = false;
    }
    if (skipping) return;
    timestamp = current;
    const size_t header = sizeof(RTP_FIXED_HEADER);
    if (length <= static_cast<int>(header)) return;
    // 超预算的整组不能只保留后半段。等下个时间戳再恢复，原解码器继续按自己的关键帧策略恢复。
    const size_t occupied = used + (ends.size() + 1) * sizeof(size_t);
    if (occupied > 2 * maxFrame || static_cast<size_t>(length) - header > 2 * maxFrame - occupied) {
      used = 0;
      ends.clear();
      skipping = true;
      return;
    }
    const size_t bytes = static_cast<size_t>(length) - header;
    if (used + bytes > allocated) {
      // 首次至少留 32 KiB（约为 4 Mbps、25 帧平均负载的 1.6 倍），大关键帧再倍增，仍受整组预算限制。
      const size_t next = min(2 * maxFrame, max(used + bytes, max(size_t(32768), allocated * 2)));
      unique_ptr<uint8_t[]> replacement(new uint8_t[next]);
      if (used) memcpy(replacement.get(), payload.get(), used);
      payload.swap(replacement);
      allocated = next;
    }
    memcpy(payload.get() + used, data + header, bytes);
    used += bytes;
    ends.push_back(used);
  }
};

static map<int, RtpFrame> rtpmap;
