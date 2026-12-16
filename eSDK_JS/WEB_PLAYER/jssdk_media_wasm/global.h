#pragma once

#ifndef WASM_MODULE_GLOBAL_H_
#define WASM_MODULE_GLOBAL_H_

#include <cstdint>
#ifdef _WIN64
#include <winsock2.h>
#include <windows.h>
#else
#include <sys/socket.h>
#include <netinet/in.h>
#include "emscripten.h"
#endif
#include <memory>
#include <list>
#include <ctime>
#include <chrono>
#include <sstream>
#include <iomanip>
#include <mutex>
#include <deque>
#include <iostream>
#include <map>
#include <vector>
#include <fstream>
#include <algorithm>

extern "C"
{
#include "libavcodec/avcodec.h"
#include "libavformat/avformat.h"
#include "libswscale/swscale.h"
#include "libavutil/avutil.h"
#include "libavutil/imgutils.h"
#include "libavutil/samplefmt.h"
#include <libavutil/file.h>
#include <libavutil/opt.h>
#include <libavutil/mem.h>
};

#define COMPILE_TIME __DATE__ " " __TIME__

using namespace std;

#define RTP_HEADER_SIZE 12

enum RtpPayloadType
{
	RTP_PAYLOAD_TYPE_H264 = 102,
	RTP_PAYLOAD_TYPE_H265 = 104,
	RTP_PAYLOAD_TYPE_AMR = 114,
	RTP_PAYLOAD_TYPE_PCMU = 0,
	RTP_PAYLOAD_TYPE_PCMA = 8
};

typedef void (*AudioDecoderCallback)(unsigned char *data_y, int size, int pts);
typedef void (*VideoDecoderCallback)(unsigned char *data_y, int size, int pts, int width, int height, uint32_t timestamp);
typedef void (*EncoderCallback)(unsigned char *data_y, int cid);
typedef void (*RtpDemuxCallback)(unsigned char *data_h, int size, int frame_type, uint32_t timestamp);
typedef void (*RtpAMRMuxCallback)(unsigned char *data_h, int size);

struct WasmDecoder
{
	// 1 ： 硬解
	// 0 ： 软解
	int DecodingMode;

	bool IsFirstIFrame;

	AVFrame *VideoFrame;
	const AVCodec *VideoCodec;
	AVCodecContext *VideoCtx;

	const AVCodec *HevcCodec;
	AVCodecContext *HevcCtx;

	const AVCodec *AudioCodec;
	const AVCodec  *AudioCodecPCMU;
	const AVCodec  *AudioCodecPCMA;
	AVCodecParserContext *AudioParserCtx;
	AVCodecParserContext *AudioParserCtxPCMU;
	AVCodecParserContext *AudioParserCtxPCMA;
	AVCodecContext *AudioCtx;
	AVCodecContext *AudioCtxPCMU;
	AVCodecContext *AudioCtxPCMA;
	AVFrame *AudioFrame;

	AVPacket *AVPkt;

	// Video Decoder Callback
	VideoDecoderCallback VideoCallback;

	// Audio Decoder Callback
	AudioDecoderCallback AudioCallback;

	// Rtp Demux Callback
	RtpDemuxCallback RtpDemuxCallback;
};

struct WasmEncoder
{
	const AVCodec *VideoCodec;
	AVFrame *VideoFrame;
	AVCodecContext *VideoCtx;

	const AVCodec *AudioCodec;
	AVCodecContext *AudioCtx;
	AVFrame *AudioFrame;

	EncoderCallback Callback;
	AVPacket *AVPkt;

	RtpAMRMuxCallback RtpDemuxCallback;
	int32_t framenum;
};

extern "C"
{
	void InitDecoder(int mode, VideoDecoderCallback video_callback, AudioDecoderCallback audio_callback, RtpDemuxCallback demux_callback);
	void ReadPacket(int cid);
	int H264ToRTP(AVPacket *packet, int32_t ssrc);
	int findStartCode(const uint8_t *data, int length, int &startcodelen);
	int WebH264ToRTP(AVPacket *packet, int32_t ssrc, bool is_last_nal);
	void decode_buffer(uint8_t *buffer, int data_size, int rtp_payload_type, uint32_t timestamp);
}
int decode_packet(AVCodecContext *ctx, AVFrame *frame, AVPacket *pkt, uint32_t timestamp);
void input_yuv_buffer(uint8_t *arr, int width, int height);

