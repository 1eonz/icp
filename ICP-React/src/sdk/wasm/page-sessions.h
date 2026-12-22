/**
 * 页端多路播放器的原生解码隔离。配套 page-decoder.h 和按需编解码模块，仅进入本次单线程页端供件。
 * JavaScript 仍只持有一份编译模块、一个堆和三个固定回调。会话编号由页端按播放器分配，
 * 不进入信令、RTP、业务回调或统计。cid 继续使用原接口的 32 位值，不能拿它区分同号的两代。
 */
#pragma once

namespace {
using PlayerKey = uint32_t;
using PacketKey = std::pair<PlayerKey, int>;
static std::map<PlayerKey, std::shared_ptr<PageDecoder>> pagePlayers;

/**
 * 原生执行栈要比播放器的可见寿命更长。最外层 PCM 回调若停止或重开，旧 av_frame_unref
 * 仍由旧对象执行。嵌套送包先切到内层对象，退出时恢复外层借用，不让外层清理下一通的 AVFrame。
 * 编号 0 只给直接调用旧 PushVideoRTPPacket 的宿主保留，继续使用当前公开的 InitDecoder 状态。
 */
struct PlayerDecodeCall {
  std::shared_ptr<PageDecoder> owner;
  PageDecoder *previous = readingPageDecoder;

  PlayerDecodeCall(PlayerKey key, int mode) {
    if (!currentPageDecoder) return;
    if (key == 0) {
      owner = currentPageDecoder;
    } else {
      auto &slot = pagePlayers[key];
      if (!slot || slot->state.DecodingMode != mode) {
        // 同路切换解码档位时不能沿用已经损坏的视频参考链。其它路和原始全局消费者不受影响。
        if (slot) slot->active = false;
        slot = std::make_shared<PageDecoder>();
        auto &state = slot->state;
        state.DecodingMode = mode;
        state.VideoCallback = currentPageDecoder->state.VideoCallback;
        state.AudioCallback = currentPageDecoder->state.AudioCallback;
        state.RtpDemuxCallback = currentPageDecoder->state.RtpDemuxCallback;
      }
      owner = slot;
    }
    readingPageDecoder = owner.get();
  }

  PlayerDecodeCall(const PlayerDecodeCall &) = delete;
  PlayerDecodeCall &operator=(const PlayerDecodeCall &) = delete;
  ~PlayerDecodeCall() { readingPageDecoder = previous; }
};

/** 上级可以在停止回调内同步启动新的同号连接。先让旧回调失效，实际析构等所有在途栈退出。 */
void releasePagePlayer(PlayerKey key) {
  auto found = pagePlayers.find(key);
  if (found == pagePlayers.end()) return;
  found->second->active = false;
  pagePlayers.erase(found);
}
}

// 使用与专用解码线程相同的有界组帧器。临时头文件仅替换解码模式的读取位置并去掉线程全局表。
// 每个播放器拥有自己的时间戳、负载和待交付画面。只有直接调用旧接口时才以 0 和 cid 查找。
#include "page-rtp-frame.h"
namespace {
std::map<PacketKey, std::shared_ptr<RtpFrame>> rtpmap;

/**
 * 上级可能在当前帧的回调里停止、重开或再次送包。先取得本次独立引用，避免表项删除后继续访问旧地址。
 * 若回调销毁本路，末包只会留在即将析构的旧对象里，不会写进同号新队列。
 */
void submitPageVideo(PlayerKey owner, int cid, const char *data, int length, int type, uint32_t timestamp) {
  auto &slot = rtpmap[PacketKey(owner, cid)];
  if (!slot) slot = std::make_shared<RtpFrame>();
  auto held = slot;
  held->push(data, length, type, timestamp);
}

/**
 * 统计仍是 .090 的按整数 cid 查询。旧路在 onStop 内重开了同号视频时，需要保留新路仍在使用的统计。
 * 仅停止时遍历当前队列，正常收包不额外维护另一份索引。
 */
bool releasePageVideo(PlayerKey owner, int cid) {
  rtpmap.erase(PacketKey(owner, cid));
  for (const auto &entry : rtpmap) {
    if (entry.first.second == cid) return false;
  }
  return true;
}
}

/** 只供同套播放器调用，构建后不在公开的 Emscripten 实例上保留这两个 JS 方法。 */
extern "C" void PushPageRTPPacket(PlayerKey owner, int mode, int cid, char *data, int length);
extern "C" void StopPageRTPParse(PlayerKey owner, int cid);