typedef struct
{
	unsigned char csrc_len : 4;
	unsigned char extension : 1;
	unsigned char padding : 1;
	unsigned char version : 2;
	unsigned char payload : 7;
	unsigned char marker : 1;
	unsigned short seq_no;
	uint32_t timestamp;
	uint32_t ssrc;
} RTP_FIXED_HEADER;

typedef struct
{
	unsigned char F : 1;	// 禁止位
	unsigned char NRI : 2;	// NALU 优先级
	unsigned char TYPE : 5; // NALU 类型
} NALU_HEADER;

// FU 指示器，用于分片
typedef struct
{
	unsigned char F : 1;	// 禁止位
	unsigned char NRI : 2;	// NALU 优先级
	unsigned char TYPE : 5; // FU-A 类型
} FU_INDICATOR;

// FU 头，用于分片
typedef struct
{
	unsigned char S : 1;	// 起始位
	unsigned char E : 1;	// 结束位
	unsigned char R : 1;	// 保留位
	unsigned char TYPE : 5; // NALU 类型
} FU_HEADER;

typedef struct
{
	unsigned short TID : 3;
	unsigned short LAYER : 6;
	unsigned short TYPE : 6;
	unsigned short F : 1;
} HEVC_NAL_HEADER;

typedef struct
{
	unsigned char TYPE : 6;
	unsigned char E : 1;
	unsigned char S : 1;
} HEVC_FU_HEADER;

typedef struct
{
	AVFormatContext *fmt_ctx;
	AVIOContext *avio_ctx;
	AVDictionary *format_opts;
	AVPacket *pkt;
	uint8_t *avio_ctx_buffer;
	size_t avio_ctx_buffer_size;
	std::mutex g_mutex;
	int cid;
	bool isStop;
	int packet_num;
} MYIOContext;

std::vector<uint8_t> encode_avpacket_to_rtp(AVPacket *pkt);
struct buffer_data
{
	char buf[1500];
	int size; ///< size left in the buffer
};

struct RTPVideoStatistics
{
	// 码率统计（滑动窗口法）
	struct BitrateDataPoint {
		uint32_t timestamp_ms;    // 时间戳（毫秒）
		uint32_t bytes;           // 接收的字节数
	};
	std::deque<BitrateDataPoint> bitrate_window;  // 滑动窗口
	double bitrate_bps;                           // 当前码率（比特每秒）
	
	// 帧率统计（基于 RTP 时间戳增量计算）
	uint32_t last_rtp_timestamp;            // 上一帧的 RTP 时间戳
	uint32_t rtp_timestamp_delta;           // 两帧之间的时间戳增量
	double framerate_fps;                   // 帧率（帧/秒）
	bool first_frame;                       // 是否为第一帧
	
	// 丢包率统计（每分钟重置一次，分段统计）
	uint32_t total_packets;                 // 当前统计周期内总接收包数
	uint32_t lost_packets;                  // 当前统计周期内丢包数
	uint32_t last_seq_no;                   // 上一个序列号
	bool first_packet;                      // 是否为第一个包
	double packet_loss_rate;                // 丢包率（百分比）
	uint32_t last_loss_reset_time;          // 上次丢包率重置时间（毫秒）
	
	static const int BITRATE_WINDOW_MS = 1000;  // 码率滑动窗口：1秒
	static const int LOSS_RESET_MS = 60000;     // 丢包率重置周期：1分钟

	RTPVideoStatistics() 
		: bitrate_bps(0),
		  last_rtp_timestamp(0), rtp_timestamp_delta(0), framerate_fps(0), first_frame(true),
		  total_packets(0), lost_packets(0), last_seq_no(0), first_packet(true), 
		  packet_loss_rate(0), last_loss_reset_time(0){}
	
	inline uint32_t get_current_time_ms() {
		return std::chrono::duration_cast<std::chrono::milliseconds>(
			std::chrono::steady_clock::now().time_since_epoch()).count();
	}

	// 使用滑动窗口法动态计算码率
	inline void update_bitrate(uint32_t current_time, int packet_size) {
		// 添加新数据点到滑动窗口
		bitrate_window.push_back({current_time, static_cast<uint32_t>(packet_size)});
		
		// 移除超出时间窗口的旧数据点（保留最近1秒的数据）
		while (!bitrate_window.empty() && 
		       current_time - bitrate_window.front().timestamp_ms > BITRATE_WINDOW_MS) {
			bitrate_window.pop_front();
		}
		
		// 只有当窗口内的时间跨度足够大时才计算码率，避免初期异常值
		if (!bitrate_window.empty()) {
			uint32_t time_span_ms = current_time - bitrate_window.front().timestamp_ms;
			if (time_span_ms >= 200) {
				uint32_t total_bytes = 0;
				for (const auto& point : bitrate_window) {
					total_bytes += point.bytes;
				}
				
				// 使用实际的时间跨度计算码率
				// 码率（bps）= (总字节数 × 8) / 时间跨度（秒）
				double time_span_sec = time_span_ms / 1000.0;
				if (time_span_sec > 0) {
					bitrate_bps = (total_bytes * 8.0) / time_span_sec;
				}
			}
		}
	}
	
	// 基于 RTP 时间戳增量计算帧率
	inline void update_framerate(uint32_t rtp_timestamp) {
		// 检测新帧（时间戳变化表示新帧到来）
		if (rtp_timestamp != last_rtp_timestamp) {
			if (!first_frame) {
				// 计算时间戳增量
				uint32_t ts_delta = rtp_timestamp - last_rtp_timestamp;
				
				// 处理时间戳回绕（32位无符号整数自然回绕）
				// 如果增量过大（超过一半范围），认为发生了回绕
				if (ts_delta > 0x7FFFFFFF) {
					// 这是一个异常大的跳跃，可能是时间戳回绕或错误
					// 暂时忽略此次更新
					last_rtp_timestamp = rtp_timestamp;
					return;
				}
				
				// 使用指数移动平均平滑时间戳增量，避免抖动
				if (rtp_timestamp_delta == 0) {
					rtp_timestamp_delta = ts_delta;
				} else {
					// 简单移动平均：新增量占 20%，历史占 80%
					rtp_timestamp_delta = (rtp_timestamp_delta * 4 + ts_delta) / 5;
				}
				
				// 帧率 = 90000 / RTP包时间戳增量
				// RTP 视频时间戳通常以 90kHz 时钟频率递增
				if (rtp_timestamp_delta > 0 && rtp_timestamp_delta < 90000) {
					// 限制合理范围：0.001fps ~ 90000fps
					framerate_fps = 90000.0 / rtp_timestamp_delta;
				}
			} else {
				first_frame = false;
			}
			last_rtp_timestamp = rtp_timestamp;
		}
	}
	
	// 统计丢包率，每分钟重置
	inline void update_packet_loss(uint32_t current_time, uint32_t seq_no) {
		// 检查是否需要重置丢包率统计（每分钟重置）
		if (last_loss_reset_time == 0) {
			last_loss_reset_time = current_time;
		} else if (current_time - last_loss_reset_time >= LOSS_RESET_MS) {
			// 每分钟重置一次丢包率统计
			total_packets = 0;
			lost_packets = 0;
			first_packet = true;
			packet_loss_rate = 0;
			last_loss_reset_time = current_time;
		}
		
		// 统计丢包
		total_packets++;
		if (!first_packet) {
			uint32_t expected_seq = (last_seq_no + 1) & 0xFFFF;  // 序列号是16位，会循环
			uint32_t current_seq = seq_no & 0xFFFF;
			
			if (current_seq != expected_seq) {
				// 计算丢包数，考虑序列号循环
				int16_t diff = (int16_t)(current_seq - expected_seq);
				if (diff > 0) {
					lost_packets += diff;
				}
			}
		} else {
			first_packet = false;
		}
		last_seq_no = seq_no;
		
		// 计算丢包率 = 丢包数 / (实际收到的包 + 丢包数)
		uint32_t total_expected = total_packets + lost_packets;
		if (total_expected > 0) {
			packet_loss_rate = (lost_packets * 100.0) / total_expected;
		}
	}
	
	// 主更新函数
	inline void update(uint32_t seq_no, uint32_t rtp_timestamp, int packet_size) {
		uint32_t current_time = get_current_time_ms();
		
		// 更新码率统计（滑动窗口法）
		update_bitrate(current_time, packet_size);
		
		// 更新帧率统计（RTP 时间戳增量法）
		update_framerate(rtp_timestamp);
		
		// 更新丢包率统计（分段统计，每分钟重置）
		update_packet_loss(current_time, seq_no);
	}
	
	// 重置所有统计数据
	inline void reset() {
		// 重置码率统计
		bitrate_window.clear();
		bitrate_bps = 0;
		
		// 重置帧率统计
		last_rtp_timestamp = 0;
		rtp_timestamp_delta = 0;
		framerate_fps = 0;
		first_frame = true;
		
		// 重置丢包率统计
		total_packets = 0;
		lost_packets = 0;
		last_seq_no = 0;
		first_packet = true;
		packet_loss_rate = 0;
		last_loss_reset_time = 0;
	}
};

#endif